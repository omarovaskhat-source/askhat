-- Senim: полная установка базы одним запросом (все миграции из supabase/migrations по порядку).
-- Выполнять ОДИН раз в новом пустом проекте Supabase: SQL Editor -> New query -> вставить -> Run.
-- Файл собран автоматически, правки вносите в supabase/migrations/*.sql.

-- ===================== 20261128000001_schema.sql =====================
-- Senim: core schema (approved schema v3)
-- Tables, enums, indexes. Business logic lives in 0002, RLS in 0003.

create schema if not exists private;

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------
create type public.user_role as enum ('customer', 'contractor', 'expert', 'admin');
create type public.app_locale as enum ('ru', 'kk', 'en');
create type public.workshop_status as enum ('pending', 'verified', 'suspended', 'excluded');
create type public.furniture_category as enum ('cabinet_furniture', 'kitchen');
create type public.deal_status as enum (
  'draft', 'pending_signature', 'awaiting_funding', 'active', 'completed', 'cancelled'
);
create type public.stage_status as enum ('draft', 'in_progress', 'submitted', 'accepted', 'disputed');
create type public.stage_kind as enum ('regular', 'extra');
create type public.revision_policy as enum ('free', 'paid_only');
create type public.attachment_kind as enum ('photo', 'document', 'receipt');
create type public.dispute_kind as enum ('dispute', 'silent_acceptance');
create type public.dispute_status as enum ('open', 'expert_assigned', 'resolved');
create type public.dispute_resolution as enum (
  'release_to_contractor', 'refund_to_customer', 'split', 'rework'
);
create type public.acceptance_basis as enum ('customer', 'auto', 'receipts', 'expert');
create type public.tx_type as enum ('deposit', 'release', 'refund', 'fee');
create type public.tx_status as enum ('scheduled', 'completed', 'cancelled');
create type public.tx_party as enum ('customer', 'contractor', 'platform');
create type public.verification_check_type as enum ('bin', 'tax_debt', 'court_cases', 'other');
create type public.verification_result as enum ('passed', 'warning', 'failed');

-- ---------------------------------------------------------------------------
-- Platform settings (single row)
-- ---------------------------------------------------------------------------
create table public.platform_settings (
  id boolean primary key default true check (id),
  customer_fee_percent numeric(5,2) not null default 2 check (customer_fee_percent between 0 and 100),
  contractor_fee_percent numeric(5,2) not null default 3 check (contractor_fee_percent between 0 and 100),
  free_deals_limit integer not null default 100 check (free_deals_limit >= 0),
  silent_acceptance_hours integer not null default 72 check (silent_acceptance_hours > 0),
  payout_delay_hours integer not null default 24 check (payout_delay_hours >= 0),
  dispute_business_days integer not null default 10 check (dispute_business_days > 0),
  expert_fee numeric(14,2) not null default 30000 check (expert_fee >= 0),
  bank_partner_name text not null default 'Банк-партнёр',
  updated_at timestamptz not null default now()
);
insert into public.platform_settings (id) values (true);

-- ---------------------------------------------------------------------------
-- Profiles & workshops
-- ---------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  role public.user_role not null default 'customer',
  full_name text,
  phone text,
  avatar_url text,
  locale public.app_locale not null default 'ru',
  is_blocked boolean not null default false,
  data_consent_at timestamptz,
  onboarded_at timestamptz,
  acquisition_channel text,
  residential_complex text,
  customer_rating numeric(3,2),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.workshops (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null unique references public.profiles (id) on delete restrict,
  name text not null check (length(trim(name)) between 2 and 120),
  bin text not null check (bin ~ '^\d{12}$'),
  city text not null default 'Астана',
  categories public.furniture_category[] not null default '{}',
  -- multilingual: {"ru": "...", "kk": "...", "en": "..."}
  description jsonb not null default '{}'::jsonb check (jsonb_typeof(description) = 'object'),
  portfolio text[] not null default '{}',
  status public.workshop_status not null default 'pending',
  rating numeric(3,2),
  completed_deals_count integer not null default 0,
  disputes_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index workshops_status_idx on public.workshops (status);

create table public.verification_checks (
  id uuid primary key default gen_random_uuid(),
  workshop_id uuid not null references public.workshops (id) on delete cascade,
  check_type public.verification_check_type not null,
  result public.verification_result not null,
  source text,
  details text,
  checked_by uuid references public.profiles (id),
  checked_at timestamptz not null default now()
);
create index verification_checks_workshop_idx on public.verification_checks (workshop_id);

-- ---------------------------------------------------------------------------
-- Stage templates (catalogue, i18n titles)
-- ---------------------------------------------------------------------------
create table public.stage_templates (
  code text primary key,
  position integer not null,
  title jsonb not null,
  description jsonb not null default '{}'::jsonb,
  default_share_percent numeric(5,2) not null check (default_share_percent > 0),
  is_critical boolean not null,
  revision_policy public.revision_policy not null,
  revision_window_hours integer not null default 48,
  max_free_revisions integer not null default 0,
  auto_accept_after_hours integer,
  payout_on_submit boolean not null default false,
  depends_on text[] not null default '{}',
  acceptance_criteria jsonb not null default '[]'::jsonb,
  check (not is_critical or auto_accept_after_hours is null),
  check (not payout_on_submit or not is_critical)
);

-- ---------------------------------------------------------------------------
-- Deals
-- ---------------------------------------------------------------------------
create table public.deals (
  id uuid primary key default gen_random_uuid(),
  created_by uuid not null references public.profiles (id),
  customer_id uuid references public.profiles (id),
  workshop_id uuid not null references public.workshops (id),
  invite_token uuid not null unique default gen_random_uuid(),
  title text not null check (length(trim(title)) between 3 and 200),
  description text,
  category public.furniture_category not null default 'cabinet_furniture',
  city text not null default 'Астана',
  address text,
  currency char(3) not null default 'KZT',
  status public.deal_status not null default 'draft',
  version integer not null default 1,
  last_edited_by uuid references public.profiles (id),
  total_amount numeric(14,2) not null default 0,
  -- fees are fixed when both parties have signed
  customer_fee_percent numeric(5,2),
  contractor_fee_percent numeric(5,2),
  fee_waived boolean,
  customer_signed_at timestamptz,
  customer_signed_version integer,
  contractor_signed_at timestamptz,
  contractor_signed_version integer,
  funded_at timestamptz,
  completed_at timestamptz,
  cancelled_at timestamptz,
  cancelled_by uuid references public.profiles (id),
  cancel_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (status = 'draft' or status = 'cancelled' or customer_id is not null)
);
create index deals_customer_idx on public.deals (customer_id);
create index deals_workshop_idx on public.deals (workshop_id);
create index deals_status_idx on public.deals (status);

create table public.deal_versions (
  id uuid primary key default gen_random_uuid(),
  deal_id uuid not null references public.deals (id) on delete cascade,
  version integer not null,
  snapshot jsonb not null,
  signed_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  unique (deal_id, version, signed_by)
);

create table public.deal_stages (
  id uuid primary key default gen_random_uuid(),
  deal_id uuid not null references public.deals (id) on delete cascade,
  position integer not null default 0,
  template_code text references public.stage_templates (code),
  kind public.stage_kind not null default 'regular',
  parent_stage_id uuid references public.deal_stages (id) on delete set null,
  title text not null check (length(trim(title)) between 2 and 200),
  description text,
  amount numeric(14,2) not null check (amount > 0),
  due_date date,
  -- [{"item": "...", "method": "..."}]
  acceptance_criteria jsonb not null default '[]'::jsonb check (jsonb_typeof(acceptance_criteria) = 'array'),
  is_critical boolean not null default true,
  revision_policy public.revision_policy not null default 'free',
  revision_window_hours integer not null default 48 check (revision_window_hours > 0),
  max_free_revisions integer not null default 2 check (max_free_revisions >= 0),
  revision_count integer not null default 0,
  auto_accept_after_hours integer check (auto_accept_after_hours > 0),
  payout_on_submit boolean not null default false,
  status public.stage_status not null default 'draft',
  is_funded boolean not null default false,
  funded_at timestamptz,
  started_at timestamptz,
  submitted_at timestamptz,
  accepted_at timestamptz,
  closed_at timestamptz,
  auto_accepted boolean not null default false,
  auto_accept_reminded_at timestamptz,
  customer_approved_at timestamptz,
  contractor_approved_at timestamptz,
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (not is_critical or auto_accept_after_hours is null),
  check (not payout_on_submit or not is_critical),
  check (kind = 'extra' or parent_stage_id is null)
);
create index deal_stages_deal_idx on public.deal_stages (deal_id, position);
create index deal_stages_submitted_idx on public.deal_stages (status, submitted_at) where status = 'submitted';

create table public.stage_dependencies (
  stage_id uuid not null references public.deal_stages (id) on delete cascade,
  depends_on_stage_id uuid not null references public.deal_stages (id) on delete cascade,
  primary key (stage_id, depends_on_stage_id),
  check (stage_id <> depends_on_stage_id)
);
create index stage_dependencies_dep_idx on public.stage_dependencies (depends_on_stage_id);

create table public.stage_attachments (
  id uuid primary key default gen_random_uuid(),
  stage_id uuid not null references public.deal_stages (id) on delete cascade,
  deal_id uuid not null references public.deals (id) on delete cascade,
  uploaded_by uuid not null references public.profiles (id),
  storage_path text not null unique,
  kind public.attachment_kind not null default 'photo',
  caption text,
  created_at timestamptz not null default now()
);
create index stage_attachments_stage_idx on public.stage_attachments (stage_id);

create table public.stage_events (
  id bigint generated always as identity primary key,
  stage_id uuid not null references public.deal_stages (id) on delete cascade,
  deal_id uuid not null references public.deals (id) on delete cascade,
  actor_id uuid references public.profiles (id), -- null = system
  event text not null,
  from_status public.stage_status,
  to_status public.stage_status,
  comment text,
  created_at timestamptz not null default now()
);
create index stage_events_deal_idx on public.stage_events (deal_id, created_at);

create sequence public.acceptance_act_seq;

create table public.acceptance_acts (
  id uuid primary key default gen_random_uuid(),
  act_number text not null unique,
  stage_id uuid not null unique references public.deal_stages (id) on delete cascade,
  deal_id uuid not null references public.deals (id) on delete cascade,
  basis public.acceptance_basis not null,
  accepted_by uuid references public.profiles (id),
  amount numeric(14,2) not null,
  contractor_fee numeric(14,2) not null default 0,
  contractor_payout numeric(14,2) not null,
  pdf_path text,
  signed_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Disputes
-- ---------------------------------------------------------------------------
create table public.disputes (
  id uuid primary key default gen_random_uuid(),
  stage_id uuid not null references public.deal_stages (id) on delete cascade,
  deal_id uuid not null references public.deals (id) on delete cascade,
  kind public.dispute_kind not null default 'dispute',
  opened_by uuid references public.profiles (id), -- null = system escalation
  reason text not null,
  status public.dispute_status not null default 'open',
  expert_id uuid references public.profiles (id),
  assigned_at timestamptz,
  due_at timestamptz,
  conclusion text,
  checklist_result jsonb,
  resolution public.dispute_resolution,
  contractor_share_percent numeric(5,2) check (contractor_share_percent between 0 and 100),
  expert_fee numeric(14,2),
  resolved_by uuid references public.profiles (id),
  resolved_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index disputes_one_open_per_stage on public.disputes (stage_id) where status <> 'resolved';
create index disputes_expert_idx on public.disputes (expert_id);
create index disputes_deal_idx on public.disputes (deal_id);

-- ---------------------------------------------------------------------------
-- Chat, money, reviews, notifications
-- ---------------------------------------------------------------------------
create table public.messages (
  id uuid primary key default gen_random_uuid(),
  deal_id uuid not null references public.deals (id) on delete cascade,
  sender_id uuid not null references public.profiles (id),
  body text check (body is null or length(body) between 1 and 4000),
  attachment_path text,
  created_at timestamptz not null default now(),
  check (body is not null or attachment_path is not null)
);
create index messages_deal_idx on public.messages (deal_id, created_at);

create table public.escrow_transactions (
  id uuid primary key default gen_random_uuid(),
  deal_id uuid not null references public.deals (id) on delete cascade,
  stage_id uuid references public.deal_stages (id) on delete set null,
  type public.tx_type not null,
  party public.tx_party not null,
  amount numeric(14,2) not null check (amount > 0),
  status public.tx_status not null default 'completed',
  provider text not null default 'mock',
  provider_ref text,
  scheduled_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now()
);
create index escrow_tx_deal_idx on public.escrow_transactions (deal_id);
create index escrow_tx_scheduled_idx on public.escrow_transactions (scheduled_at) where status = 'scheduled';

create table public.reviews (
  id uuid primary key default gen_random_uuid(),
  deal_id uuid not null references public.deals (id) on delete cascade,
  author_id uuid not null references public.profiles (id),
  target_id uuid not null references public.profiles (id),
  target_workshop_id uuid references public.workshops (id),
  score_overall smallint not null check (score_overall between 1 and 5),
  score_quality smallint check (score_quality between 1 and 5),
  score_timing smallint check (score_timing between 1 and 5),
  nps smallint check (nps between 0 and 10),
  comment text check (comment is null or length(comment) <= 2000),
  created_at timestamptz not null default now(),
  unique (deal_id, author_id)
);
create index reviews_workshop_idx on public.reviews (target_workshop_id);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  type text not null,
  payload jsonb not null default '{}'::jsonb,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_user_idx on public.notifications (user_id, created_at desc);

-- ===================== 20261128000002_functions.sql =====================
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

-- ===================== 20261128000003_rls.sql =====================
-- Senim: privileges and Row Level Security.
-- Principle: authenticated users get column-level grants only for the
-- columns they may legitimately edit; status, money and verification
-- columns are changed exclusively by SECURITY DEFINER functions.

-- ---------------------------------------------------------------------------
-- Reset default grants (Supabase grants ALL to anon/authenticated by default)
-- ---------------------------------------------------------------------------
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke all on all functions in schema public from public, anon, authenticated;
revoke all on schema private from public, anon, authenticated;
revoke all on all functions in schema private from public, anon, authenticated;

-- (workshops RLS references deals, so deals policies read workshops via a definer helper)
create or replace function private.owns_workshop(p_workshop uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.workshops where id = p_workshop and owner_id = (select auth.uid()))
$$;
revoke all on function private.owns_workshop(uuid) from public;

create or replace function private.workshop_is_verified(p_workshop uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.workshops where id = p_workshop and status = 'verified')
$$;
revoke all on function private.workshop_is_verified(uuid) from public;

create or replace function private.has_deal_with_workshop(p_workshop uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.deals d where d.workshop_id = p_workshop and private.can_view_deal(d.id))
$$;
revoke all on function private.has_deal_with_workshop(uuid) from public;

-- RLS helper functions must be callable from policies.
grant usage on schema private to anon, authenticated;
grant execute on function
  private.my_role(), private.is_admin(), private.deal_contractor_id(uuid),
  private.is_deal_customer(uuid), private.is_deal_contractor(uuid), private.is_deal_party(uuid),
  private.is_deal_expert(uuid), private.can_view_deal(uuid), private.deal_is_editable(uuid),
  private.can_view_profile(uuid), private.try_uuid(text), private.owns_workshop(uuid),
  private.workshop_is_verified(uuid), private.has_deal_with_workshop(uuid)
to anon, authenticated;

-- Public RPCs
grant execute on function
  public.complete_onboarding(public.user_role, text, text, public.app_locale, boolean, text, text),
  public.apply_stage_templates(uuid, numeric),
  public.get_deal_invite(uuid),
  public.claim_deal_invite(uuid),
  public.sign_deal(uuid, integer),
  public.cancel_deal(uuid, text),
  public.fund_deal(uuid),
  public.start_stage(uuid),
  public.submit_stage(uuid, text),
  public.accept_stage(uuid, text),
  public.request_revision(uuid, text),
  public.open_dispute(uuid, text),
  public.resolve_dispute(uuid, public.dispute_resolution, text, numeric, jsonb),
  public.propose_extra_stage(uuid, uuid, text, text, numeric, date, jsonb),
  public.approve_extra_stage(uuid),
  public.reject_extra_stage(uuid),
  public.fund_extra_stage(uuid),
  public.leave_review(uuid, smallint, smallint, smallint, smallint, text),
  public.admin_set_workshop_status(uuid, public.workshop_status, text),
  public.admin_set_user_role(uuid, public.user_role),
  public.admin_set_user_blocked(uuid, boolean),
  public.admin_assign_expert(uuid, uuid),
  public.admin_mvp_metrics()
to authenticated;

-- Invite preview works before sign-up (the token itself is the secret).
grant execute on function public.get_deal_invite(uuid) to anon;

-- ---------------------------------------------------------------------------
-- Enable RLS everywhere
-- ---------------------------------------------------------------------------
alter table public.platform_settings enable row level security;
alter table public.profiles enable row level security;
alter table public.workshops enable row level security;
alter table public.verification_checks enable row level security;
alter table public.stage_templates enable row level security;
alter table public.deals enable row level security;
alter table public.deal_versions enable row level security;
alter table public.deal_stages enable row level security;
alter table public.stage_dependencies enable row level security;
alter table public.stage_attachments enable row level security;
alter table public.stage_events enable row level security;
alter table public.acceptance_acts enable row level security;
alter table public.disputes enable row level security;
alter table public.messages enable row level security;
alter table public.escrow_transactions enable row level security;
alter table public.reviews enable row level security;
alter table public.notifications enable row level security;

-- ---------------------------------------------------------------------------
-- platform_settings: everyone signed in reads (fees are shown in UI), admin edits
-- ---------------------------------------------------------------------------
grant select on public.platform_settings to anon, authenticated;
grant update (customer_fee_percent, contractor_fee_percent, free_deals_limit, silent_acceptance_hours,
              payout_delay_hours, dispute_business_days, expert_fee, bank_partner_name)
  on public.platform_settings to authenticated;

create policy settings_read on public.platform_settings for select to anon, authenticated using (true);
create policy settings_admin_update on public.platform_settings for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));

-- ---------------------------------------------------------------------------
-- profiles
-- ---------------------------------------------------------------------------
grant select on public.profiles to authenticated;
grant update (full_name, phone, avatar_url, locale, acquisition_channel, residential_complex)
  on public.profiles to authenticated;

create policy profiles_select on public.profiles for select to authenticated using (
  id = (select auth.uid())
  or (select private.is_admin())
  or private.can_view_profile(id)
);
create policy profiles_update_own on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- workshops: verified ones are a public catalogue
-- ---------------------------------------------------------------------------
grant select on public.workshops to anon, authenticated;
grant insert (owner_id, name, bin, city, categories, description, portfolio) on public.workshops to authenticated;
grant update (name, bin, city, categories, description, portfolio) on public.workshops to authenticated;

create policy workshops_public_catalogue on public.workshops for select to anon, authenticated
  using (status = 'verified');
create policy workshops_select_own_or_related on public.workshops for select to authenticated using (
  owner_id = (select auth.uid())
  or (select private.is_admin())
  or private.has_deal_with_workshop(id)
);
create policy workshops_insert_contractor on public.workshops for insert to authenticated with check (
  owner_id = (select auth.uid()) and (select private.my_role()) = 'contractor'
);
create policy workshops_update_owner on public.workshops for update to authenticated
  using (owner_id = (select auth.uid()) and status <> 'excluded')
  with check (owner_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- verification_checks: published on the workshop page, admin writes
-- ---------------------------------------------------------------------------
grant select on public.verification_checks to anon, authenticated;
grant insert (workshop_id, check_type, result, source, details, checked_by) on public.verification_checks to authenticated;
grant delete on public.verification_checks to authenticated;

create policy verification_read on public.verification_checks for select to anon, authenticated using (
  exists (select 1 from public.workshops w where w.id = workshop_id
          and (w.status = 'verified' or w.owner_id = (select auth.uid())))
  or (select private.is_admin())
);
create policy verification_admin_insert on public.verification_checks for insert to authenticated
  with check ((select private.is_admin()) and checked_by = (select auth.uid()));
create policy verification_admin_delete on public.verification_checks for delete to authenticated
  using ((select private.is_admin()));

-- ---------------------------------------------------------------------------
-- stage_templates: read for all, admin manages
-- ---------------------------------------------------------------------------
grant select on public.stage_templates to anon, authenticated;
grant insert, update, delete on public.stage_templates to authenticated;

create policy templates_read on public.stage_templates for select to anon, authenticated using (true);
create policy templates_admin_write on public.stage_templates for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));

-- ---------------------------------------------------------------------------
-- deals
-- ---------------------------------------------------------------------------
grant select on public.deals to authenticated;
grant insert (customer_id, workshop_id, title, description, category, city, address) on public.deals to authenticated;
grant update (title, description, category, city, address) on public.deals to authenticated;
grant delete on public.deals to authenticated;

-- Checks the row's own columns (not a lookup by id): during INSERT ... RETURNING
-- a STABLE helper would not yet see the new row.
create policy deals_select on public.deals for select to authenticated using (
  customer_id = (select auth.uid())
  or private.owns_workshop(workshop_id)
  or private.is_deal_expert(id)
  or (select private.is_admin())
);

-- Customer creates a deal with a verified workshop; a contractor creates a
-- draft for their own workshop with no customer yet (customer joins via invite).
create policy deals_insert on public.deals for insert to authenticated with check (
  (
    customer_id = (select auth.uid())
    and (select private.my_role()) = 'customer'
    and private.workshop_is_verified(workshop_id)
  ) or (
    customer_id is null
    and (select private.my_role()) = 'contractor'
    and private.owns_workshop(workshop_id)
  )
);
create policy deals_update_terms on public.deals for update to authenticated
  using (private.is_deal_party(id) and status in ('draft', 'pending_signature'))
  with check (private.is_deal_party(id) and status in ('draft', 'pending_signature'));
create policy deals_delete_draft on public.deals for delete to authenticated
  using (created_by = (select auth.uid()) and status = 'draft'
         and customer_signed_at is null and contractor_signed_at is null);

grant select on public.deal_versions to authenticated;
create policy deal_versions_select on public.deal_versions for select to authenticated
  using (private.can_view_deal(deal_id));

-- ---------------------------------------------------------------------------
-- deal_stages: both parties edit regular stages until the deal is signed
-- ---------------------------------------------------------------------------
grant select on public.deal_stages to authenticated;
grant insert (deal_id, position, template_code, title, description, amount, due_date, acceptance_criteria,
              is_critical, revision_policy, revision_window_hours, max_free_revisions,
              auto_accept_after_hours, payout_on_submit)
  on public.deal_stages to authenticated;
grant update (position, title, description, amount, due_date, acceptance_criteria,
              is_critical, revision_policy, revision_window_hours, max_free_revisions,
              auto_accept_after_hours, payout_on_submit)
  on public.deal_stages to authenticated;
grant delete on public.deal_stages to authenticated;

create policy stages_select on public.deal_stages for select to authenticated
  using (private.can_view_deal(deal_id));
create policy stages_insert on public.deal_stages for insert to authenticated
  with check (kind = 'regular' and private.is_deal_party(deal_id) and private.deal_is_editable(deal_id));
create policy stages_update on public.deal_stages for update to authenticated
  using (kind = 'regular' and private.is_deal_party(deal_id) and private.deal_is_editable(deal_id))
  with check (kind = 'regular' and private.is_deal_party(deal_id) and private.deal_is_editable(deal_id));
create policy stages_delete on public.deal_stages for delete to authenticated
  using (kind = 'regular' and private.is_deal_party(deal_id) and private.deal_is_editable(deal_id));

grant select, insert, delete on public.stage_dependencies to authenticated;
create policy deps_select on public.stage_dependencies for select to authenticated using (
  exists (select 1 from public.deal_stages s where s.id = stage_id and private.can_view_deal(s.deal_id))
);
create policy deps_write on public.stage_dependencies for insert to authenticated with check (
  exists (select 1 from public.deal_stages s where s.id = stage_id
          and private.is_deal_party(s.deal_id) and private.deal_is_editable(s.deal_id))
);
create policy deps_delete on public.stage_dependencies for delete to authenticated using (
  exists (select 1 from public.deal_stages s where s.id = stage_id
          and private.is_deal_party(s.deal_id) and private.deal_is_editable(s.deal_id))
);

-- ---------------------------------------------------------------------------
-- attachments: contractor uploads proof while working; during a dispute
-- both parties and the assigned expert may add evidence. Immutable.
-- ---------------------------------------------------------------------------
grant select on public.stage_attachments to authenticated;
grant insert (stage_id, deal_id, storage_path, kind, caption) on public.stage_attachments to authenticated;

create policy attachments_select on public.stage_attachments for select to authenticated
  using (private.can_view_deal(deal_id));
create policy attachments_insert on public.stage_attachments for insert to authenticated with check (
  uploaded_by = (select auth.uid())
  and storage_path like deal_id::text || '/' || stage_id::text || '/%'
  and exists (
    select 1 from public.deal_stages s
    where s.id = stage_id and s.deal_id = stage_attachments.deal_id
      and (
        (s.status = 'in_progress' and private.is_deal_contractor(s.deal_id))
        or (s.status = 'disputed' and s.closed_at is null
            and (private.is_deal_party(s.deal_id) or private.is_deal_expert(s.deal_id)))
      )
  )
);
-- uploaded_by is filled from auth.uid()
create or replace function private.attachments_before_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.uploaded_by := (select auth.uid());
  return new;
end $$;
create trigger attachments_before_insert before insert on public.stage_attachments
  for each row execute function private.attachments_before_insert();

-- ---------------------------------------------------------------------------
-- read-only audit / money tables
-- ---------------------------------------------------------------------------
grant select on public.stage_events, public.acceptance_acts, public.escrow_transactions to authenticated;

create policy events_select on public.stage_events for select to authenticated
  using (private.can_view_deal(deal_id));
create policy acts_select on public.acceptance_acts for select to authenticated
  using (private.can_view_deal(deal_id));
create policy escrow_select on public.escrow_transactions for select to authenticated
  using (private.is_deal_party(deal_id) or (select private.is_admin()));

-- ---------------------------------------------------------------------------
-- disputes: parties, the assigned expert and admins read; writes via RPC
-- ---------------------------------------------------------------------------
grant select on public.disputes to authenticated;
create policy disputes_select on public.disputes for select to authenticated using (
  private.is_deal_party(deal_id) or expert_id = (select auth.uid()) or (select private.is_admin())
);

-- ---------------------------------------------------------------------------
-- messages: immutable deal chat (parties + assigned expert)
-- ---------------------------------------------------------------------------
grant select on public.messages to authenticated;
grant insert (deal_id, body, attachment_path) on public.messages to authenticated;

create or replace function private.messages_before_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.sender_id := (select auth.uid());
  return new;
end $$;
create trigger messages_before_insert before insert on public.messages
  for each row execute function private.messages_before_insert();

create policy messages_select on public.messages for select to authenticated
  using (private.can_view_deal(deal_id));
create policy messages_insert on public.messages for insert to authenticated with check (
  sender_id = (select auth.uid())
  and (private.is_deal_party(deal_id) or private.is_deal_expert(deal_id))
  and exists (select 1 from public.deals d where d.id = deal_id and d.status <> 'cancelled')
  and exists (select 1 from public.profiles p where p.id = (select auth.uid()) and not p.is_blocked)
  and (attachment_path is null or attachment_path like deal_id::text || '/chat/%')
);

-- ---------------------------------------------------------------------------
-- reviews: public for workshops in the catalogue, written via RPC
-- ---------------------------------------------------------------------------
grant select on public.reviews to anon, authenticated;
create policy reviews_select on public.reviews for select to anon, authenticated using (
  (target_workshop_id is not null
   and exists (select 1 from public.workshops w where w.id = target_workshop_id and w.status = 'verified'))
  or author_id = (select auth.uid())
  or target_id = (select auth.uid())
  or (select private.is_admin())
);

-- ---------------------------------------------------------------------------
-- notifications: own only; may mark as read
-- ---------------------------------------------------------------------------
grant select on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;
create policy notifications_select on public.notifications for select to authenticated
  using (user_id = (select auth.uid()));
create policy notifications_update on public.notifications for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- service_role (server-side jobs, future bank webhooks) bypasses RLS in Supabase.
grant all on all tables in schema public to service_role;
grant usage on schema private to service_role;
grant execute on all functions in schema private to service_role;
grant execute on all functions in schema public to service_role;

-- ===================== 20261128000004_storage_cron_seed.sql =====================
-- Senim: storage buckets, scheduled jobs, reference data.

-- ---------------------------------------------------------------------------
-- A verified workshop that changes its legal identity goes back to review.
-- ---------------------------------------------------------------------------
create or replace function private.workshops_reverify()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.status = 'verified' and new.bin is distinct from old.bin and not private.is_admin() then
    new.status := 'pending';
  end if;
  return new;
end $$;
create trigger workshops_reverify before update on public.workshops
  for each row execute function private.workshops_reverify();

-- ---------------------------------------------------------------------------
-- Storage
--   deal-files (private):  {deal_id}/{stage_id|chat}/{file}
--   public-media (public): {user_id}/{file}  — avatars, workshop portfolio
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public)
values ('deal-files', 'deal-files', false), ('public-media', 'public-media', true)
on conflict (id) do nothing;

create policy deal_files_read on storage.objects for select to authenticated using (
  bucket_id = 'deal-files'
  and private.can_view_deal(private.try_uuid((storage.foldername(name))[1]))
);
create policy deal_files_upload on storage.objects for insert to authenticated with check (
  bucket_id = 'deal-files'
  and (
    private.is_deal_party(private.try_uuid((storage.foldername(name))[1]))
    or private.is_deal_expert(private.try_uuid((storage.foldername(name))[1]))
  )
);
create policy public_media_read on storage.objects for select to anon, authenticated
  using (bucket_id = 'public-media');
create policy public_media_upload on storage.objects for insert to authenticated with check (
  bucket_id = 'public-media' and (storage.foldername(name))[1] = (select auth.uid())::text
);
create policy public_media_delete on storage.objects for delete to authenticated using (
  bucket_id = 'public-media' and (storage.foldername(name))[1] = (select auth.uid())::text
);

-- ---------------------------------------------------------------------------
-- Scheduled jobs (pg_cron is available on Supabase; skipped where absent)
-- ---------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('senim-stage-timeouts', '*/15 * * * *', 'select private.process_stage_timeouts()');
    perform cron.schedule('senim-payouts', '*/10 * * * *', 'select private.process_scheduled_payouts()');
  else
    raise notice 'pg_cron not available: schedule private.process_stage_timeouts() and private.process_scheduled_payouts() externally';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Stage templates for cabinet furniture / kitchens (approved v3)
--   measure ─┬─ design ───┬─ production ── delivery
--            └─ materials ┘
-- ---------------------------------------------------------------------------
insert into public.stage_templates
  (code, position, title, description, default_share_percent, is_critical, revision_policy,
   revision_window_hours, max_free_revisions, auto_accept_after_hours, payout_on_submit, depends_on, acceptance_criteria)
values
('measure', 1,
 '{"ru":"Замер","kk":"Өлшеу","en":"Measurement"}',
 '{"ru":"Выезд на объект и обмер помещения","kk":"Нысанға шығу және бөлмені өлшеу","en":"On-site visit and room measurement"}',
 2, false, 'free', 48, 1, 72, false, '{}',
 '{"ru":[{"item":"Обмерный план с размерами","method":"Фото/PDF плана"}],
   "kk":[{"item":"Өлшемдері бар өлшеу жоспары","method":"Жоспардың фотосы/PDF"}],
   "en":[{"item":"Measured floor plan with dimensions","method":"Plan photo/PDF"}]}'),
('design', 2,
 '{"ru":"Дизайн-проект / 3D","kk":"Дизайн-жоба / 3D","en":"Design / 3D project"}',
 '{"ru":"Эскиз, 3D-визуализация, спецификация материалов и фурнитуры","kk":"Эскиз, 3D-визуализация, материалдар мен фурнитура спецификациясы","en":"Sketch, 3D render, materials and hardware specification"}',
 8, true, 'free', 72, 3, null, false, '{measure}',
 '{"ru":[{"item":"3D-визуализация согласована","method":"Файлы визуализации"},{"item":"Спецификация материалов и фурнитуры","method":"PDF-спецификация"}],
   "kk":[{"item":"3D-визуализация келісілді","method":"Визуализация файлдары"},{"item":"Материалдар мен фурнитура спецификациясы","method":"PDF-спецификация"}],
   "en":[{"item":"3D render agreed","method":"Render files"},{"item":"Materials and hardware specification","method":"PDF specification"}]}'),
('materials', 3,
 '{"ru":"Закупка материалов","kk":"Материалдарды сатып алу","en":"Materials purchase"}',
 '{"ru":"Закупка по спецификации; выплата сразу после загрузки чеков","kk":"Спецификация бойынша сатып алу; чектерді жүктегеннен кейін бірден төлем","en":"Purchase per specification; paid out as soon as receipts are uploaded"}',
 40, false, 'free', 48, 0, 72, true, '{measure}',
 '{"ru":[{"item":"Чеки/накладные на материалы по спецификации","method":"Фото чеков"}],
   "kk":[{"item":"Спецификация бойынша материалдардың чектері/жүкқұжаттары","method":"Чектердің фотосы"}],
   "en":[{"item":"Receipts/invoices for specified materials","method":"Receipt photos"}]}'),
('production', 4,
 '{"ru":"Изготовление","kk":"Дайындау","en":"Production"}',
 '{"ru":"Изготовление в цехе. Доработка после изготовления — только как платная доп. работа","kk":"Цехта дайындау. Дайындалғаннан кейін түзету — тек ақылы қосымша жұмыс ретінде","en":"Workshop production. Changes after production are paid extra work only"}',
 35, true, 'paid_only', 48, 0, null, false, '{design,materials}',
 '{"ru":[{"item":"Изделие соответствует 3D-проекту и спецификации","method":"Фото/видео из цеха"},{"item":"Нет сколов и дефектов кромки","method":"Фото крупным планом"}],
   "kk":[{"item":"Бұйым 3D-жобаға және спецификацияға сәйкес","method":"Цехтан фото/видео"},{"item":"Жиектерде сызат пен ақау жоқ","method":"Жақын фото"}],
   "en":[{"item":"Item matches 3D project and specification","method":"Workshop photos/video"},{"item":"No chips or edge defects","method":"Close-up photos"}]}'),
('delivery', 5,
 '{"ru":"Доставка и монтаж","kk":"Жеткізу және орнату","en":"Delivery and installation"}',
 '{"ru":"Доставка, сборка и установка на объекте","kk":"Нысанға жеткізу, құрастыру және орнату","en":"Delivery, assembly and installation on site"}',
 15, true, 'free', 48, 1, null, false, '{production}',
 '{"ru":[{"item":"Мебель установлена по проекту, фасады выровнены","method":"Осмотр на объекте, фото"},{"item":"Фурнитура и механизмы работают","method":"Проверка на объекте"}],
   "kk":[{"item":"Жиһаз жоба бойынша орнатылды, қасбеттер тегістелді","method":"Нысанда тексеру, фото"},{"item":"Фурнитура мен механизмдер жұмыс істейді","method":"Нысанда тексеру"}],
   "en":[{"item":"Furniture installed per project, fronts aligned","method":"On-site inspection, photos"},{"item":"Hardware and mechanisms work","method":"On-site check"}]}');

-- ===================== 20261128000005_engagement.sql =====================
-- Senim: engagement features — workshop logo, review photos, chat media,
-- developer referral links, Telegram notifications, AI usage limits.

-- ---------------------------------------------------------------------------
-- Workshop logo
-- ---------------------------------------------------------------------------
alter table public.workshops add column logo_path text;
grant insert (logo_path) on public.workshops to authenticated;
grant update (logo_path) on public.workshops to authenticated;

-- ---------------------------------------------------------------------------
-- Review photos (public-media bucket, author's own folder)
-- ---------------------------------------------------------------------------
alter table public.reviews add column photos text[] not null default '{}';

drop function public.leave_review(uuid, smallint, smallint, smallint, smallint, text);
create function public.leave_review(
  p_deal uuid, p_score_overall smallint, p_score_quality smallint default null,
  p_score_timing smallint default null, p_nps smallint default null, p_comment text default null,
  p_photos text[] default '{}'
) returns public.reviews
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.assert_active_user();
  d public.deals;
  v_contractor uuid;
  r public.reviews;
  v_photos text[] := coalesce(p_photos, '{}');
begin
  select * into d from public.deals where id = p_deal;
  if not found or not private.is_deal_party(p_deal) then
    raise exception 'not_deal_party' using errcode = '42501';
  end if;
  if d.status <> 'completed' then
    raise exception 'deal_not_completed';
  end if;
  if cardinality(v_photos) > 6
     or exists (select 1 from unnest(v_photos) p where p not like v_uid::text || '/%') then
    raise exception 'invalid_input';
  end if;
  v_contractor := private.deal_contractor_id(p_deal);

  if v_uid = d.customer_id then
    insert into public.reviews (deal_id, author_id, target_id, target_workshop_id,
                                score_overall, score_quality, score_timing, nps, comment, photos)
    values (p_deal, v_uid, v_contractor, d.workshop_id,
            p_score_overall, p_score_quality, p_score_timing, p_nps, p_comment, v_photos)
    returning * into r;
    update public.workshops set rating = (
      select round(avg(score_overall), 2) from public.reviews where target_workshop_id = d.workshop_id
    ) where id = d.workshop_id;
  else
    insert into public.reviews (deal_id, author_id, target_id, score_overall, score_quality, score_timing, comment, photos)
    values (p_deal, v_uid, d.customer_id, p_score_overall, p_score_quality, p_score_timing, p_comment, v_photos)
    returning * into r;
    update public.profiles set customer_rating = (
      select round(avg(score_overall), 2) from public.reviews
      where target_id = d.customer_id and target_workshop_id is null
    ) where id = d.customer_id;
  end if;
  return r;
end $$;
revoke all on function public.leave_review(uuid, smallint, smallint, smallint, smallint, text, text[]) from public, anon;
grant execute on function public.leave_review(uuid, smallint, smallint, smallint, smallint, text, text[]) to authenticated;

-- ---------------------------------------------------------------------------
-- Chat media: photos and voice messages
-- ---------------------------------------------------------------------------
alter table public.messages add column attachment_kind text check (attachment_kind in ('photo', 'audio', 'file'));
grant insert (attachment_kind) on public.messages to authenticated;

-- ---------------------------------------------------------------------------
-- Developer / partner referral links: senim.kz/r/<code>
-- ---------------------------------------------------------------------------
create table public.partners (
  code text primary key check (code ~ '^[a-z0-9-]{3,40}$'),
  name text not null check (length(trim(name)) between 2 and 120),
  residential_complex text,
  created_at timestamptz not null default now()
);
alter table public.partners enable row level security;
grant select, insert, update, delete on public.partners to authenticated;
create policy partners_admin on public.partners for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));

alter table public.profiles add column partner_code text references public.partners (code) on delete set null;

-- Called once after sign-up when the visitor came through a partner link.
create function public.set_my_partner(p_code text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.assert_active_user();
  p public.partners;
begin
  select * into p from public.partners where code = lower(trim(p_code));
  if not found then
    return;
  end if;
  update public.profiles
  set partner_code = p.code,
      acquisition_channel = coalesce(acquisition_channel, 'developer'),
      residential_complex = coalesce(residential_complex, p.residential_complex)
  where id = v_uid and partner_code is null;
end $$;
revoke all on function public.set_my_partner(text) from public, anon;
grant execute on function public.set_my_partner(text) to authenticated;

create function public.admin_partner_stats()
returns table (code text, name text, residential_complex text, users bigint, customers_with_deal bigint, completed_deals bigint, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.assert_admin();
  return query
  select p.code, p.name, p.residential_complex,
         (select count(*) from public.profiles pr where pr.partner_code = p.code),
         (select count(distinct d.customer_id) from public.deals d join public.profiles pr on pr.id = d.customer_id
            where pr.partner_code = p.code and d.status in ('active', 'completed')),
         (select count(*) from public.deals d join public.profiles pr on pr.id = d.customer_id
            where pr.partner_code = p.code and d.status = 'completed'),
         p.created_at
  from public.partners p
  order by p.created_at desc;
end $$;
revoke all on function public.admin_partner_stats() from public, anon;
grant execute on function public.admin_partner_stats() to authenticated;

-- ---------------------------------------------------------------------------
-- Telegram notifications
--   telegram_links: who receives notifications in which chat (own row only)
--   private.app_config: site_url + telegram_secret, set by the admin in SQL
--   A trigger on notifications posts to <site_url>/api/telegram/notify via pg_net.
-- ---------------------------------------------------------------------------
create table private.app_config (
  key text primary key,
  value text not null
);

create table public.telegram_links (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  link_token uuid not null unique default gen_random_uuid(),
  chat_id bigint unique,
  linked_at timestamptz,
  enabled boolean not null default true
);
alter table public.telegram_links enable row level security;
grant select on public.telegram_links to authenticated;
create policy telegram_links_own on public.telegram_links for select to authenticated
  using (user_id = (select auth.uid()));

-- Returns the viewer's link token (creates it on first call).
create function public.my_telegram_link()
returns table (link_token uuid, linked boolean)
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.assert_active_user();
begin
  insert into public.telegram_links (user_id) values (v_uid) on conflict (user_id) do nothing;
  return query select t.link_token, t.chat_id is not null from public.telegram_links t where t.user_id = v_uid;
end $$;

create function public.disconnect_telegram()
returns void
language sql security definer set search_path = '' as $$
  update public.telegram_links
  set chat_id = null, linked_at = null, link_token = gen_random_uuid()
  where user_id = (select auth.uid())
$$;

-- Called by the bot webhook (no user session): the shared secret proves the caller.
create function public.telegram_link_chat(p_secret text, p_token uuid, p_chat_id bigint)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid;
  v_name text;
begin
  if p_secret is null or p_secret is distinct from (select value from private.app_config where key = 'telegram_secret') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  update public.telegram_links set chat_id = null, linked_at = null where chat_id = p_chat_id and link_token <> p_token;
  update public.telegram_links
  set chat_id = p_chat_id, linked_at = now(), enabled = true, link_token = gen_random_uuid()
  where link_token = p_token
  returning user_id into v_user;
  if v_user is null then
    return null;
  end if;
  select full_name into v_name from public.profiles where id = v_user;
  return coalesce(v_name, '');
end $$;

revoke all on function public.my_telegram_link(), public.disconnect_telegram() from public, anon;
grant execute on function public.my_telegram_link(), public.disconnect_telegram() to authenticated;
revoke all on function public.telegram_link_chat(text, uuid, bigint) from public;
grant execute on function public.telegram_link_chat(text, uuid, bigint) to anon, authenticated;

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_net') then
    create extension if not exists pg_net;
  end if;
end $$;

create or replace function private.notifications_to_telegram()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_chat bigint;
  v_locale text;
  v_site text := (select value from private.app_config where key = 'site_url');
  v_secret text := (select value from private.app_config where key = 'telegram_secret');
begin
  if v_site is null or v_secret is null
     or not exists (select 1 from pg_extension where extname = 'pg_net') then
    return new;
  end if;
  select t.chat_id into v_chat from public.telegram_links t where t.user_id = new.user_id and t.enabled;
  if v_chat is null then
    return new;
  end if;
  select locale::text into v_locale from public.profiles where id = new.user_id;
  execute 'select net.http_post(url := $1, body := $2, headers := $3)'
    using rtrim(v_site, '/') || '/api/telegram/notify',
          jsonb_build_object('chat_id', v_chat, 'locale', v_locale, 'type', new.type, 'payload', new.payload),
          jsonb_build_object('Content-Type', 'application/json', 'X-Senim-Secret', v_secret);
  return new;
exception when others then
  return new; -- never block the business transaction because of a notification
end $$;

create trigger notifications_to_telegram after insert on public.notifications
  for each row execute function private.notifications_to_telegram();

-- Admin stores site_url / telegram_secret from the app (no SQL editor needed).
create function public.admin_set_app_config(p_key text, p_value text)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.assert_admin();
  if p_key not in ('site_url', 'telegram_secret') then
    raise exception 'invalid_input';
  end if;
  insert into private.app_config (key, value) values (p_key, p_value)
  on conflict (key) do update set value = excluded.value;
end $$;
revoke all on function public.admin_set_app_config(text, text) from public, anon;
grant execute on function public.admin_set_app_config(text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- AI assistant usage limit (per user per day)
-- ---------------------------------------------------------------------------
create table public.ai_usage (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null,
  created_at timestamptz not null default now()
);
create index ai_usage_user_day on public.ai_usage (user_id, created_at);
alter table public.ai_usage enable row level security;

create function public.ai_consume(p_kind text, p_daily_limit integer)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.assert_active_user();
begin
  if (select count(*) from public.ai_usage where user_id = v_uid and created_at > now() - interval '1 day') >= p_daily_limit then
    return false;
  end if;
  insert into public.ai_usage (user_id, kind) values (v_uid, p_kind);
  return true;
end $$;
revoke all on function public.ai_consume(text, integer) from public, anon;
grant execute on function public.ai_consume(text, integer) to authenticated;

grant all on public.partners, public.telegram_links, public.ai_usage to service_role;

-- ===================== 20261128000006_staff_test_mode.sql =====================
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

-- ===================== 20261128000007_measure_first.sql =====================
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

-- ===================== 20261128000008_workshop_path.sql =====================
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

-- ===================== 20261128000009_contract_payment.sql =====================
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

-- ===================== 20261128000010_marketplace.sql =====================
-- Senim: marketplace — workshops list their products, customers order them as a safe deal.

create type public.product_category as enum (
  'kitchen', 'wardrobe', 'sofa', 'bedroom', 'table_chairs', 'kids',
  'hallway', 'bathroom', 'office', 'lighting_decor', 'accessories'
);

create table public.products (
  id uuid primary key default gen_random_uuid(),
  workshop_id uuid not null references public.workshops (id) on delete cascade,
  title text not null check (length(trim(title)) between 2 and 160),
  category public.product_category not null,
  description text check (description is null or length(description) <= 4000),
  price_from numeric(14,2) check (price_from is null or price_from >= 0),
  lead_time_days integer check (lead_time_days is null or lead_time_days between 1 and 365),
  photos text[] not null default '{}',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index products_category_idx on public.products (category, created_at desc) where is_active;
create index products_workshop_idx on public.products (workshop_id);
create trigger products_touch before update on public.products
  for each row execute function private.touch_updated_at();

alter table public.products enable row level security;
grant select on public.products to anon, authenticated;
grant insert (workshop_id, title, category, description, price_from, lead_time_days, photos, is_active) on public.products to authenticated;
grant update (title, category, description, price_from, lead_time_days, photos, is_active) on public.products to authenticated;
grant delete on public.products to authenticated;
grant all on public.products to service_role;

-- public catalogue: active products of verified workshops
create policy products_public on public.products for select to anon, authenticated using (
  is_active and private.workshop_is_verified(workshop_id)
);
create policy products_owner_read on public.products for select to authenticated using (
  private.owns_workshop(workshop_id) or (select private.is_admin())
);
create policy products_owner_write on public.products for insert to authenticated with check (
  private.owns_workshop(workshop_id)
  and cardinality(photos) <= 10
  and not exists (select 1 from unnest(photos) p where p not like (select auth.uid())::text || '/%')
);
create policy products_owner_update on public.products for update to authenticated
  using (private.owns_workshop(workshop_id) or (select private.is_admin()))
  with check (
    (private.owns_workshop(workshop_id) or (select private.is_admin()))
    and cardinality(photos) <= 10
  );
create policy products_owner_delete on public.products for delete to authenticated
  using (private.owns_workshop(workshop_id) or (select private.is_admin()));

-- which product an order came from
alter table public.deals add column product_id uuid references public.products (id) on delete set null;
grant insert (product_id) on public.deals to authenticated;

-- ===================== 20261128000011_segments_guarantee.sql =====================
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
