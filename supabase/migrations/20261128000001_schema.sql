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
