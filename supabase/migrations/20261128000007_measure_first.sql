-- Senim: "measure first, then contract" flow with an advance + per-stage payment.
--   1. request  2. free measurement (before the contract)  3. agree amounts
--   4. both sign  5. advance for stages marked in_advance  6. remaining stages funded before they start

alter table public.deal_stages add column pre_contract boolean not null default false;
alter table public.deal_stages add column in_advance boolean not null default true;
alter table public.deal_stages drop constraint deal_stages_amount_check;
alter table public.deal_stages add constraint deal_stages_amount_check check (amount >= 0);
grant insert (in_advance) on public.deal_stages to authenticated;
grant update (in_advance) on public.deal_stages to authenticated;

alter table public.stage_templates add column pre_contract boolean not null default false;
alter table public.stage_templates add column in_advance boolean not null default true;
alter table public.stage_templates drop constraint stage_templates_default_share_percent_check;
alter table public.stage_templates add constraint stage_templates_default_share_percent_check check (default_share_percent >= 0);

-- measurement is free and happens before the contract; delivery is paid when it is due
update public.stage_templates set default_share_percent = 0, pre_contract = true, in_advance = false where code = 'measure';
update public.stage_templates set in_advance = false where code = 'delivery';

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
    if t.default_share_percent = 0 then
      v_amount := 0;                      -- free stage (e.g. measurement)
    elsif v_i = v_count then
      v_amount := p_total - v_allocated;  -- remainder goes to the last stage
    else
      v_amount := round(p_total * t.default_share_percent / v_sum_share / 1000) * 1000; -- whole thousands
    end if;
    v_allocated := v_allocated + v_amount;

    insert into public.deal_stages (
      deal_id, position, template_code, title, description, amount, acceptance_criteria,
      is_critical, revision_policy, revision_window_hours, max_free_revisions,
      auto_accept_after_hours, payout_on_submit, pre_contract, in_advance, is_funded
    ) values (
      p_deal, t.position, t.code,
      coalesce(t.title ->> v_locale::text, t.title ->> 'ru'),
      coalesce(t.description ->> v_locale::text, t.description ->> 'ru'),
      v_amount,
      coalesce(t.acceptance_criteria -> v_locale::text, t.acceptance_criteria -> 'ru', '[]'::jsonb),
      t.is_critical, t.revision_policy, t.revision_window_hours, t.max_free_revisions,
      t.auto_accept_after_hours, t.payout_on_submit, t.pre_contract, t.in_advance, v_amount = 0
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
  if not exists (
    select 1 from public.deals d
    where d.id = s.deal_id
      and (d.status = 'active'
           or (s.pre_contract and d.status in ('draft', 'pending_signature') and d.customer_id is not null))
  ) then
    raise exception 'deal_not_active';
  end if;
  return s;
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

  select coalesce(sum(amount), 0) into v_amount from public.deal_stages
  where deal_id = p_deal and kind = 'regular' and in_advance and not is_funded;
  v_fee := case when v_deal.fee_waived then 0 else round(v_amount * v_deal.customer_fee_percent / 100, 2) end;

  if v_amount + v_fee > 0 then
    insert into public.escrow_transactions (deal_id, type, party, amount, status, completed_at, provider_ref)
    values (p_deal, 'deposit', 'customer', v_amount + v_fee, 'completed', now(), 'mock-' || gen_random_uuid());
  end if;
  if v_fee > 0 then
    insert into public.escrow_transactions (deal_id, type, party, amount, status, completed_at)
    values (p_deal, 'fee', 'platform', v_fee, 'completed', now());
  end if;

  update public.deal_stages set is_funded = true, funded_at = now()
  where deal_id = p_deal and kind = 'regular' and in_advance and not is_funded;

  update public.deals set status = 'active', funded_at = now()
  where id = p_deal returning * into v_deal;

  perform private.notify_deal_parties(p_deal, 'deal_funded', jsonb_build_object('amount', v_amount), v_uid);
  return v_deal;
end $$;

-- Customer reserves a stage that was not part of the advance (e.g. delivery) before it starts.
create function public.fund_stage(p_stage uuid)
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
  if d.status <> 'active' or s.kind <> 'regular' or s.is_funded then
    raise exception 'invalid_transition';
  end if;
  v_fee := case when d.fee_waived then 0 else round(s.amount * d.customer_fee_percent / 100, 2) end;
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
revoke all on function public.fund_stage(uuid) from public, anon;
grant execute on function public.fund_stage(uuid) to authenticated;

-- When a stage outside the advance becomes due, remind the customer to reserve it.
create or replace function private.remind_stage_funding()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  r record;
begin
  if new.closed_at is null or old.closed_at is not null then
    return new;
  end if;
  for r in
    select s.id, s.deal_id from public.deal_stages s
    where s.deal_id = new.deal_id and s.kind = 'regular' and not s.is_funded and s.closed_at is null
      and exists (select 1 from public.stage_dependencies sd where sd.stage_id = s.id and sd.depends_on_stage_id = new.id)
      and not exists (
        select 1 from public.stage_dependencies sd join public.deal_stages dep on dep.id = sd.depends_on_stage_id
        where sd.stage_id = s.id and dep.closed_at is null and dep.id <> new.id)
  loop
    perform private.notify((select customer_id from public.deals where id = r.deal_id), 'stage_funding_due',
      jsonb_build_object('deal_id', r.deal_id, 'stage_id', r.id));
  end loop;
  return new;
end $$;
create trigger deal_stages_remind_funding after update of closed_at on public.deal_stages
  for each row execute function private.remind_stage_funding();
