"use server";

import { revalidatePath } from "next/cache";
import { getLocale } from "next-intl/server";
import { createClient } from "@/lib/supabase/server";
import { errorKey, type ActionState } from "@/lib/actions";
import type { Criterion } from "@/lib/types";

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const num = (f: FormData, k: string) => Number(str(f, k).replace(/\s/g, ""));

async function refresh(dealId: string) {
  revalidatePath(`/${await getLocale()}/deals/${dealId}`);
}

async function rpc(fn: string, args: Record<string, unknown>, dealId: string): Promise<ActionState> {
  const supabase = await createClient();
  const { error } = await supabase.rpc(fn, args);
  if (error) return { error: errorKey(error) };
  await refresh(dealId);
  return { ok: true };
}

/** "item | method" per line -> [{item, method}] */
function parseCriteria(text: string): Criterion[] {
  return text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const [item, ...rest] = l.split("|");
      const method = rest.join("|").trim();
      return method ? { item: item.trim(), method } : { item: item.trim() };
    });
}

// ---------------------------------------------------------------- deal
export async function signDeal(_: ActionState, f: FormData) {
  return rpc("sign_deal", { p_deal: str(f, "deal_id"), p_version: num(f, "version") }, str(f, "deal_id"));
}
export async function fundStage(_: ActionState, f: FormData) {
  return rpc("fund_stage", { p_stage: str(f, "stage_id") }, str(f, "deal_id"));
}
export async function fundBalance(_: ActionState, f: FormData) {
  return rpc("fund_balance", { p_deal: str(f, "deal_id") }, str(f, "deal_id"));
}
export async function fundDeal(_: ActionState, f: FormData) {
  return rpc("fund_deal", { p_deal: str(f, "deal_id") }, str(f, "deal_id"));
}
export async function cancelDeal(_: ActionState, f: FormData) {
  return rpc("cancel_deal", { p_deal: str(f, "deal_id"), p_reason: str(f, "reason") || null }, str(f, "deal_id"));
}

export async function updateDealTerms(_: ActionState, f: FormData): Promise<ActionState> {
  const supabase = await createClient();
  const dealId = str(f, "deal_id");
  const { error } = await supabase
    .from("deals")
    .update({
      title: str(f, "title"),
      description: str(f, "description") || null,
      address: str(f, "address") || null,
      warranty_months: Math.min(Math.max(num(f, "warranty_months") || 0, 0), 120),
      prepay_percent: Math.min(Math.max(num(f, "prepay_percent") || 100, 10), 100),
      special_terms: str(f, "special_terms").slice(0, 4000) || null,
    })
    .eq("id", dealId);
  if (error) return { error: errorKey(error) };
  await refresh(dealId);
  return { ok: true };
}

// ---------------------------------------------------------------- stage editing (draft)
function stageFields(f: FormData) {
  const isCritical = f.get("is_critical") === "on";
  const autoAccept = num(f, "auto_accept_after_hours");
  return {
    title: str(f, "title"),
    description: str(f, "description") || null,
    amount: num(f, "amount"),
    due_date: str(f, "due_date") || null,
    acceptance_criteria: parseCriteria(str(f, "criteria")),
    is_critical: isCritical,
    revision_policy: str(f, "revision_policy") === "paid_only" ? "paid_only" : "free",
    revision_window_hours: num(f, "revision_window_hours") || 48,
    max_free_revisions: num(f, "max_free_revisions") || 0,
    auto_accept_after_hours: isCritical || !autoAccept ? null : autoAccept,
    payout_on_submit: !isCritical && f.get("payout_on_submit") === "on",
    duration_days: Math.min(Math.max(num(f, "duration_days") || 7, 1), 365),
  };
}

export async function saveStage(_: ActionState, f: FormData): Promise<ActionState> {
  const supabase = await createClient();
  const dealId = str(f, "deal_id");
  const stageId = str(f, "stage_id");
  const fields = stageFields(f);
  const { error } = stageId
    ? await supabase.from("deal_stages").update(fields).eq("id", stageId)
    : await supabase.from("deal_stages").insert({ ...fields, deal_id: dealId, position: num(f, "position") });
  if (error) return { error: errorKey(error) };

  if (stageId) {
    // sync dependencies
    const wanted = new Set(f.getAll("depends_on").map(String));
    const { data: current } = await supabase.from("stage_dependencies").select("depends_on_stage_id").eq("stage_id", stageId);
    const have = new Set((current ?? []).map((d) => d.depends_on_stage_id as string));
    const toDelete = [...have].filter((x) => !wanted.has(x));
    const toAdd = [...wanted].filter((x) => !have.has(x));
    if (toDelete.length) {
      await supabase.from("stage_dependencies").delete().eq("stage_id", stageId).in("depends_on_stage_id", toDelete);
    }
    if (toAdd.length) {
      const { error: depErr } = await supabase
        .from("stage_dependencies")
        .insert(toAdd.map((d) => ({ stage_id: stageId, depends_on_stage_id: d })));
      if (depErr) return { error: errorKey(depErr) };
    }
  }
  await refresh(dealId);
  return { ok: true };
}

export async function deleteStage(_: ActionState, f: FormData): Promise<ActionState> {
  const supabase = await createClient();
  const { error } = await supabase.from("deal_stages").delete().eq("id", str(f, "stage_id"));
  if (error) return { error: errorKey(error) };
  await refresh(str(f, "deal_id"));
  return { ok: true };
}

// ---------------------------------------------------------------- stage transitions
export async function startStage(_: ActionState, f: FormData) {
  return rpc("start_stage", { p_stage: str(f, "stage_id") }, str(f, "deal_id"));
}
export async function submitStage(_: ActionState, f: FormData) {
  return rpc("submit_stage", { p_stage: str(f, "stage_id"), p_comment: str(f, "comment") || null }, str(f, "deal_id"));
}
export async function acceptStage(_: ActionState, f: FormData) {
  return rpc("accept_stage", { p_stage: str(f, "stage_id"), p_comment: str(f, "comment") || null }, str(f, "deal_id"));
}
export async function requestRevision(_: ActionState, f: FormData) {
  return rpc("request_revision", { p_stage: str(f, "stage_id"), p_comment: str(f, "comment") }, str(f, "deal_id"));
}
export async function openDispute(_: ActionState, f: FormData) {
  return rpc("open_dispute", { p_stage: str(f, "stage_id"), p_reason: str(f, "reason") }, str(f, "deal_id"));
}
export async function resolveDispute(_: ActionState, f: FormData) {
  const resolution = str(f, "resolution");
  return rpc(
    "resolve_dispute",
    {
      p_dispute: str(f, "dispute_id"),
      p_resolution: resolution,
      p_conclusion: str(f, "conclusion"),
      p_contractor_share_percent: resolution === "split" ? num(f, "share") : null,
      p_checklist_result: null,
    },
    str(f, "deal_id"),
  );
}

/** Called by the upload button after the file is in storage. */
export async function addAttachment(dealId: string, stageId: string, path: string, kind: string): Promise<ActionState> {
  const supabase = await createClient();
  const { error } = await supabase
    .from("stage_attachments")
    .insert({ deal_id: dealId, stage_id: stageId, storage_path: path, kind });
  if (error) return { error: errorKey(error) };
  await refresh(dealId);
  return { ok: true };
}

// ---------------------------------------------------------------- extra paid work
export async function proposeExtra(_: ActionState, f: FormData) {
  return rpc(
    "propose_extra_stage",
    {
      p_deal: str(f, "deal_id"),
      p_parent_stage: str(f, "parent_stage_id") || null,
      p_title: str(f, "title"),
      p_description: str(f, "description") || null,
      p_amount: num(f, "amount"),
      p_due_date: str(f, "due_date") || null,
      p_acceptance_criteria: parseCriteria(str(f, "criteria")),
    },
    str(f, "deal_id"),
  );
}
export async function approveExtra(_: ActionState, f: FormData) {
  return rpc("approve_extra_stage", { p_stage: str(f, "stage_id") }, str(f, "deal_id"));
}
export async function rejectExtra(_: ActionState, f: FormData) {
  return rpc("reject_extra_stage", { p_stage: str(f, "stage_id") }, str(f, "deal_id"));
}
export async function fundExtra(_: ActionState, f: FormData) {
  return rpc("fund_extra_stage", { p_stage: str(f, "stage_id") }, str(f, "deal_id"));
}

// ---------------------------------------------------------------- chat & reviews
export async function sendMessage(_: ActionState, f: FormData): Promise<ActionState> {
  const supabase = await createClient();
  const dealId = str(f, "deal_id");
  const body = str(f, "body");
  if (!body) return undefined;
  const { error } = await supabase.from("messages").insert({ deal_id: dealId, body });
  if (error) return { error: errorKey(error) };
  await refresh(dealId);
  return { ok: true };
}

export async function leaveReview(_: ActionState, f: FormData) {
  const nps = str(f, "nps");
  return rpc(
    "leave_review",
    {
      p_deal: str(f, "deal_id"),
      p_score_overall: num(f, "score_overall"),
      p_score_quality: num(f, "score_quality") || null,
      p_score_timing: num(f, "score_timing") || null,
      p_nps: nps === "" ? null : Number(nps),
      p_comment: str(f, "comment") || null,
      p_photos: (() => {
        try { return (JSON.parse(str(f, "photos") || "[]") as string[]).slice(0, 6); } catch { return []; }
      })(),
    },
    str(f, "deal_id"),
  );
}

export async function sendChatText(dealId: string, body: string): Promise<ActionState> {
  const supabase = await createClient();
  const { error } = await supabase.from("messages").insert({ deal_id: dealId, body: body.slice(0, 4000) });
  if (error) return { error: errorKey(error) };
  await refresh(dealId);
  return { ok: true };
}

export async function sendChatMedia(dealId: string, path: string, kind: "photo" | "audio"): Promise<ActionState> {
  const supabase = await createClient();
  const { error } = await supabase.from("messages").insert({ deal_id: dealId, attachment_path: path, attachment_kind: kind });
  if (error) return { error: errorKey(error) };
  await refresh(dealId);
  return { ok: true };
}
