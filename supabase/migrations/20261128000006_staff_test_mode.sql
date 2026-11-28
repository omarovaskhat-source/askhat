-- Senim: staff test mode — a platform staff account can switch its own role
-- (customer / contractor / expert / admin) to try every screen with one login.

alter table public.profiles add column is_staff boolean not null default false;
-- existing administrators become staff; later staff are granted by SQL only
update public.profiles set is_staff = true where role = 'admin';

create function public.switch_my_role(p_role public.user_role)
returns public.profiles
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.assert_active_user();
  p public.profiles;
begin
  if not exists (select 1 from public.profiles where id = v_uid and is_staff) then
    raise exception 'staff_only' using errcode = '42501';
  end if;
  update public.profiles
  set role = p_role, onboarded_at = coalesce(onboarded_at, now()), data_consent_at = coalesce(data_consent_at, now())
  where id = v_uid
  returning * into p;
  return p;
end $$;
revoke all on function public.switch_my_role(public.user_role) from public, anon;
grant execute on function public.switch_my_role(public.user_role) to authenticated;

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
  if private.is_deal_customer(s.deal_id)
     and not (private.is_deal_contractor(s.deal_id) and private.my_role() = 'contractor') then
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
