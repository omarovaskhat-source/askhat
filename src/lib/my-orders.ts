import type { SupabaseClient } from "@supabase/supabase-js";
import type { Deal, Stage } from "./types";

/** Customer's orders with stages, dependencies and a thumbnail (product photo) per order. */
export async function loadOrders(supabase: SupabaseClient) {
  const { data } = await supabase.from("deals").select("*, workshops(name, portfolio)").order("updated_at", { ascending: false });
  const deals = (data ?? []) as (Deal & { product_id?: string | null; workshops: { name: string; portfolio: string[] } | null })[];
  const ids = deals.map((d) => d.id);
  const { data: st } = ids.length ? await supabase.from("deal_stages").select("*").in("deal_id", ids) : { data: [] };
  const stages = (st ?? []) as Stage[];
  const sids = stages.map((s) => s.id);
  const { data: dp } = sids.length ? await supabase.from("stage_dependencies").select("*").in("stage_id", sids) : { data: [] };
  const pids = deals.map((d) => d.product_id).filter(Boolean) as string[];
  const { data: pr } = pids.length ? await supabase.from("products").select("id, photos").in("id", pids) : { data: [] };
  const productPhoto = new Map((pr ?? []).map((p) => [p.id as string, (p.photos as string[])[0]]));
  const photos = new Map<string, string>();
  for (const d of deals) {
    const path = (d.product_id && productPhoto.get(d.product_id)) || d.workshops?.portfolio?.[0];
    if (path) photos.set(d.id, supabase.storage.from("public-media").getPublicUrl(path).data.publicUrl);
  }
  return { deals, stages, deps: (dp ?? []) as { stage_id: string; depends_on_stage_id: string }[], photos };
}
