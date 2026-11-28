"use server";

import { revalidatePath } from "next/cache";
import { getLocale } from "next-intl/server";
import { createClient } from "@/lib/supabase/server";
import { errorKey, type ActionState } from "@/lib/actions";

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const photosOf = (f: FormData) => {
  try { return (JSON.parse(str(f, "photos") || "[]") as string[]).slice(0, 10); } catch { return []; }
};

async function done(error: { message: string } | null): Promise<ActionState> {
  if (error) return { error: errorKey(error) };
  revalidatePath(`/${await getLocale()}/my-workshop/products`);
  return { ok: true };
}

export async function saveProduct(_: ActionState, f: FormData): Promise<ActionState> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "not_authenticated" };
  const { data: w } = await supabase.from("workshops").select("id").eq("owner_id", user.id).maybeSingle();
  if (!w) return { error: "workshop_not_found" };
  const fields = {
    title: str(f, "title"),
    category: str(f, "category"),
    description: str(f, "description") || null,
    price_from: Number(str(f, "price_from").replace(/\s/g, "")) || null,
    lead_time_days: Number(str(f, "lead_time_days")) || null,
    is_active: f.get("is_active") === "on",
    segment: ["business", "premium"].includes(str(f, "segment")) ? str(f, "segment") : "comfort",
  };
  const id = str(f, "id");
  if (id) {
    const { data: cur } = await supabase.from("products").select("photos").eq("id", id).single();
    const photos = [...((cur?.photos as string[]) ?? []), ...photosOf(f)].slice(0, 10);
    return done((await supabase.from("products").update({ ...fields, photos }).eq("id", id)).error);
  }
  return done((await supabase.from("products").insert({ ...fields, workshop_id: w.id, photos: photosOf(f) })).error);
}

export async function deleteProduct(_: ActionState, f: FormData): Promise<ActionState> {
  const supabase = await createClient();
  return done((await supabase.from("products").delete().eq("id", str(f, "id"))).error);
}
