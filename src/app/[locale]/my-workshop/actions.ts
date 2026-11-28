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
