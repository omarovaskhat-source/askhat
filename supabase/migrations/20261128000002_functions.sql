-- Senim: helpers, triggers and state-machine RPCs.
-- Clients never update statuses or money directly: every transition goes
-- through a SECURITY DEFINER function below, which checks the caller and
-- the allowed transition, and writes the audit trail.

-- ===========================================================================
-- Generic helpers (schema private is not exposed through the API)
-- ===========================================================================
create or replace function private.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

create trigger profiles_touch before update on public.profiles
  for each row execute function private.touch_updated_at();
create trigger workshops_touch before update on public.workshops
  for each row execute function private.touch_updated_at();
create trigger deals_touch before update on public.deals
  for each row execute function private.touch_updated_at();
create trigger deal_stages_touch before update on public.deal_stages
  for each row execute function private.touch_updated_at();

create or replace function private.try_uuid(p text)
returns uuid language plpgsql immutable as $$
begin
  return p::uuid;
exception when others then
  return null;
end $$;

create or replace function private.add_business_days(p_from timestamptz, p_days integer)
returns timestamptz language plpgsql immutable as $$
declare
  d timestamptz := p_from;
  n integer := 0;
begin
  while n < p_days loop
    d := d + interval '1 day';
    if extract(isodow from d) < 6 then
      n := n + 1;
    end if;
  end loop;
  return d;
end $$;

-- ---------------------------------------------------------------------------
-- Role / membership helpers used by RLS policies
-- ---------------------------------------------------------------------------
create or replace function private.my_role()
returns public.user_role language sql stable security definer set search_path = '' as $$
  select role from public.profiles where id = (select auth.uid()) and not is_blocked
$$;

create or replace function private.is_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select private.my_role()) = 'admin', false)
$$;

create or replace function private.deal_contractor_id(p_deal uuid)
returns uuid language sql stable security definer set search_path = '' as $$
  select w.owner_id from public.deals d join public.workshops w on w.id = d.workshop_id where d.id = p_deal
$$;

create or replace function private.is_deal_customer(p_deal uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.deals where id = p_deal and customer_id = (select auth.uid()))
$$;

create or replace function private.is_deal_contractor(p_deal uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(private.deal_contractor_id(p_deal) = (select auth.uid()), false)
$$;

create or replace function private.is_deal_party(p_deal uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.is_deal_customer(p_deal) or private.is_deal_contractor(p_deal)
$$;

create or replace function private.is_deal_expert(p_deal uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.disputes where deal_id = p_deal and expert_id = (select auth.uid())
  )
$$;

create or replace function private.can_view_deal(p_deal uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.is_deal_party(p_deal) or private.is_deal_expert(p_deal) or private.is_admin()
$$;

create or replace function private.deal_is_editable(p_deal uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.deals where id = p_deal and status in ('draft', 'pending_signature')
  )
$$;

-- Profiles a user may see besides their own: counterparties and experts of shared deals.
create or replace function private.can_view_profile(p_profile uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.deals d
    join public.workshops w on w.id = d.workshop_id
    left join public.disputes ds on ds.deal_id = d.id
    where private.can_view_deal(d.id)
      and p_profile in (d.customer_id, w.owner_id, ds.expert_id)
  )
$$;

create or replace function private.assert_active_user()
returns uuid language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  if not exists (select 1 from public.profiles where id = v_uid and not is_blocked) then
    raise exception 'user_blocked' using errcode = '42501';
  end if;
  return v_uid;
end $$;

-- ---------------------------------------------------------------------------
-- Audit + notifications
-- ---------------------------------------------------------------------------
create or replace function private.log_stage_event(
  p_stage uuid, p_actor uuid, p_event text,
  p_from public.stage_status, p_to public.stage_status, p_comment text default null
) returns void language sql security definer set search_path = '' as $$
  insert into public.stage_events (stage_id, deal_id, actor_id, event, from_status, to_status, comment)
  select p_stage, s.deal_id, p_actor, p_event, p_from, p_to, p_comment
  from public.deal_stages s where s.id = p_stage
$$;

create or replace function private.notify(p_user uuid, p_type text, p_payload jsonb)
returns void language sql security definer set search_path = '' as $$
  insert into public.notifications (user_id, type, payload)
  select p_user, p_type, coalesce(p_payload, '{}'::jsonb)
  where p_user is not null
$$;

create or replace function private.notify_deal_parties(p_deal uuid, p_type text, p_payload jsonb, p_except uuid default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_customer uuid;
  v_contractor uuid;
begin
  select d.customer_id, w.owner_id into v_customer, v_contractor
  from public.deals d join public.workshops w on w.id = d.workshop_id where d.id = p_deal;
  if v_customer is distinct from p_except then
    perform private.notify(v_customer, p_type, p_payload || jsonb_build_object('deal_id', p_deal));
  end if;
  if v_contractor is distinct from p_except then
    perform private.notify(v_contractor, p_type, p_payload || jsonb_build_object('deal_id', p_deal));
  end if;
end $$;

-- ===========================================================================
-- Auth: profile row on sign-up
-- ===========================================================================
create or replace function private.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_role public.user_role := 'customer';
  v_locale public.app_locale := 'ru';
begin
  -- Only customer / contractor can be self-selected. expert/admin are granted by an admin.
  if new.raw_user_meta_data ->> 'role' = 'contractor' then
    v_role := 'contractor';
  end if;
  if new.raw_user_meta_data ->> 'locale' in ('ru', 'kk', 'en') then
    v_locale := (new.raw_user_meta_data ->> 'locale')::public.app_locale;
  end if;
  insert into public.profiles (id, role, full_name, locale)
  values (new.id, v_role, nullif(new.raw_user_meta_data ->> 'full_name', ''), v_locale);
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

-- ===========================================================================
-- Deal integrity triggers
-- ===========================================================================
create or replace function private.deals_before_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.created_by := coalesce((select auth.uid()), new.created_by);
  new.status := 'draft';
  new.version := 1;
  return new;
end $$;

create trigger deals_before_insert before insert on public.deals
  for each row execute function private.deals_before_insert();

-- Any change of the agreed terms while the deal is not yet fully signed
-- bumps the version and resets both signatures.
create or replace function private.deals_before_update()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.status in ('draft', 'pending_signature')
     and (new.title, new.description, new.category, new.city, new.address, new.workshop_id)
         is distinct from
         (old.title, old.description, old.category, old.city, old.address, old.workshop_id)
  then
    if current_setting('senim.version_bumped', true) is distinct from (txid_current()::text || ':' || old.id::text) then
      new.version := old.version + 1;
      perform set_config('senim.version_bumped', txid_current()::text || ':' || old.id::text, true);
    end if;
    new.status := 'draft';
    new.customer_signed_at := null;
    new.customer_signed_version := null;
    new.contractor_signed_at := null;
    new.contractor_signed_version := null;
    new.last_edited_by := (select auth.uid());
  end if;
  return new;
end $$;

create trigger deals_before_update before update on public.deals
  for each row execute function private.deals_before_update();

-- Bump the terms version at most once per transaction (a template fill or a
-- multi-row edit is one change) and reset both signatures.
create or replace function private.bump_deal_version(p_deal uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_key text := txid_current()::text || ':' || p_deal::text;
begin
  if current_setting('senim.version_bumped', true) is not distinct from v_key then
    return;
  end if;
  perform set_config('senim.version_bumped', v_key, true);
  update public.deals
  set version = version + 1,
      status = 'draft',
      customer_signed_at = null, customer_signed_version = null,
      contractor_signed_at = null, contractor_signed_version = null,
      last_edited_by = (select auth.uid())
  where id = p_deal and status in ('draft', 'pending_signature');
end $$;

create or replace function private.recalc_deal_total(p_deal uuid)
returns void language sql security definer set search_path = '' as $$
  update public.deals d
  set total_amount = coalesce((
    select sum(amount) from public.deal_stages s
    where s.deal_id = p_deal and (s.kind = 'regular' or s.is_funded)
  ), 0)
  where d.id = p_deal
$$;

create or replace function private.stages_before_write()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := coalesce((select auth.uid()), new.created_by);
  end if;
  return new;
end $$;

create trigger deal_stages_before_insert before insert on public.deal_stages
  for each row execute function private.stages_before_write();

create or replace function private.stages_after_write()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_deal uuid := coalesce(new.deal_id, old.deal_id);
  v_terms_changed boolean;
begin
  if tg_op = 'UPDATE' then
    v_terms_changed := (new.position, new.title, new.description, new.amount, new.due_date,
                        new.acceptance_criteria, new.is_critical, new.revision_policy,
                        new.revision_window_hours, new.max_free_revisions,
                        new.auto_accept_after_hours, new.payout_on_submit)
                       is distinct from
                       (old.position, old.title, old.description, old.amount, old.due_date,
                        old.acceptance_criteria, old.is_critical, old.revision_policy,
                        old.revision_window_hours, old.max_free_revisions,
                        old.auto_accept_after_hours, old.payout_on_submit);
  else
    v_terms_changed := true;
  end if;

  if v_terms_changed and coalesce(new.kind, old.kind) = 'regular' then
    perform private.bump_deal_version(v_deal);
  end if;

  perform private.recalc_deal_total(v_deal);
  return null;
end $$;

create trigger deal_stages_after_write after insert or update or delete on public.deal_stages
  for each row execute function private.stages_after_write();

-- Dependencies: same deal, no cycles, editing resets signatures.
create or replace function private.dependencies_check()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_deal uuid;
  v_dep_deal uuid;
begin
  if tg_op = 'DELETE' then
    select deal_id into v_deal from public.deal_stages where id = old.stage_id;
  else
    select deal_id into v_deal from public.deal_stages where id = new.stage_id;
    select deal_id into v_dep_deal from public.deal_stages where id = new.depends_on_stage_id;
    if v_deal is distinct from v_dep_deal then
      raise exception 'dependency_must_be_in_same_deal';
    end if;
    if exists (
      with recursive reach(id) as (
        select depends_on_stage_id from public.stage_dependencies where stage_id = new.depends_on_stage_id
        union
        select d.depends_on_stage_id from public.stage_dependencies d join reach r on d.stage_id = r.id
      )
      select 1 from reach where id = new.stage_id
    ) then
      raise exception 'dependency_cycle';
    end if;
  end if;

  if v_deal is not null then
    perform private.bump_deal_version(v_deal);
  end if;
  return coalesce(new, old);
end $$;

create trigger stage_dependencies_check
  before insert or delete on public.stage_dependencies
  for each row execute function private.dependencies_check();

-- ===========================================================================
-- Onboarding
-- ===========================================================================
create or replace function public.complete_onboarding(
  p_role public.user_role,
  p_full_name text,
  p_phone text,
  p_locale public.app_locale,
  p_data_consent boolean,
  p_acquisition_channel text default null,
  p_residential_complex text default null
) returns public.profiles
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.assert_active_user();
  v_profile public.profiles;
begin
  if not p_data_consent then
    raise exception 'data_consent_required';
  end if;
  if p_role not in ('customer', 'contractor') then
    raise exception 'role_not_selectable';
  end if;
  select * into v_profile from public.profiles where id = v_uid for update;
  if v_profile.onboarded_at is not null and v_profile.role <> p_role then
    raise exception 'role_already_chosen';
  end if;
  update public.profiles
  set role = case when onboarded_at is null and role in ('customer', 'contractor') then p_role else role end,
      full_name = nullif(trim(p_full_name), ''),
      phone = nullif(trim(p_phone), ''),
      locale = p_locale,
      data_consent_at = coalesce(data_consent_at, now()),
      onboarded_at = coalesce(onboarded_at, now()),
      acquisition_channel = coalesce(p_acquisition_channel, acquisition_channel),
      residential_complex = coalesce(p_residential_complex, residential_complex)
  where id = v_uid
  returning * into v_profile;
  return v_profile;
end $$;

-- ===========================================================================
-- Deal setup
-- ===========================================================================

-- Fill a draft deal with the standard stage templates, splitting p_total by template shares.
create or replace function public.apply_stage_templates(p_deal uuid, p_total numeric)
returns setof public.deal_stages
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.assert_active_user();
  v_locale public.app_locale;
  v_sum_share numeric;
  v_allocated numeric := 0;
  v_count integer;
  v_i integer := 0;
  t record;
  v_amount numeric;
  v_stage_id uuid;
  v_map jsonb := '{}'::jsonb;
begin
  if not private.is_deal_party(p_deal) then
    raise exception 'not_deal_party' using errcode = '42501';
  end if;
  if not private.deal_is_editable(p_deal) then
    raise exception 'deal_not_editable';
  end if;
  if p_total is null or p_total <= 0 then
    raise exception 'invalid_total';
  end if;
  if exists (select 1 from public.deal_stages where deal_id = p_deal) then
    raise exception 'deal_already_has_stages';
  end if;

  select locale into v_locale from public.profiles where id = v_uid;
  select sum(default_share_percent), count(*) into v_sum_share, v_count from public.stage_templates;

  for t in select * from public.stage_templates order by position loop
    v_i := v_i + 1;
    if v_i = v_count then
      v_amount := p_total - v_allocated;  -- remainder goes to the last stage
    else
      v_amount := round(p_total * t.default_share_percent / v_sum_share, 0);
    end if;
    v_allocated := v_allocated + v_amount;

    insert into public.deal_stages (
      deal_id, position, template_code, title, description, amount, acceptance_criteria,
      is_critical, revision_policy, revision_window_hours, max_free_revisions,
      auto_accept_after_hours, payout_on_submit
    ) values (
      p_deal, t.position, t.code,
      coalesce(t.title ->> v_locale::text, t.title ->> 'ru'),
      coalesce(t.description ->> v_locale::text, t.description ->> 'ru'),
      greatest(v_amount, 1),
      coalesce(t.acceptance_criteria -> v_locale::text, t.acceptance_criteria -> 'ru', '[]'::jsonb),
      t.is_critical, t.revision_policy, t.revision_window_hours, t.max_free_revisions,
      t.auto_accept_after_hours, t.payout_on_submit
    ) returning id into v_stage_id;
    v_map := v_map || jsonb_build_object(t.code, v_stage_id);
  end loop;

  insert into public.stage_dependencies (stage_id, depends_on_stage_id)
  select (v_map ->> st.code)::uuid, (v_map ->> dep.code)::uuid
  from public.stage_templates st
  cross join lateral unnest(st.depends_on) as dep(code)
  where v_map ? st.code and v_map ? dep.code;

  return query select * from public.deal_stages where deal_id = p_deal order by position;
end $$;

-- A contractor-created draft has no customer yet; the customer joins via invite link.
create or replace function public.get_deal_invite(p_token uuid)
returns table (deal_id uuid, title text, workshop_name text, total_amount numeric, status public.deal_status)
language sql stable security definer set search_path = '' as $$
  select d.id, d.title, w.name, d.total_amount, d.status
  from public.deals d join public.workshops w on w.id = d.workshop_id
  where d.invite_token = p_token and d.customer_id is null and d.status = 'draft'
$$;

create or replace function public.claim_deal_invite(p_token uuid)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.assert_active_user();
  v_deal uuid;
begin
  if private.my_role() <> 'customer' then
    raise exception 'only_customer_can_claim';
  end if;
  update public.deals
  set customer_id = v_uid, invite_token = gen_random_uuid()
  where invite_token = p_token and customer_id is null and status = 'draft'
  returning id into v_deal;
  if v_deal is null then
    raise exception 'invite_not_found';
  end if;
  perform private.notify_deal_parties(v_deal, 'deal_invite_claimed', '{}'::jsonb, v_uid);
  return v_deal;
end $$;

create or replace function private.deal_snapshot(p_deal uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'deal', to_jsonb(d) - 'invite_token',
    'stages', coalesce((
      select jsonb_agg(to_jsonb(s) order by s.position)
      from public.deal_stages s where s.deal_id = d.id and s.kind = 'regular'
    ), '[]'::jsonb),
    'dependencies', coalesce((
      select jsonb_agg(jsonb_build_object('stage_id', sd.stage_id, 'depends_on', sd.depends_on_stage_id))
      from public.stage_dependencies sd join public.deal_stages s on s.id = sd.stage_id
      where s.deal_id = d.id
    ), '[]'::jsonb)
  )
  from public.deals d where d.id = p_deal
$$;

create or replace function public.sign_deal(p_deal uuid, p_version integer)
returns public.deals
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.assert_active_user();
  v_deal public.deals;
  v_settings public.platform_settings;
  v_used integer;
begin
  select * into v_deal from public.deals where id = p_deal for update;
  if not found or not private.is_deal_party(p_deal) then
    raise exception 'not_deal_party' using errcode = '42501';
  end if;
  if v_deal.status not in ('draft', 'pending_signature') then
    raise exception 'deal_not_signable';
  end if;
  if v_deal.version <> p_version then
    raise exception 'deal_version_changed';
  end if;
  if v_deal.customer_id is null then
    raise exception 'customer_missing';
  end if;
  if not exists (select 1 from public.deal_stages where deal_id = p_deal and kind = 'regular') then
    raise exception 'deal_has_no_stages';
  end if;
  if not exists (select 1 from public.workshops where id = v_deal.workshop_id and status = 'verified') then
    raise exception 'workshop_not_verified';
  end if;

  if v_uid = v_deal.customer_id then
    v_deal.customer_signed_at := now();
    v_deal.customer_signed_version := p_version;
  else
    v_deal.contractor_signed_at := now();
    v_deal.contractor_signed_version := p_version;
  end if;

  insert into public.deal_versions (deal_id, version, snapshot, signed_by)
  values (p_deal, p_version, private.deal_snapshot(p_deal), v_uid)
  on conflict do nothing;

  if v_deal.customer_signed_version = p_version and v_deal.contractor_signed_version = p_version then
    -- Both signed: fix the commission terms. First N deals are free.
    select * into v_settings from public.platform_settings where id for update;
    select count(*) into v_used from public.deals where fee_waived is not null;
    v_deal.fee_waived := v_used < v_settings.free_deals_limit;
    v_deal.customer_fee_percent := v_settings.customer_fee_percent;
    v_deal.contractor_fee_percent := v_settings.contractor_fee_percent;
    v_deal.status := 'awaiting_funding';
  else
    v_deal.status := 'pending_signature';
  end if;

  update public.deals set
    customer_signed_at = v_deal.customer_signed_at,
    customer_signed_version = v_deal.customer_signed_version,
    contractor_signed_at = v_deal.contractor_signed_at,
    contractor_signed_version = v_deal.contractor_signed_version,
    fee_waived = v_deal.fee_waived,
    customer_fee_percent = v_deal.customer_fee_percent,
    contractor_fee_percent = v_deal.contractor_fee_percent,
    status = v_deal.status
  where id = p_deal
  returning * into v_deal;

  perform private.notify_deal_parties(p_deal,
    case when v_deal.status = 'awaiting_funding' then 'deal_signed' else 'deal_signature_requested' end,
    jsonb_build_object('version', p_version), v_uid);
  return v_deal;
end $$;

create or replace function public.cancel_deal(p_deal uuid, p_reason text)
returns public.deals
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.assert_active_user();
  v_deal public.deals;
begin
  select * into v_deal from public.deals where id = p_deal for update;
  if not found or not (private.is_deal_party(p_deal) or private.is_admin()) then
    raise exception 'not_deal_party' using errcode = '42501';
  end if;
  if v_deal.status in ('draft', 'pending_signature', 'awaiting_funding') then
    null; -- no money has moved yet
  elsif v_deal.status = 'active' and private.is_admin() then
    -- refund every funded stage that is not closed yet
    insert into public.escrow_transactions (deal_id, stage_id, type, party, amount, status, scheduled_at)
    select p_deal, s.id, 'refund', 'customer', s.amount, 'scheduled', now()
    from public.deal_stages s
    where s.deal_id = p_deal and s.is_funded and s.closed_at is null;
    update public.deal_stages set closed_at = now()
    where deal_id = p_deal and closed_at is null;
  else
    raise exception 'deal_not_cancellable';
  end if;

  update public.deals
  set status = 'cancelled', cancelled_at = now(), cancelled_by = v_uid, cancel_reason = p_reason
  where id = p_deal returning * into v_deal;
  perform private.notify_deal_parties(p_deal, 'deal_cancelled', jsonb_build_object('reason', p_reason), v_uid);
  return v_deal;
end $$;

-- ===========================================================================
-- Money (MVP: mock provider; replace with a bank webhook later)
-- ===========================================================================
create or replace function public.fund_deal(p_deal uuid)
returns public.deals
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.assert_active_user();
  v_deal public.deals;
  v_amount numeric;
  v_fee numeric;
begin
  select * into v_deal from public.deals where id = p_deal for update;
  if not found or v_deal.customer_id <> v_uid then
    raise exception 'only_customer_can_fund' using errcode = '42501';
  end if;
  if v_deal.status <> 'awaiting_funding' then
    raise exception 'deal_not_awaiting_funding';
  end if;

  select sum(amount) into v_amount from public.deal_stages where deal_id = p_deal and kind = 'regular';
  v_fee := case when v_deal.fee_waived then 0 else round(v_amount * v_deal.customer_fee_percent / 100, 2) end;

  insert into public.escrow_transactions (deal_id, type, party, amount, status, completed_at, provider_ref)
  values (p_deal, 'deposit', 'customer', v_amount + v_fee, 'completed', now(), 'mock-' || gen_random_uuid());
  if v_fee > 0 then
    insert into public.escrow_transactions (deal_id, type, party, amount, status, completed_at)
    values (p_deal, 'fee', 'platform', v_fee, 'completed', now());
  end if;

  update public.deal_stages set is_funded = true, funded_at = now()
  where deal_id = p_deal and kind = 'regular';

  update public.deals set status = 'active', funded_at = now()
  where id = p_deal returning * into v_deal;

  perform private.notify_deal_parties(p_deal, 'deal_funded', jsonb_build_object('amount', v_amount), v_uid);
  return v_deal;
end $$;

-- Close a stage with money split: p_contractor_gross goes to the contractor
-- (minus their fee), the rest of the stage amount is refunded to the customer.
create or replace function private.settle_stage(
  p_stage uuid, p_basis public.acceptance_basis, p_actor uuid, p_contractor_gross numeric, p_comment text
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  s public.deal_stages;
  d public.deals;
  v_settings public.platform_settings;
  v_fee numeric := 0;
  v_net numeric;
  v_refund numeric;
  v_payout_at timestamptz;
  v_to public.stage_status;
begin
  select * into s from public.deal_stages where id = p_stage for update;
  select * into d from public.deals where id = s.deal_id;
  select * into v_settings from public.platform_settings where id;
  v_payout_at := now() + make_interval(hours => v_settings.payout_delay_hours);

  if p_contractor_gross < 0 or p_contractor_gross > s.amount then
    raise exception 'invalid_split';
  end if;

  if p_contractor_gross > 0 then
    if not coalesce(d.fee_waived, false) then
      v_fee := round(p_contractor_gross * coalesce(d.contractor_fee_percent, 0) / 100, 2);
    end if;
    v_net := p_contractor_gross - v_fee;

    insert into public.acceptance_acts (act_number, stage_id, deal_id, basis, accepted_by, amount, contractor_fee, contractor_payout)
    values (
      'SNM-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('public.acceptance_act_seq')::text, 6, '0'),
      p_stage, s.deal_id, p_basis, p_actor, p_contractor_gross, v_fee, v_net
    );
    if v_net > 0 then
      insert into public.escrow_transactions (deal_id, stage_id, type, party, amount, status, scheduled_at)
      values (s.deal_id, p_stage, 'release', 'contractor', v_net, 'scheduled', v_payout_at);
    end if;
    if v_fee > 0 then
      insert into public.escrow_transactions (deal_id, stage_id, type, party, amount, status, scheduled_at)
      values (s.deal_id, p_stage, 'fee', 'platform', v_fee, 'scheduled', v_payout_at);
    end if;
  end if;

  v_refund := s.amount - p_contractor_gross;
  if v_refund > 0 then
    insert into public.escrow_transactions (deal_id, stage_id, type, party, amount, status, scheduled_at)
    values (s.deal_id, p_stage, 'refund', 'customer', v_refund, 'scheduled', v_payout_at);
  end if;

  v_to := case when p_contractor_gross = s.amount then 'accepted'::public.stage_status else s.status end;
  update public.deal_stages
  set status = v_to,
      accepted_at = case when v_to = 'accepted' then now() else accepted_at end,
      auto_accepted = (p_basis = 'auto'),
      closed_at = now()
  where id = p_stage;

  perform private.log_stage_event(p_stage, p_actor,
    case p_basis when 'customer' then 'accepted' when 'auto' then 'auto_accepted'
                 when 'receipts' then 'accepted_on_receipts' else 'settled_by_expert' end,
    s.status, v_to, p_comment);
  perform private.notify_deal_parties(s.deal_id, 'stage_closed',
    jsonb_build_object('stage_id', p_stage, 'basis', p_basis, 'contractor_amount', p_contractor_gross, 'refund', v_refund),
    p_actor);
  perform private.check_deal_completion(s.deal_id);
end $$;

create or replace function private.check_deal_completion(p_deal uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_workshop uuid;
begin
  if exists (
    select 1 from public.deal_stages
    where deal_id = p_deal and closed_at is null and (kind = 'regular' or is_funded)
  ) then
    return;
  end if;
  -- unapproved extra-work proposals die with the deal
  delete from public.deal_stages where deal_id = p_deal and kind = 'extra' and not is_funded;
  update public.deals set status = 'completed', completed_at = now()
  where id = p_deal and status = 'active'
  returning workshop_id into v_workshop;
  if v_workshop is not null then
    update public.workshops
    set completed_deals_count = completed_deals_count + 1
    where id = v_workshop;
    perform private.notify_deal_parties(p_deal, 'deal_completed', '{}'::jsonb);
  end if;
end $$;

-- ===========================================================================
-- Stage transitions
-- ===========================================================================
create or replace function private.lock_stage(p_stage uuid)
returns public.deal_stages
language plpgsql security definer set search_path = '' as $$
declare
  s public.deal_stages;
begin
  select * into s from public.deal_stages where id = p_stage for update;
  if not found then
    raise exception 'stage_not_found';
  end if;
  if not exists (select 1 from public.deals where id = s.deal_id and status = 'active') then
    raise exception 'deal_not_active';
  end if;
  return s;
end $$;

-- draft -> in_progress (contractor)
create or replace function public.start_stage(p_stage uuid)
returns public.deal_stages
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.assert_active_user();
  s public.deal_stages := private.lock_stage(p_stage);
begin
  if not private.is_deal_contractor(s.deal_id) then
    raise exception 'only_contractor' using errcode = '42501';
  end if;
  if s.status <> 'draft' then
    raise exception 'invalid_transition';
  end if;
  if not s.is_funded then
    raise exception 'stage_not_funded';
  end if;
  if exists (
    select 1 from public.stage_dependencies sd
    join public.deal_stages dep on dep.id = sd.depends_on_stage_id
    where sd.stage_id = p_stage and dep.closed_at is null
  ) then
    raise exception 'dependencies_not_accepted';
  end if;
  update public.deal_stages set status = 'in_progress', started_at = now()
  where id = p_stage returning * into s;
  perform private.log_stage_event(p_stage, v_uid, 'started', 'draft', 'in_progress');
  perform private.notify_deal_parties(s.deal_id, 'stage_started', jsonb_build_object('stage_id', p_stage), v_uid);
  return s;
end $$;

-- in_progress -> submitted (contractor). payout_on_submit stages are accepted on receipts.
create or replace function public.submit_stage(p_stage uuid, p_comment text default null)
returns public.deal_stages
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.assert_active_user();
  s public.deal_stages := private.lock_stage(p_stage);
begin
  if not private.is_deal_contractor(s.deal_id) then
    raise exception 'only_contractor' using errcode = '42501';
  end if;
  if s.status <> 'in_progress' then
    raise exception 'invalid_transition';
  end if;
  if not exists (
    select 1 from public.stage_attachments
    where stage_id = p_stage and uploaded_by = v_uid
      and created_at >= coalesce(s.started_at, s.created_at)
  ) then
    raise exception 'attachments_required';
  end if;
  update public.deal_stages
  set status = 'submitted', submitted_at = now(), auto_accept_reminded_at = null
  where id = p_stage returning * into s;
  perform private.log_stage_event(p_stage, v_uid, 'submitted', 'in_progress', 'submitted', p_comment);

  if s.payout_on_submit then
    perform private.settle_stage(p_stage, 'receipts', null, s.amount, 'payout on submitted receipts');
    select * into s from public.deal_stages where id = p_stage;
  else
    perform private.notify_deal_parties(s.deal_id, 'stage_submitted', jsonb_build_object('stage_id', p_stage), v_uid);
  end if;
  return s;
end $$;

-- submitted -> accepted (customer signs the act)
create or replace function public.accept_stage(p_stage uuid, p_comment text default null)
returns public.deal_stages
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.assert_active_user();
  s public.deal_stages := private.lock_stage(p_stage);
begin
  if not private.is_deal_customer(s.deal_id) then
    raise exception 'only_customer' using errcode = '42501';
  end if;
  if s.status <> 'submitted' then
    raise exception 'invalid_transition';
  end if;
  perform private.settle_stage(p_stage, 'customer', v_uid, s.amount, p_comment);
  select * into s from public.deal_stages where id = p_stage;
  return s;
end $$;

-- submitted -> in_progress (free revision within the window)
create or replace function public.request_revision(p_stage uuid, p_comment text)
returns public.deal_stages
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.assert_active_user();
  s public.deal_stages := private.lock_stage(p_stage);
begin
  if not private.is_deal_customer(s.deal_id) then
    raise exception 'only_customer' using errcode = '42501';
  end if;
  if s.status <> 'submitted' then
    raise exception 'invalid_transition';
  end if;
  if coalesce(trim(p_comment), '') = '' then
    raise exception 'revision_comment_required';
  end if;
  if s.revision_policy <> 'free' then
    raise exception 'revision_paid_only';
  end if;
  if now() > s.submitted_at + make_interval(hours => s.revision_window_hours) then
    raise exception 'revision_window_closed';
  end if;
  if s.revision_count >= s.max_free_revisions then
    raise exception 'revision_limit_reached';
  end if;
  update public.deal_stages
  set status = 'in_progress', revision_count = revision_count + 1,
      started_at = now(), submitted_at = null
  where id = p_stage returning * into s;
  perform private.log_stage_event(p_stage, v_uid, 'revision_requested', 'submitted', 'in_progress', p_comment);
  perform private.notify_deal_parties(s.deal_id, 'revision_requested', jsonb_build_object('stage_id', p_stage), v_uid);
  return s;
end $$;

-- ---------------------------------------------------------------------------
-- Disputes
-- ---------------------------------------------------------------------------
create or replace function private.assign_random_expert(p_dispute uuid)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_expert uuid;
  v_settings public.platform_settings;
begin
  select * into v_settings from public.platform_settings where id;
  select p.id into v_expert
  from public.profiles p
  where p.role = 'expert' and not p.is_blocked
  order by random() limit 1;
  if v_expert is null then
    return null; -- stays 'open'; admin assigns manually
  end if;
  update public.disputes
  set expert_id = v_expert, status = 'expert_assigned', assigned_at = now(),
      due_at = private.add_business_days(now(), v_settings.dispute_business_days),
      expert_fee = v_settings.expert_fee
  where id = p_dispute;
  perform private.notify(v_expert, 'dispute_assigned', jsonb_build_object('dispute_id', p_dispute));
  return v_expert;
end $$;

create or replace function private.open_dispute_internal(
  p_stage uuid, p_actor uuid, p_kind public.dispute_kind, p_reason text
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  s public.deal_stages;
  v_dispute uuid;
begin
  select * into s from public.deal_stages where id = p_stage;
  insert into public.disputes (stage_id, deal_id, kind, opened_by, reason)
  values (p_stage, s.deal_id, p_kind, p_actor, p_reason)
  returning id into v_dispute;
  update public.deal_stages set status = 'disputed' where id = p_stage;
  update public.workshops w set disputes_count = disputes_count + 1
  from public.deals d where d.id = s.deal_id and w.id = d.workshop_id and p_kind = 'dispute';
  perform private.log_stage_event(p_stage, p_actor,
    case p_kind when 'dispute' then 'dispute_opened' else 'escalated_to_expert' end,
    s.status, 'disputed', p_reason);
  perform private.notify_deal_parties(s.deal_id, 'dispute_opened',
    jsonb_build_object('stage_id', p_stage, 'dispute_id', v_dispute, 'kind', p_kind), p_actor);
  perform private.assign_random_expert(v_dispute);
  return v_dispute;
end $$;

-- submitted -> disputed (customer)
create or replace function public.open_dispute(p_stage uuid, p_reason text)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.assert_active_user();
  s public.deal_stages := private.lock_stage(p_stage);
begin
  if not private.is_deal_customer(s.deal_id) then
    raise exception 'only_customer' using errcode = '42501';
  end if;
  if s.status <> 'submitted' then
    raise exception 'invalid_transition';
  end if;
  if coalesce(length(trim(p_reason)), 0) < 10 then
    raise exception 'dispute_reason_required';
  end if;
  return private.open_dispute_internal(p_stage, v_uid, 'dispute', p_reason);
end $$;

-- Expert (or admin) resolves a dispute; money follows the conclusion.
create or replace function public.resolve_dispute(
  p_dispute uuid,
  p_resolution public.dispute_resolution,
  p_conclusion text,
  p_contractor_share_percent numeric default null,
  p_checklist_result jsonb default null
) returns public.disputes
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.assert_active_user();
  v_d public.disputes;
  s public.deal_stages;
  v_gross numeric;
begin
  select * into v_d from public.disputes where id = p_dispute for update;
  if not found then
    raise exception 'dispute_not_found';
  end if;
  if not (v_d.expert_id = v_uid or private.is_admin()) then
    raise exception 'only_assigned_expert' using errcode = '42501';
  end if;
  if v_d.status = 'resolved' then
    raise exception 'dispute_already_resolved';
  end if;
  if coalesce(length(trim(p_conclusion)), 0) < 10 then
    raise exception 'conclusion_required';
  end if;
  s := private.lock_stage(v_d.stage_id);
  if s.status <> 'disputed' then
    raise exception 'invalid_transition';
  end if;

  update public.disputes
  set status = 'resolved', resolution = p_resolution, conclusion = p_conclusion,
      checklist_result = p_checklist_result,
      contractor_share_percent = case when p_resolution = 'split' then p_contractor_share_percent end,
      resolved_by = v_uid, resolved_at = now()
  where id = p_dispute returning * into v_d;

  if p_resolution = 'rework' then
    update public.deal_stages set status = 'in_progress', started_at = now(), submitted_at = null
    where id = s.id;
    perform private.log_stage_event(s.id, v_uid, 'rework_by_expert', 'disputed', 'in_progress', p_conclusion);
    perform private.notify_deal_parties(s.deal_id, 'dispute_resolved',
      jsonb_build_object('dispute_id', p_dispute, 'resolution', p_resolution), v_uid);
  else
    v_gross := case p_resolution
      when 'release_to_contractor' then s.amount
      when 'refund_to_customer' then 0
      when 'split' then round(s.amount * p_contractor_share_percent / 100, 2)
    end;
    if v_gross is null then
      raise exception 'split_share_required';
    end if;
    perform private.settle_stage(s.id, 'expert', v_uid, v_gross, p_conclusion);
  end if;
  return v_d;
end $$;

-- ---------------------------------------------------------------------------
-- Extra (paid) work: proposed by either party on an active deal,
-- approved by the other one, then funded by the customer.
-- ---------------------------------------------------------------------------
create or replace function public.propose_extra_stage(
  p_deal uuid, p_parent_stage uuid, p_title text, p_description text,
  p_amount numeric, p_due_date date, p_acceptance_criteria jsonb default '[]'::jsonb
) returns public.deal_stages
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.assert_active_user();
  v_is_customer boolean := private.is_deal_customer(p_deal);
  s public.deal_stages;
begin
  if not private.is_deal_party(p_deal) then
    raise exception 'not_deal_party' using errcode = '42501';
  end if;
  if not exists (select 1 from public.deals where id = p_deal and status = 'active') then
    raise exception 'deal_not_active';
  end if;
  if p_parent_stage is not null
     and not exists (select 1 from public.deal_stages where id = p_parent_stage and deal_id = p_deal) then
    raise exception 'parent_stage_not_in_deal';
  end if;
  insert into public.deal_stages (
    deal_id, position, kind, parent_stage_id, title, description, amount, due_date,
    acceptance_criteria, is_critical, revision_policy, max_free_revisions,
    customer_approved_at, contractor_approved_at
  ) values (
    p_deal,
    (select coalesce(max(position), 0) + 1 from public.deal_stages where deal_id = p_deal),
    'extra', p_parent_stage, p_title, p_description, p_amount, p_due_date,
    coalesce(p_acceptance_criteria, '[]'::jsonb), true, 'free', 1,
    case when v_is_customer then now() end,
    case when not v_is_customer then now() end
  ) returning * into s;
  perform private.notify_deal_parties(p_deal, 'extra_stage_proposed', jsonb_build_object('stage_id', s.id), v_uid);
  return s;
end $$;

create or replace function public.approve_extra_stage(p_stage uuid)
returns public.deal_stages
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.assert_active_user();
  s public.deal_stages := private.lock_stage(p_stage);
begin
  if s.kind <> 'extra' or s.is_funded then
    raise exception 'not_pending_extra_stage';
  end if;
  if private.is_deal_customer(s.deal_id) then
    update public.deal_stages set customer_approved_at = coalesce(customer_approved_at, now())
    where id = p_stage returning * into s;
  elsif private.is_deal_contractor(s.deal_id) then
    update public.deal_stages set contractor_approved_at = coalesce(contractor_approved_at, now())
    where id = p_stage returning * into s;
  else
    raise exception 'not_deal_party' using errcode = '42501';
  end if;
  perform private.notify_deal_parties(s.deal_id, 'extra_stage_approved', jsonb_build_object('stage_id', p_stage), v_uid);
  return s;
end $$;

create or replace function public.reject_extra_stage(p_stage uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.assert_active_user();
  s public.deal_stages := private.lock_stage(p_stage);
begin
  if s.kind <> 'extra' or s.is_funded then
    raise exception 'not_pending_extra_stage';
  end if;
  if not private.is_deal_party(s.deal_id) then
    raise exception 'not_deal_party' using errcode = '42501';
  end if;
  delete from public.deal_stages where id = p_stage;
  perform private.notify_deal_parties(s.deal_id, 'extra_stage_rejected', jsonb_build_object('title', s.title), v_uid);
end $$;

create or replace function public.fund_extra_stage(p_stage uuid)
returns public.deal_stages
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.assert_active_user();
  s public.deal_stages := private.lock_stage(p_stage);
  d public.deals;
  v_fee numeric;
begin
  select * into d from public.deals where id = s.deal_id;
  if d.customer_id <> v_uid then
    raise exception 'only_customer_can_fund' using errcode = '42501';
  end if;
  if s.kind <> 'extra' or s.is_funded then
    raise exception 'not_pending_extra_stage';
  end if;
  if s.customer_approved_at is null or s.contractor_approved_at is null then
    raise exception 'extra_stage_not_approved';
  end if;
  v_fee := case when d.fee_waived then 0 else round(s.amount * d.customer_fee_percent / 100, 2) end;
  insert into public.escrow_transactions (deal_id, stage_id, type, party, amount, status, completed_at, provider_ref)
  values (s.deal_id, p_stage, 'deposit', 'customer', s.amount + v_fee, 'completed', now(), 'mock-' || gen_random_uuid());
  if v_fee > 0 then
    insert into public.escrow_transactions (deal_id, stage_id, type, party, amount, status, completed_at)
    values (s.deal_id, p_stage, 'fee', 'platform', v_fee, 'completed', now());
  end if;
  update public.deal_stages set is_funded = true, funded_at = now()
  where id = p_stage returning * into s;
  perform private.notify_deal_parties(s.deal_id, 'extra_stage_funded', jsonb_build_object('stage_id', p_stage), v_uid);
  return s;
end $$;

-- ===========================================================================
-- Reviews (only on completed deals, both directions)
-- ===========================================================================
create or replace function public.leave_review(
  p_deal uuid, p_score_overall smallint, p_score_quality smallint default null,
  p_score_timing smallint default null, p_nps smallint default null, p_comment text default null
) returns public.reviews
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.assert_active_user();
  d public.deals;
  v_contractor uuid;
  r public.reviews;
begin
  select * into d from public.deals where id = p_deal;
  if not found or not private.is_deal_party(p_deal) then
    raise exception 'not_deal_party' using errcode = '42501';
  end if;
  if d.status <> 'completed' then
    raise exception 'deal_not_completed';
  end if;
  v_contractor := private.deal_contractor_id(p_deal);

  if v_uid = d.customer_id then
    insert into public.reviews (deal_id, author_id, target_id, target_workshop_id,
                                score_overall, score_quality, score_timing, nps, comment)
    values (p_deal, v_uid, v_contractor, d.workshop_id,
            p_score_overall, p_score_quality, p_score_timing, p_nps, p_comment)
    returning * into r;
    update public.workshops set rating = (
      select round(avg(score_overall), 2) from public.reviews where target_workshop_id = d.workshop_id
    ) where id = d.workshop_id;
  else
    insert into public.reviews (deal_id, author_id, target_id, score_overall, score_quality, score_timing, comment)
    values (p_deal, v_uid, d.customer_id, p_score_overall, p_score_quality, p_score_timing, p_comment)
    returning * into r;
    update public.profiles set customer_rating = (
      select round(avg(score_overall), 2) from public.reviews
      where target_id = d.customer_id and target_workshop_id is null
    ) where id = d.customer_id;
  end if;
  return r;
end $$;

-- ===========================================================================
-- Admin
-- ===========================================================================
create or replace function private.assert_admin()
returns uuid language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := private.assert_active_user();
begin
  if not private.is_admin() then
    raise exception 'admin_only' using errcode = '42501';
  end if;
  return v_uid;
end $$;

create or replace function public.admin_set_workshop_status(p_workshop uuid, p_status public.workshop_status, p_comment text default null)
returns public.workshops
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.assert_admin();
  w public.workshops;
begin
  update public.workshops set status = p_status where id = p_workshop returning * into w;
  if not found then
    raise exception 'workshop_not_found';
  end if;
  perform private.notify(w.owner_id, 'workshop_status_changed',
    jsonb_build_object('status', p_status, 'comment', p_comment, 'by', v_uid));
  return w;
end $$;

create or replace function public.admin_set_user_role(p_user uuid, p_role public.user_role)
returns public.profiles
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.assert_admin();
  p public.profiles;
begin
  if p_user = v_uid then
    raise exception 'cannot_change_own_role';
  end if;
  update public.profiles set role = p_role where id = p_user returning * into p;
  return p;
end $$;

create or replace function public.admin_set_user_blocked(p_user uuid, p_blocked boolean)
returns public.profiles
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.assert_admin();
  p public.profiles;
begin
  if p_user = v_uid then
    raise exception 'cannot_block_self';
  end if;
  update public.profiles set is_blocked = p_blocked where id = p_user returning * into p;
  return p;
end $$;

create or replace function public.admin_assign_expert(p_dispute uuid, p_expert uuid)
returns public.disputes
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.assert_admin();
  v_d public.disputes;
  v_settings public.platform_settings;
begin
  if not exists (select 1 from public.profiles where id = p_expert and role = 'expert' and not is_blocked) then
    raise exception 'not_an_expert';
  end if;
  select * into v_settings from public.platform_settings where id;
  update public.disputes
  set expert_id = p_expert, status = 'expert_assigned', assigned_at = now(),
      due_at = private.add_business_days(now(), v_settings.dispute_business_days),
      expert_fee = coalesce(expert_fee, v_settings.expert_fee)
  where id = p_dispute and status <> 'resolved'
  returning * into v_d;
  if not found then
    raise exception 'dispute_not_open';
  end if;
  perform private.notify(p_expert, 'dispute_assigned', jsonb_build_object('dispute_id', p_dispute, 'by', v_uid));
  return v_d;
end $$;

-- MVP success criteria for the admin dashboard
create or replace function public.admin_mvp_metrics()
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := private.assert_admin();
  v_result jsonb;
begin
  select jsonb_build_object(
    'completed_deals', (select count(*) from public.deals where status = 'completed'),
    'active_deals', (select count(*) from public.deals where status = 'active'),
    'deals_with_dispute', (select count(distinct deal_id) from public.disputes where kind = 'dispute'),
    'deals_started', (select count(*) from public.deals where status in ('active', 'completed')),
    'nps', (
      select round(100.0 * (count(*) filter (where nps >= 9) - count(*) filter (where nps <= 6)) / nullif(count(*), 0), 1)
      from public.reviews where nps is not null
    ),
    'repeat_workshop_share', (
      select round(100.0 * count(*) filter (where n >= 2) / nullif(count(*), 0), 1)
      from (select workshop_id, count(*) n from public.deals where status in ('active', 'completed') group by workshop_id) x
    ),
    'escrow_balance', (
      select coalesce(sum(case when type = 'deposit' then amount when type in ('release', 'refund', 'fee') then -amount end), 0)
      from public.escrow_transactions where status <> 'cancelled'
    ),
    'platform_revenue', (
      select coalesce(sum(amount), 0) from public.escrow_transactions where type = 'fee' and status <> 'cancelled'
    ),
    'open_disputes', (select count(*) from public.disputes where status <> 'resolved')
  ) into v_result;
  return v_result;
end $$;

-- ===========================================================================
-- Scheduled jobs (pg_cron calls these)
-- ===========================================================================

-- Non-critical stages: auto-accept after their own timeout (reminder 24h before).
-- Critical stages: after platform_settings.silent_acceptance_hours of silence,
-- hand over to an expert instead of auto-accepting.
create or replace function private.process_stage_timeouts()
returns void
language plpgsql security definer set search_path = '' as $$
declare
  s record;
  v_settings public.platform_settings;
  v_customer uuid;
begin
  select * into v_settings from public.platform_settings where id;

  for s in
    select st.* from public.deal_stages st join public.deals d on d.id = st.deal_id
    where st.status = 'submitted' and d.status = 'active'
    for update of st skip locked
  loop
    select customer_id into v_customer from public.deals where id = s.deal_id;
    if not s.is_critical and s.auto_accept_after_hours is not null then
      if now() >= s.submitted_at + make_interval(hours => s.auto_accept_after_hours) then
        perform private.settle_stage(s.id, 'auto', null, s.amount, 'auto-accepted after timeout');
      elsif s.auto_accept_reminded_at is null
            and now() >= s.submitted_at + make_interval(hours => greatest(s.auto_accept_after_hours - 24, 0)) then
        perform private.notify(v_customer, 'auto_accept_reminder', jsonb_build_object('stage_id', s.id, 'deal_id', s.deal_id));
        update public.deal_stages set auto_accept_reminded_at = now() where id = s.id;
      end if;
    elsif s.is_critical then
      if now() >= s.submitted_at + make_interval(hours => v_settings.silent_acceptance_hours) then
        perform private.open_dispute_internal(s.id, null, 'silent_acceptance',
          'Заказчик не ответил на сдачу критичного этапа в срок; приёмку проводит эксперт технадзора.');
      elsif s.auto_accept_reminded_at is null
            and now() >= s.submitted_at + make_interval(hours => greatest(v_settings.silent_acceptance_hours - 24, 0)) then
        perform private.notify(v_customer, 'expert_escalation_reminder', jsonb_build_object('stage_id', s.id, 'deal_id', s.deal_id));
        update public.deal_stages set auto_accept_reminded_at = now() where id = s.id;
      end if;
    end if;
  end loop;
end $$;

create or replace function private.process_scheduled_payouts()
returns integer
language sql security definer set search_path = '' as $$
  with done as (
    update public.escrow_transactions
    set status = 'completed', completed_at = now(), provider_ref = coalesce(provider_ref, 'mock-' || gen_random_uuid())
    where status = 'scheduled' and scheduled_at <= now()
    returning 1
  )
  select count(*)::integer from done
$$;
