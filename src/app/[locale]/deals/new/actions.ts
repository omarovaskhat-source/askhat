"use server";

import { getLocale } from "next-intl/server";
import { redirect } from "@/i18n/navigation";
import { createClient } from "@/lib/supabase/server";
import { errorKey, type ActionState } from "@/lib/actions";

export async function createDeal(_: ActionState, formData: FormData): Promise<ActionState> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "not_authenticated" };
  const asCustomer = formData.get("as") === "customer";

  const { data: deal, error } = await supabase
    .from("deals")
    .insert({
      customer_id: asCustomer ? user.id : null,
      workshop_id: String(formData.get("workshop_id")),
      title: String(formData.get("title") ?? ""),
      description: String(formData.get("description") ?? "") || null,
      category: String(formData.get("category") ?? "cabinet_furniture"),
      address: String(formData.get("address") ?? "") || null,
    })
    .select("id")
    .single();
  if (error || !deal) return { error: errorKey(error) };

  // no price at request time: the workshop prices the stages after measuring and the design
  if (formData.get("use_templates") === "on") {
    const { error: tplError } = await supabase.rpc("apply_stage_templates", { p_deal: deal.id, p_total: 0 });
    if (tplError) return { error: errorKey(tplError) };
  }
  redirect({ href: `/deals/${deal.id}`, locale: await getLocale() });
}

export async function createDealWithAI(_: ActionState, formData: FormData): Promise<ActionState> {
  const { aiEnabled, draftDeal } = await import("@/lib/ai");
  if (!aiEnabled()) return { error: "ai_disabled" };
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "not_authenticated" };
  const description = String(formData.get("ai_description") ?? "").trim();
  if (description.length < 15) return { error: "ai_too_short" };

  const { data: allowed } = await supabase.rpc("ai_consume", { p_kind: "deal_draft", p_daily_limit: 20 });
  if (!allowed) return { error: "ai_limit" };

  const locale = await getLocale();
  let draft;
  try {
    draft = await draftDeal(description.slice(0, 4000), locale as "ru" | "kk" | "en");
  } catch (e) {
    console.error("ai draft failed", e);
    return { error: "ai_failed" };
  }
  if (!draft) return { error: "ai_failed" };

  const questions = draft.questions.length ? `\n\n${draft.questions.map((q) => `• ${q}`).join("\n")}` : "";
  const { data: deal, error } = await supabase
    .from("deals")
    .insert({
      customer_id: user.id,
      workshop_id: String(formData.get("workshop_id")),
      title: draft.title.slice(0, 200),
      description: `${draft.summary}${questions}`,
      category: draft.category,
    })
    .select("id")
    .single();
  if (error || !deal) return { error: errorKey(error) };

  const { data: stages, error: tplError } = await supabase.rpc("apply_stage_templates", { p_deal: deal.id, p_total: 0 });
  if (tplError) return { error: errorKey(tplError) };

  // the assistant drafts acceptance criteria; prices come from the workshop after the design
  for (const st of (stages ?? []) as { id: string; template_code: string }[]) {
    const d = draft.stages.find((x) => x.template_code === st.template_code);
    if (d) await supabase.from("deal_stages").update({ acceptance_criteria: d.criteria.slice(0, 6) }).eq("id", st.id);
  }
  redirect({ href: `/deals/${deal.id}`, locale });
}
