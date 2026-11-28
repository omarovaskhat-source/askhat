import type { PostgrestError } from "@supabase/supabase-js";

export type ActionState = { error?: string; ok?: boolean } | undefined;

// Known error codes raised by the database functions (see supabase/migrations).
const KNOWN = [
  "not_authenticated", "user_blocked", "data_consent_required", "role_not_selectable", "role_already_chosen",
  "not_deal_party", "deal_not_editable", "invalid_total", "deal_already_has_stages", "only_customer_can_claim",
  "invite_not_found", "deal_not_signable", "deal_version_changed", "customer_missing", "deal_has_no_stages",
  "workshop_not_verified", "deal_not_cancellable", "only_customer_can_fund", "deal_not_awaiting_funding",
  "invalid_split", "stage_not_found", "deal_not_active", "only_contractor", "invalid_transition",
  "stage_not_funded", "dependencies_not_accepted", "attachments_required", "only_customer",
  "revision_comment_required", "revision_paid_only", "revision_window_closed", "revision_limit_reached",
  "dispute_reason_required", "dispute_not_found", "only_assigned_expert", "dispute_already_resolved",
  "conclusion_required", "split_share_required", "parent_stage_not_in_deal", "not_pending_extra_stage",
  "extra_stage_not_approved", "deal_not_completed", "admin_only", "workshop_not_found",
  "cannot_change_own_role", "cannot_block_self", "not_an_expert", "dispute_not_open",
  "dependency_cycle", "dependency_must_be_in_same_deal", "measurement_not_accepted", "staff_only", "amounts_missing", "nothing_to_pay",
  "segment_not_allowed", "segment_requirements_not_met", "guarantee_insufficient", "application_not_pending", "comment_required",
] as const;

/** Map a Postgres/PostgREST error to a translation key under "errors.*". */
export function errorKey(error: PostgrestError | { message: string } | null | undefined): string | undefined {
  if (!error) return undefined;
  const msg = error.message ?? "";
  const known = KNOWN.find((k) => msg.includes(k));
  if (known) return known;
  if (msg.includes("duplicate key")) return "duplicate";
  if (msg.includes("row-level security") || msg.includes("permission denied")) return "forbidden";
  if (msg.includes("violates check constraint")) return "invalid_input";
  return "unknown";
}
