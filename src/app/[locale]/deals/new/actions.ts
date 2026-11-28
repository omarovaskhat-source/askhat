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
  const total = Number(String(formData.get("total") ?? "").replace(/\s/g, ""));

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

  if (formData.get("use_templates") === "on" && total > 0) {
    const { error: tplError } = await supabase.rpc("apply_stage_templates", { p_deal: deal.id, p_total: total });
    if (tplError) return { error: errorKey(tplError) };
  }
  redirect({ href: `/deals/${deal.id}`, locale: await getLocale() });
}
