-- Senim: workshop segments (comfort / business / premium), qualification, rating and a guarantee fund.
--   * every workshop starts in "comfort"; business/premium need an approved qualification
--     (staff, experience, portfolio) AND enough completed deals with a good rating
--   * products carry a segment and cannot exceed the workshop's approved segment
--   * each segment requires a guarantee deposit held in the nominee account. Once the admin
--     turns on "guarantee_enforced", a workshop below its required guarantee cannot conclude
--     new contracts. The platform can use the guarantee to compensate a customer or to pay
--     another workshop to finish the job.
--   * rating: average review score, review count, completed deals, share of stages on time

create type public.segment as enum ('comfort', 'business', 'premium');

alter table public.workshops add column segment public.segment not null default 'comfort';
alter table public.workshops add column staff_count integer check (staff_count between 1 and 1000);
alter table public.workshops add column years_experience integer check (years_experience between 0 and 80);
alter table public.workshops add column guarantee_balance numeric(14,2) not null default 0;
alter table public.workshops add column reviews_count integer not null default 0;
alter table public.workshops add column on_time_percent numeric(5,2);

alter table public.products add column segment public.segment not null default 'comfort';
grant insert (segment) on public.products to authenticated;
grant update (segment) on public.products to authenticated;

alter table public.platform_settings
  add column guarantee_comfort numeric(14,2) not null default 300000,
  add column guarantee_business numeric(14,2) not null default 1500000,
  add column guarantee_premium numeric(14,2) not null default 5000000,
  add column business_min_deals integer not null default 10,
  add column business_min_rating numeric(3,2) not null default 4.5,
  add column premium_min_deals integer not null default 25,
  add column premium_min_rating numeric(3,2) not null default 4.7,
  add column guarantee_enforced boolean not null default false;
grant update (guarantee_comfort, guarantee_business, guarantee_premium, business_min_deals, business_min_rating,
              premium_min_deals, premium_min_rating, guarantee_enforced)
  on public.platform_settings to authenticated;

create or replace function private.segment_rank(p public.segment)
returns integer language sql immutable as $$
  select case p when 'comfort' then 1 when 'business' then 2 else 3 end
$$;

create or replace function private.required_guarantee(p public.segment)
returns numeric language sql stable security definer set search_path = '' as $$
  select case p when 'comfort' then guarantee_comfort when 'business' then guarantee_business else guarantee_premium end
  from public.platform_settings where id
$$;

-- a product cannot be listed above the workshop's approved segment
create or replace function private.products_segment_check()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if private.segment_rank(new.segment) > private.segment_rank((select segment from public.workshops where id = new.workshop_id)) then
    raise exception 'segment_not_allowed';
  end if;
  return new;
end $$;
create trigger products_segment_check before insert or update of segment, workshop_id on public.products
  for each row execute function private.products_segment_check();

-- ---------------------------------------------------------------------------
-- Qualification applications
-- ---------------------------------------------------------------------------
create type public.application_status as enum ('pending', 'approved', 'rejected');

create table public.segment_applications (
  id uuid primary key default gen_random_uuid(),
  workshop_id uuid not null references public.workshops (id) on delete cascade,
  requested public.segment not null check (requested <> 'comfort'),
  staff_count integer not null check (staff_count between 1 and 1000),
  years_experience integer not null check (years_experience between 0 and 80),
  materials text not null check (length(materials) between 10 and 2000),
  equipment text check (equipment is null or length(equipment) <= 2000),
  documents text[] not null default '{}',
  status public.application_status not null default 'pending',
  admin_comment text,
  decided_by uuid references public.profiles (id),
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index segment_applications_one_pending on public.segment_applications (workshop_id) where status = 'pending';
alter table public.segment_applications enable row level security;
grant select on public.segment_applications to authenticated;
grant insert (workshop_id, requested, staff_count, years_experience, materials, equipment, documents) on public.segment_applications to authenticated;
create policy seg_app_read on public.segment_applications for select to authenticated
  using (private.owns_workshop(workshop_id) or (select private.is_admin()));
create policy seg_app_insert on public.segment_applications for insert to authenticated
  with check (private.owns_workshop(workshop_id) and private.workshop_is_verified(workshop_id));

-- What a workshop still lacks for a segment (empty array = eligible on numbers).
create or replace function public.segment_gaps(p_workshop uuid, p_segment public.segment)
returns text[] language plpgsql stable security definer set search_path = '' as $$
declare
  w public.workshops;
  s public.platform_settings;
  gaps text[] := '{}';
begin
  select * into w from public.workshops where id = p_workshop;
  select * into s from public.platform_settings where id;
  if p_segment = 'business' then
    if w.completed_deals_count < s.business_min_deals then gaps := array_append(gaps, 'deals'); end if;
    if coalesce(w.rating, 0) < s.business_min_rating then gaps := array_append(gaps, 'rating'); end if;
  elsif p_segment = 'premium' then
    if w.completed_deals_count < s.premium_min_deals then gaps := array_append(gaps, 'deals'); end if;
    if coalesce(w.rating, 0) < s.premium_min_rating then gaps := array_append(gaps, 'rating'); end if;
  end if;
  if w.guarantee_balance < private.required_guarantee(p_segment) then gaps := array_append(gaps, 'guarantee'); end if;
  return gaps;
end $$;
grant execute on function public.segment_gaps(uuid, public.segment) to anon, authenticated;

create or replace function public.admin_decide_segment(p_application uuid, p_approve boolean, p_comment text default null)
returns public.segment_applications
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.assert_admin();
  a public.segment_applications;
begin
  update public.segment_applications
  set status = case when p_approve then 'approved' else 'rejected' end::public.application_status,
      admin_comment = p_comment, decided_by = v_uid, decided_at = now()
  where id = p_application and status = 'pending'
  returning * into a;
  if not found then
    raise exception 'application_not_pending';
  end if;
  if p_approve and cardinality(public.segment_gaps(a.workshop_id, a.requested)) > 0 then
    raise exception 'segment_requirements_not_met';
  end if;
  if p_approve then
    update public.workshops
    set segment = a.requested, staff_count = a.staff_count, years_experience = a.years_experience
    where id = a.workshop_id;
  end if;
  perform private.notify((select owner_id from public.workshops where id = a.workshop_id), 'segment_decided',
    jsonb_build_object('segment', a.requested, 'approved', p_approve, 'comment', p_comment));
  return a;
end $$;
grant execute on function public.admin_decide_segment(uuid, boolean, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Guarantee fund (held in the nominee account)
-- ---------------------------------------------------------------------------
create type public.guarantee_tx_type as enum ('deposit', 'compensation', 'completion', 'withdrawal');

create table public.guarantee_transactions (
  id uuid primary key default gen_random_uuid(),
  workshop_id uuid not null references public.workshops (id) on delete cascade,
  deal_id uuid references public.deals (id) on delete set null,
  type public.guarantee_tx_type not null,
  amount numeric(14,2) not null check (amount > 0),
  comment text,
  created_by uuid references public.profiles (id),
  provider text not null default 'mock',
  created_at timestamptz not null default now()
);
alter table public.guarantee_transactions enable row level security;
grant select on public.guarantee_transactions to authenticated;
create policy guarantee_read on public.guarantee_transactions for select to authenticated
  using (private.owns_workshop(workshop_id) or (select private.is_admin())
         or (deal_id is not null and private.is_deal_customer(deal_id)));

-- workshop tops up its guarantee (MVP: mock payment)
create or replace function public.deposit_guarantee(p_amount numeric)
returns public.workshops
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.assert_active_user();
  w public.workshops;
begin
  if p_amount is null or p_amount <= 0 then raise exception 'invalid_input'; end if;
  select * into w from public.workshops where owner_id = v_uid for update;
  if not found then raise exception 'workshop_not_found'; end if;
  insert into public.guarantee_transactions (workshop_id, type, amount, created_by, comment)
  values (w.id, 'deposit', p_amount, v_uid, 'mock deposit');
  update public.workshops set guarantee_balance = guarantee_balance + p_amount where id = w.id returning * into w;
  return w;
end $$;
grant execute on function public.deposit_guarantee(numeric) to authenticated;

-- admin uses the guarantee: refund the customer or pay another workshop to finish
create or replace function public.admin_use_guarantee(
  p_workshop uuid, p_deal uuid, p_type public.guarantee_tx_type, p_amount numeric, p_comment text
) returns public.workshops
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.assert_admin();
  w public.workshops;
begin
  if p_type not in ('compensation', 'completion', 'withdrawal') then raise exception 'invalid_input'; end if;
  if coalesce(length(trim(p_comment)), 0) < 5 then raise exception 'comment_required'; end if;
  select * into w from public.workshops where id = p_workshop for update;
  if not found then raise exception 'workshop_not_found'; end if;
  if p_amount is null or p_amount <= 0 or p_amount > w.guarantee_balance then raise exception 'guarantee_insufficient'; end if;
  insert into public.guarantee_transactions (workshop_id, deal_id, type, amount, comment, created_by)
  values (p_workshop, p_deal, p_type, p_amount, p_comment, v_uid);
  update public.workshops set guarantee_balance = guarantee_balance - p_amount where id = p_workshop returning * into w;
  if p_deal is not null then
    perform private.notify_deal_parties(p_deal, 'guarantee_used', jsonb_build_object('amount', p_amount, 'type', p_type));
  end if;
  return w;
end $$;
grant execute on function public.admin_use_guarantee(uuid, uuid, public.guarantee_tx_type, numeric, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Contracts need the guarantee once the platform enforces it
-- ---------------------------------------------------------------------------
create or replace function private.deals_guarantee_check()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  w public.workshops;
begin
  if new.status = 'awaiting_funding' and old.status is distinct from 'awaiting_funding'
     and (select guarantee_enforced from public.platform_settings where id) then
    select * into w from public.workshops where id = new.workshop_id;
    if w.guarantee_balance < private.required_guarantee(w.segment) then
      raise exception 'guarantee_insufficient';
    end if;
  end if;
  return new;
end $$;
create trigger deals_guarantee_check before update of status on public.deals
  for each row execute function private.deals_guarantee_check();

-- ---------------------------------------------------------------------------
-- Rating: review count and the share of stages accepted on time
-- ---------------------------------------------------------------------------
create or replace function private.refresh_workshop_stats(p_workshop uuid)
returns void language sql security definer set search_path = '' as $$
  update public.workshops w set
    reviews_count = (select count(*) from public.reviews r where r.target_workshop_id = p_workshop),
    rating = (select round(avg(score_overall), 2) from public.reviews r where r.target_workshop_id = p_workshop),
    on_time_percent = (
      select round(100.0 * count(*) filter (where s.closed_at::date <= s.due_date) / nullif(count(*), 0), 1)
      from public.deal_stages s join public.deals d on d.id = s.deal_id
      where d.workshop_id = p_workshop and s.kind = 'regular' and s.status = 'accepted'
        and s.due_date is not null and s.closed_at is not null
    )
  where w.id = p_workshop
$$;

create or replace function private.reviews_stats_trigger()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.target_workshop_id is not null then
    perform private.refresh_workshop_stats(new.target_workshop_id);
  end if;
  return null;
end $$;
create trigger reviews_stats after insert on public.reviews
  for each row execute function private.reviews_stats_trigger();

create or replace function private.stages_stats_trigger()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'accepted' and old.status is distinct from 'accepted' then
    perform private.refresh_workshop_stats((select workshop_id from public.deals where id = new.deal_id));
  end if;
  return null;
end $$;
create trigger stages_stats after update of status on public.deal_stages
  for each row execute function private.stages_stats_trigger();

-- backfill for existing workshops
select private.refresh_workshop_stats(id) from public.workshops;
