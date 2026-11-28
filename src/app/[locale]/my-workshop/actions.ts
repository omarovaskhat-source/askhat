"use server";

import { revalidatePath } from "next/cache";
import { getLocale } from "next-intl/server";
import { createClient } from "@/lib/supabase/server";
import { errorKey, type ActionState } from "@/lib/actions";

export async function saveWorkshop(_: ActionState, formData: FormData): Promise<ActionState> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "not_authenticated" };
  const row = {
    name: String(formData.get("name") ?? ""),
    bin: String(formData.get("bin") ?? "").replace(/\D/g, ""),
    city: String(formData.get("city") ?? "Астана"),
    categories: formData.getAll("categories").map(String),
    description: {
      ru: String(formData.get("description_ru") ?? ""),
      kk: String(formData.get("description_kk") ?? ""),
      en: String(formData.get("description_en") ?? ""),
    },
  };
  const id = formData.get("id");
  const { error } = id
    ? await supabase.from("workshops").update(row).eq("id", String(id))
    : await supabase.from("workshops").insert({ ...row, owner_id: user.id });
  if (error) return { error: errorKey(error) };
  revalidatePath(`/${await getLocale()}/my-workshop`);
  return { ok: true };
}

export async function setLogo(path: string) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || !path.startsWith(`${user.id}/`)) return;
  await supabase.from("workshops").update({ logo_path: path }).eq("owner_id", user.id);
  revalidatePath(`/${await getLocale()}/my-workshop`);
}

export async function removePortfolioImage(path: string) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;
  const { data: w } = await supabase.from("workshops").select("id, portfolio").eq("owner_id", user.id).single();
  if (!w) return;
  await supabase.from("workshops").update({ portfolio: (w.portfolio as string[]).filter((p) => p !== path) }).eq("id", w.id);
  await supabase.storage.from("public-media").remove([path]);
  revalidatePath(`/${await getLocale()}/my-workshop`);
}

export async function addPortfolioImage(path: string) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || !path.startsWith(`${user.id}/`)) return;
  const { data: w } = await supabase.from("workshops").select("id, portfolio").eq("owner_id", user.id).single();
  if (!w) return;
  await supabase.from("workshops").update({ portfolio: [...w.portfolio, path] }).eq("id", w.id);
  revalidatePath(`/${await getLocale()}/my-workshop`);
}

export async function translateWorkshopDescription(_: ActionState, formData: FormData): Promise<ActionState> {
  const { aiEnabled, translateDescription } = await import("@/lib/ai");
  if (!aiEnabled()) return { error: "ai_disabled" };
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "not_authenticated" };
  const { data: w } = await supabase.from("workshops").select("id, description").eq("owner_id", user.id).single();
  if (!w) return { error: "workshop_not_found" };
  const desc = (w.description ?? {}) as Record<string, string>;
  const from = (["ru", "kk", "en"] as const).find((l) => (desc[l] ?? "").trim().length > 10);
  if (!from) return { error: "ai_too_short" };
  const { data: allowed } = await supabase.rpc("ai_consume", { p_kind: "translate", p_daily_limit: 20 });
  if (!allowed) return { error: "ai_limit" };
  try {
    const out = await translateDescription(desc[from], from);
    if (!out) return { error: "ai_failed" };
    const { error } = await supabase.from("workshops").update({ description: { ru: out.ru, kk: out.kk, en: out.en } }).eq("id", w.id);
    if (error) return { error: errorKey(error) };
  } catch (e) {
    console.error("ai translate failed", e);
    return { error: "ai_failed" };
  }
  revalidatePath(`/${await getLocale()}/my-workshop`);
  return { ok: true };
}
