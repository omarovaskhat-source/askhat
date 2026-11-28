-- Senim: the customer pays per the contract, not per stage.
--   After the sketch is approved and the contract signed, the customer deposits prepay_percent
--   of the contract amount (default 100 %); if less, the remainder is deposited in one payment
--   when the money runs out (typically before installation). Paying the workshop stage by stage
--   is the platform's job: each accepted stage is released from the deposit.

alter table public.deals add column prepay_percent integer not null default 100 check (prepay_percent between 10 and 100);
alter table public.deals add column deposited_amount numeric(14,2) not null default 0;
grant insert (prepay_percent) on public.deals to authenticated;
grant update (prepay_percent) on public.deals to authenticated;

-- deals already running keep what was deposited for them
update public.deals d set deposited_amount = coalesce((
  select sum(amount) from public.deal_stages s
  where s.deal_id = d.id and s.kind = 'regular' and not s.pre_contract and s.is_funded), 0);

-- the platform pays the workshop as each stage is accepted
update public.stage_templates set in_advance = true, payout_mode = 'on_accept' where not pre_contract;

create or replace function private.deals_before_update()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.status in ('draft', 'pending_signature')
     and (new.title, new.description, new.category, new.city, new.address, new.workshop_id, new.warranty_months, new.special_terms, new.prepay_percent)
         is distinct from
         (old.title, old.description, old.category, old.city, old.address, old.workshop_id, old.warranty_months, old.special_terms, old.prepay_percent)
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

-- Marks stages as covered by the deposit, in order, while the money lasts.
create or replace function private.cover_stages(p_deal uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_left numeric;
  s record;
begin
  select deposited_amount into v_left from public.deals where id = p_deal;
  v_left := v_left - coalesce((select sum(amount) from public.deal_stages
                               where deal_id = p_deal and kind = 'regular' and not pre_contract and is_funded), 0);
  for s in
    select id, amount from public.deal_stages
    where deal_id = p_deal and kind = 'regular' and not pre_contract and not is_funded
    order by position
  loop
    exit when s.amount > v_left;
    update public.deal_stages set is_funded = true, funded_at = now() where id = s.id;
    v_left := v_left - s.amount;
  end loop;
end $$;

create or replace function private.contract_total(p_deal uuid)
returns numeric language sql stable security definer set search_path = '' as $$
  select coalesce(sum(amount), 0) from public.deal_stages
  where deal_id = p_deal and kind = 'regular' and not pre_contract
$$;

-- Payment 1: prepay_percent of the contract right after signing.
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
  v_amount := round(private.contract_total(p_deal) * v_deal.prepay_percent / 100, 0);
  v_fee := case when v_deal.fee_waived then 0 else round(v_amount * v_deal.customer_fee_percent / 100, 2) end;
  if v_amount + v_fee > 0 then
    insert into public.escrow_transactions (deal_id, type, party, amount, status, completed_at, provider_ref)
    values (p_deal, 'deposit', 'customer', v_amount + v_fee, 'completed', now(), 'mock-' || gen_random_uuid());
  end if;
  if v_fee > 0 then
    insert into public.escrow_transactions (deal_id, type, party, amount, status, completed_at)
    values (p_deal, 'fee', 'platform', v_fee, 'completed', now());
  end if;
  update public.deals set status = 'active', funded_at = now(), deposited_amount = v_amount
  where id = p_deal returning * into v_deal;
  perform private.cover_stages(p_deal);
  perform private.notify_deal_parties(p_deal, 'deal_funded', jsonb_build_object('amount', v_amount), v_uid);
  return v_deal;
end $$;

-- Payment 2: the remainder of the contract in one payment.
create function public.fund_balance(p_deal uuid)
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
  if v_deal.status <> 'active' then
    raise exception 'deal_not_active';
  end if;
  v_amount := private.contract_total(p_deal) - v_deal.deposited_amount;
  if v_amount <= 0 then
    raise exception 'nothing_to_pay';
  end if;
  v_fee := case when v_deal.fee_waived then 0 else round(v_amount * v_deal.customer_fee_percent / 100, 2) end;
  insert into public.escrow_transactions (deal_id, type, party, amount, status, completed_at, provider_ref)
  values (p_deal, 'deposit', 'customer', v_amount + v_fee, 'completed', now(), 'mock-' || gen_random_uuid());
  if v_fee > 0 then
    insert into public.escrow_transactions (deal_id, type, party, amount, status, completed_at)
    values (p_deal, 'fee', 'platform', v_fee, 'completed', now());
  end if;
  update public.deals set deposited_amount = deposited_amount + v_amount where id = p_deal returning * into v_deal;
  perform private.cover_stages(p_deal);
  perform private.notify_deal_parties(p_deal, 'balance_paid', jsonb_build_object('amount', v_amount), v_uid);
  return v_deal;
end $$;
revoke all on function public.fund_balance(uuid) from public, anon;
grant execute on function public.fund_balance(uuid) to authenticated;

-- When the next stage is not covered by the deposit, remind the customer about the remainder.
create or replace function private.remind_stage_funding()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.closed_at is null or old.closed_at is not null then
    return new;
  end if;
  if exists (
    select 1 from public.deal_stages s join public.deals d on d.id = s.deal_id
    where s.deal_id = new.deal_id and s.kind = 'regular' and not s.pre_contract and not s.is_funded
      and s.closed_at is null and d.status = 'active'
  ) then
    perform private.notify((select customer_id from public.deals where id = new.deal_id), 'balance_due',
      jsonb_build_object('deal_id', new.deal_id));
  end if;
  return new;
end $$;
