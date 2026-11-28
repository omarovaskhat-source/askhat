"use server";

import { revalidatePath } from "next/cache";
import { getLocale } from "next-intl/server";
import { createClient } from "@/lib/supabase/server";
import { errorKey, type ActionState } from "@/lib/actions";

const s = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

async function done(path: string, error: { message: string } | null): Promise<ActionState> {
  if (error) return { error: errorKey(error) };
  revalidatePath(`/${await getLocale()}${path}`);
  return { ok: true };
}

export async function saveSettings(_: ActionState, f: FormData) {
  const supabase = await createClient();
  const { error } = await supabase
    .from("platform_settings")
    .update({
      customer_fee_percent: Number(s(f, "customer_fee_percent")),
      contractor_fee_percent: Number(s(f, "contractor_fee_percent")),
      free_deals_limit: Number(s(f, "free_deals_limit")),
      silent_acceptance_hours: Number(s(f, "silent_acceptance_hours")),
      payout_delay_hours: Number(s(f, "payout_delay_hours")),
      dispute_business_days: Number(s(f, "dispute_business_days")),
      expert_fee: Number(s(f, "expert_fee")),
      bank_partner_name: s(f, "bank_partner_name"),
    })
    .eq("id", true);
  return done("/admin", error);
}

export async function setWorkshopStatus(_: ActionState, f: FormData) {
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_set_workshop_status", {
    p_workshop: s(f, "workshop_id"),
    p_status: s(f, "status"),
    p_comment: s(f, "comment") || null,
  });
  return done("/admin/workshops", error);
}

export async function addCheck(_: ActionState, f: FormData) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const { error } = await supabase.from("verification_checks").insert({
    workshop_id: s(f, "workshop_id"),
    check_type: s(f, "check_type"),
    result: s(f, "result"),
    source: s(f, "source") || null,
    details: s(f, "details") || null,
    checked_by: user?.id,
  });
  return done("/admin/workshops", error);
}

export async function assignExpert(_: ActionState, f: FormData) {
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_assign_expert", { p_dispute: s(f, "dispute_id"), p_expert: s(f, "expert_id") });
  return done("/admin/disputes", error);
}

export async function setRole(_: ActionState, f: FormData) {
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_set_user_role", { p_user: s(f, "user_id"), p_role: s(f, "role") });
  return done("/admin/users", error);
}

export async function setBlocked(_: ActionState, f: FormData) {
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_set_user_blocked", { p_user: s(f, "user_id"), p_blocked: s(f, "blocked") === "true" });
  return done("/admin/users", error);
}

export async function connectTelegram(_: ActionState, _f: FormData): Promise<ActionState> {
  const { telegramEnabled, setTelegramWebhook } = await import("@/lib/telegram");
  const { siteUrl } = await import("@/lib/site");
  if (!telegramEnabled()) return { error: "telegram_not_configured" };
  const supabase = await createClient();
  const site = await siteUrl();
  for (const [k, v] of [["site_url", site], ["telegram_secret", process.env.TELEGRAM_SECRET!]] as const) {
    const { error } = await supabase.rpc("admin_set_app_config", { p_key: k, p_value: v });
    if (error) return { error: errorKey(error) };
  }
  const res = await setTelegramWebhook(`${site}/api/telegram/webhook`);
  if (!res.ok) {
    console.error("setWebhook failed", res.description);
    return { error: "telegram_failed" };
  }
  return { ok: true };
}
