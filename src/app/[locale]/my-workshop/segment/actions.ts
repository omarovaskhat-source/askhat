"use server";

import { revalidatePath } from "next/cache";
import { getLocale } from "next-intl/server";
import { createClient } from "@/lib/supabase/server";
import { errorKey, type ActionState } from "@/lib/actions";

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

async function done(error: { message: string } | null): Promise<ActionState> {
  if (error) return { error: errorKey(error) };
  revalidatePath(`/${await getLocale()}/my-workshop/segment`);
  return { ok: true };
}

export async function applyForSegment(_: ActionState, f: FormData): Promise<ActionState> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "not_authenticated" };
  const { data: w } = await supabase.from("workshops").select("id").eq("owner_id", user.id).maybeSingle();
  if (!w) return { error: "workshop_not_found" };
  let documents: string[] = [];
  try { documents = (JSON.parse(str(f, "documents") || "[]") as string[]).slice(0, 10); } catch {}
  return done((await supabase.from("segment_applications").insert({
    workshop_id: w.id,
    requested: str(f, "requested"),
    staff_count: Number(str(f, "staff_count")),
    years_experience: Number(str(f, "years_experience")),
    materials: str(f, "materials"),
    equipment: str(f, "equipment") || null,
    documents,
  })).error);
}

export async function depositGuarantee(_: ActionState, f: FormData): Promise<ActionState> {
  const supabase = await createClient();
  const amount = Number(str(f, "amount").replace(/\s/g, ""));
  return done((await supabase.rpc("deposit_guarantee", { p_amount: amount })).error);
}
