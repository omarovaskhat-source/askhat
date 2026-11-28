-- Senim: the workshop-friendly path agreed with the founder
--   request without a price -> free measurement -> free design project (sketches, dimensions;
--   its cost is part of production) -> the workshop prices the stages, both agree
--   -> two-sided contract on the platform -> materials advance held in the bank
--   -> production -> installation -> on the final acceptance the workshop receives everything.
-- Plus planned durations so every stage shows its dates and the deal its final deadline.

alter type public.tx_status add value if not exists 'held';

create type public.payout_mode as enum ('on_accept', 'at_completion');

alter table public.deal_stages add column duration_days integer check (duration_days between 1 and 365);
alter table public.deal_stages add column payout_mode public.payout_mode not null default 'on_accept';
grant insert (duration_days, payout_mode) on public.deal_stages to authenticated;
grant update (duration_days, payout_mode) on public.deal_stages to authenticated;

alter table public.stage_templates add column duration_days integer;
alter table public.stage_templates add column fixed_amount numeric(14,2);
alter table public.stage_templates add column payout_mode public.payout_mode not null default 'on_accept';

update public.stage_templates set duration_days = 3, default_share_percent = 0, fixed_amount = null,
  pre_contract = true, in_advance = false, payout_mode = 'on_accept', depends_on = '{}' where code = 'measure';
update public.stage_templates set duration_days = 7, default_share_percent = 0, fixed_amount = null,
  pre_contract = true, in_advance = false, payout_mode = 'on_accept', depends_on = '{measure}',
  is_critical = true, auto_accept_after_hours = null, payout_on_submit = false where code = 'design';
update public.stage_templates set duration_days = 7, default_share_percent = 40, fixed_amount = null,
  pre_contract = false, in_advance = true, payout_mode = 'at_completion', depends_on = '{design}',
  payout_on_submit = false,
  description = '{"ru":"Закупка основных материалов по спецификации; деньги ждут в банке до финальной приёмки","kk":"Спецификация бойынша негізгі материалдарды сатып алу; ақша соңғы қабылдауға дейін банкте сақталады","en":"Purchase of the main materials per specification; the money stays in the bank until the final acceptance"}'
  where code = 'materials';
update public.stage_templates set duration_days = 21, default_share_percent = 45, fixed_amount = null,
  pre_contract = false, in_advance = false, payout_mode = 'at_completion', depends_on = '{materials}' where code = 'production';
update public.stage_templates set duration_days = 3, default_share_percent = 15, fixed_amount = null,
  pre_contract = false, in_advance = false, payout_mode = 'on_accept', depends_on = '{production}' where code = 'delivery';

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
  v_fixed numeric;
  v_rest numeric;
begin
  if not private.is_deal_party(p_deal) then
    raise exception 'not_deal_party' using errcode = '42501';
  end if;
  if not private.deal_is_editable(p_deal) then
    raise exception 'deal_not_editable';
  end if;
  if p_total is null or p_total < 0 then
    raise exception 'invalid_total';
  end if;
  if exists (select 1 from public.deal_stages where deal_id = p_deal) then
    raise exception 'deal_already_has_stages';
  end if;

  select locale into v_locale from public.profiles where id = v_uid;
  select sum(default_share_percent), count(*) into v_sum_share, v_count from public.stage_templates;
  select coalesce(sum(fixed_amount), 0) into v_fixed from public.stage_templates;

  v_rest := greatest(p_total - v_fixed, 0); -- fixed-price stages (design) come off the top
  for t in select * from public.stage_templates order by position loop
    v_i := v_i + 1;
    if t.fixed_amount is not null then
      v_amount := t.fixed_amount;         -- fixed price (e.g. design project)
    elsif t.default_share_percent = 0 then
      v_amount := 0;                      -- free stage (e.g. measurement)
    elsif v_i = v_count then
      v_amount := v_rest - v_allocated;   -- remainder goes to the last stage
    else
      v_amount := round(v_rest * t.default_share_percent / nullif(v_sum_share, 0) / 1000) * 1000; -- whole thousands
    end if;
    if t.fixed_amount is null then
      v_allocated := v_allocated + v_amount;
    end if;

    insert into public.deal_stages (
      deal_id, position, template_code, title, description, amount, acceptance_criteria,
      is_critical, revision_policy, revision_window_hours, max_free_revisions,
      auto_accept_after_hours, payout_on_submit, pre_contract, in_advance, is_funded, duration_days, payout_mode
    ) values (
      p_deal, t.position, t.code,
      coalesce(t.title ->> v_locale::text, t.title ->> 'ru'),
      coalesce(t.description ->> v_locale::text, t.description ->> 'ru'),
      v_amount,
      coalesce(t.acceptance_criteria -> v_locale::text, t.acceptance_criteria -> 'ru', '[]'::jsonb),
      t.is_critical, t.revision_policy, t.revision_window_hours, t.max_free_revisions,
      t.auto_accept_after_hours, t.payout_on_submit, t.pre_contract, t.in_advance, t.pre_contract and v_amount = 0, t.duration_days, t.payout_mode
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

create or replace function public.fund_stage(p_stage uuid)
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
  -- active deals, or paid pre-contract stages (design) before the contract
  if not (d.status = 'active' or (s.pre_contract and d.status in ('draft', 'pending_signature')))
     or s.kind <> 'regular' or s.is_funded then
    raise exception 'invalid_transition';
  end if;
  v_fee := case when coalesce(d.fee_waived, true) then 0 else round(s.amount * d.customer_fee_percent / 100, 2) end;
  if s.amount + v_fee > 0 then
    insert into public.escrow_transactions (deal_id, stage_id, type, party, amount, status, completed_at, provider_ref)
    values (s.deal_id, p_stage, 'deposit', 'customer', s.amount + v_fee, 'completed', now(), 'mock-' || gen_random_uuid());
  end if;
  if v_fee > 0 then
    insert into public.escrow_transactions (deal_id, stage_id, type, party, amount, status, completed_at)
    values (s.deal_id, p_stage, 'fee', 'platform', v_fee, 'completed', now());
  end if;
  update public.deal_stages set is_funded = true, funded_at = now() where id = p_stage returning * into s;
  perform private.notify_deal_parties(s.deal_id, 'stage_funded', jsonb_build_object('stage_id', p_stage), v_uid);
  return s;
end $$;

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
  v_hold boolean;
begin
  select * into s from public.deal_stages where id = p_stage for update;
  select * into d from public.deals where id = s.deal_id;
  select * into v_settings from public.platform_settings where id;
  v_payout_at := now() + make_interval(hours => v_settings.payout_delay_hours);
  -- stages paid "at completion" keep the workshop's money in the bank until the final acceptance
  v_hold := s.payout_mode = 'at_completion';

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
      values (s.deal_id, p_stage, 'release', 'contractor', v_net,
              case when v_hold then 'held' else 'scheduled' end::public.tx_status, case when v_hold then null else v_payout_at end);
    end if;
    if v_fee > 0 then
      insert into public.escrow_transactions (deal_id, stage_id, type, party, amount, status, scheduled_at)
      values (s.deal_id, p_stage, 'fee', 'platform', v_fee,
              case when v_hold then 'held' else 'scheduled' end::public.tx_status, case when v_hold then null else v_payout_at end);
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
    -- final acceptance: everything held for completion goes to the workshop now
    update public.escrow_transactions
    set status = 'scheduled',
        scheduled_at = now() + make_interval(hours => (select payout_delay_hours from public.platform_settings where id))
    where deal_id = p_deal and status = 'held';
    update public.workshops
    set completed_deals_count = completed_deals_count + 1
    where id = v_workshop;
    perform private.notify_deal_parties(p_deal, 'deal_completed', '{}'::jsonb);
  end if;
end $$;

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
      from public.escrow_transactions where status not in ('cancelled', 'held')
    ),
    'platform_revenue', (
      select coalesce(sum(amount), 0) from public.escrow_transactions where type = 'fee' and status <> 'cancelled'
    ),
    'open_disputes', (select count(*) from public.disputes where status <> 'resolved')
  ) into v_result;
  return v_result;
end $$;


-- ---------------------------------------------------------------------------
-- Contract terms that both parties sign (part of the signed version)
-- ---------------------------------------------------------------------------
alter table public.deals add column warranty_months integer not null default 12 check (warranty_months between 0 and 120);
alter table public.deals add column special_terms text check (special_terms is null or length(special_terms) <= 4000);
grant insert (warranty_months, special_terms) on public.deals to authenticated;
grant update (warranty_months, special_terms) on public.deals to authenticated;

create or replace function private.deals_before_update()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.status in ('draft', 'pending_signature')
     and (new.title, new.description, new.category, new.city, new.address, new.workshop_id, new.warranty_months, new.special_terms)
         is distinct from
         (old.title, old.description, old.category, old.city, old.address, old.workshop_id, old.warranty_months, old.special_terms)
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
  if exists (select 1 from public.deal_stages where deal_id = p_deal and pre_contract and closed_at is null) then
    raise exception 'measurement_not_accepted';
  end if;
  -- the workshop must price every paid stage before the contract is signed
  if exists (select 1 from public.deal_stages where deal_id = p_deal and kind = 'regular' and not pre_contract and amount <= 0) then
    raise exception 'amounts_missing';
  end if;
  if not exists (select 1 from public.workshops where id = v_deal.workshop_id and status = 'verified') then
    raise exception 'workshop_not_verified';
  end if;

  -- a staff test account can be both sides of a deal: the selected role decides who signs
  if v_uid = v_deal.customer_id
     and not (private.is_deal_contractor(p_deal) and private.my_role() = 'contractor') then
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
