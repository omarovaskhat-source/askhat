// Row types for the tables the UI reads (mirror of supabase/migrations).
export type UserRole = "customer" | "contractor" | "expert" | "admin";
export type AppLocale = "ru" | "kk" | "en";
export type WorkshopStatus = "pending" | "verified" | "suspended" | "excluded";
export type FurnitureCategory = "cabinet_furniture" | "kitchen";
export type DealStatus = "draft" | "pending_signature" | "awaiting_funding" | "active" | "completed" | "cancelled";
export type StageStatus = "draft" | "in_progress" | "submitted" | "accepted" | "disputed";
export type RevisionPolicy = "free" | "paid_only";
export type DisputeResolution = "release_to_contractor" | "refund_to_customer" | "split" | "rework";

export interface Profile {
  id: string;
  role: UserRole;
  full_name: string | null;
  phone: string | null;
  locale: AppLocale;
  is_blocked: boolean;
  is_staff?: boolean;
  onboarded_at: string | null;
  customer_rating: number | null;
  created_at: string;
}

export interface Workshop {
  id: string;
  owner_id: string;
  name: string;
  bin: string;
  city: string;
  categories: FurnitureCategory[];
  description: Partial<Record<AppLocale, string>>;
  portfolio: string[];
  logo_path: string | null;
  status: WorkshopStatus;
  rating: number | null;
  completed_deals_count: number;
  disputes_count: number;
  segment: Segment;
  staff_count: number | null;
  years_experience: number | null;
  guarantee_balance: number;
  reviews_count: number;
  on_time_percent: number | null;
}

export type Segment = "comfort" | "business" | "premium";

export interface SegmentApplication {
  id: string;
  workshop_id: string;
  requested: Segment;
  staff_count: number;
  years_experience: number;
  materials: string;
  equipment: string | null;
  documents: string[];
  status: "pending" | "approved" | "rejected";
  admin_comment: string | null;
  created_at: string;
  decided_at: string | null;
}

export interface GuaranteeTx {
  id: string;
  workshop_id: string;
  deal_id: string | null;
  type: "deposit" | "compensation" | "completion" | "withdrawal";
  amount: number;
  comment: string | null;
  created_at: string;
}

export interface Deal {
  id: string;
  created_by: string;
  customer_id: string | null;
  workshop_id: string;
  invite_token: string;
  title: string;
  description: string | null;
  category: FurnitureCategory;
  city: string;
  address: string | null;
  currency: string;
  status: DealStatus;
  version: number;
  last_edited_by: string | null;
  total_amount: number;
  customer_fee_percent: number | null;
  contractor_fee_percent: number | null;
  fee_waived: boolean | null;
  customer_signed_at: string | null;
  customer_signed_version: number | null;
  contractor_signed_at: string | null;
  contractor_signed_version: number | null;
  funded_at: string | null;
  completed_at: string | null;
  cancel_reason: string | null;
  warranty_months?: number;
  prepay_percent?: number;
  deposited_amount?: number;
  special_terms?: string | null;
  created_at: string;
}

export interface Criterion {
  item: string;
  method?: string;
}

export interface Stage {
  id: string;
  deal_id: string;
  position: number;
  template_code: string | null;
  kind: "regular" | "extra";
  parent_stage_id: string | null;
  title: string;
  description: string | null;
  amount: number;
  due_date: string | null;
  acceptance_criteria: Criterion[];
  is_critical: boolean;
  revision_policy: RevisionPolicy;
  revision_window_hours: number;
  max_free_revisions: number;
  revision_count: number;
  auto_accept_after_hours: number | null;
  payout_on_submit: boolean;
  pre_contract?: boolean;
  in_advance?: boolean;
  duration_days?: number | null;
  payout_mode?: "on_accept" | "at_completion";
  status: StageStatus;
  is_funded: boolean;
  started_at: string | null;
  submitted_at: string | null;
  accepted_at: string | null;
  closed_at: string | null;
  auto_accepted: boolean;
  customer_approved_at: string | null;
  contractor_approved_at: string | null;
}

export interface Dispute {
  id: string;
  stage_id: string;
  deal_id: string;
  kind: "dispute" | "silent_acceptance";
  opened_by: string | null;
  reason: string;
  status: "open" | "expert_assigned" | "resolved";
  expert_id: string | null;
  assigned_at: string | null;
  due_at: string | null;
  conclusion: string | null;
  resolution: DisputeResolution | null;
  contractor_share_percent: number | null;
  resolved_at: string | null;
  created_at: string;
}

export interface Attachment {
  id: string;
  stage_id: string;
  uploaded_by: string;
  storage_path: string;
  kind: "photo" | "document" | "receipt";
  caption: string | null;
  created_at: string;
}

export interface StageEvent {
  id: number;
  stage_id: string;
  actor_id: string | null;
  event: string;
  from_status: StageStatus | null;
  to_status: StageStatus | null;
  comment: string | null;
  created_at: string;
}

export interface Message {
  id: string;
  deal_id: string;
  sender_id: string;
  body: string | null;
  attachment_path: string | null;
  attachment_kind: "photo" | "audio" | "file" | null;
  created_at: string;
}

export interface EscrowTx {
  id: string;
  stage_id: string | null;
  type: "deposit" | "release" | "refund" | "fee";
  party: "customer" | "contractor" | "platform";
  amount: number;
  status: "scheduled" | "completed" | "cancelled" | "held";
  scheduled_at: string | null;
  completed_at: string | null;
  created_at: string;
}

export interface Act {
  id: string;
  act_number: string;
  stage_id: string;
  basis: "customer" | "auto" | "receipts" | "expert";
  amount: number;
  contractor_fee: number;
  contractor_payout: number;
  signed_at: string;
}

export interface PlatformSettings {
  customer_fee_percent: number;
  contractor_fee_percent: number;
  free_deals_limit: number;
  silent_acceptance_hours: number;
  payout_delay_hours: number;
  dispute_business_days: number;
  expert_fee: number;
  bank_partner_name: string;
  guarantee_comfort: number;
  guarantee_business: number;
  guarantee_premium: number;
  business_min_deals: number;
  business_min_rating: number;
  premium_min_deals: number;
  premium_min_rating: number;
  guarantee_enforced: boolean;
}

export interface Notification {
  id: string;
  type: string;
  payload: Record<string, unknown>;
  read_at: string | null;
  created_at: string;
}
