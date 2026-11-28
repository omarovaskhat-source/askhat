import type { SupabaseClient } from "@supabase/supabase-js";
import type { Product } from "./catalog";

/** Loads products with their workshops and public photo URLs. */
export async function withWorkshops(supabase: SupabaseClient, products: Product[]) {
  const ids = [...new Set(products.map((p) => p.workshop_id))];
  const { data } = ids.length ? await supabase.from("workshops").select("id, name, rating, reviews_count").in("id", ids) : { data: [] };
  const ws = new Map((data ?? []).map((w) => [w.id as string, { name: w.name as string, rating: w.rating as number | null, reviews: (w.reviews_count as number) ?? 0 }]));
  return products.map((p) => ({
    product: p,
    workshop: ws.get(p.workshop_id) ?? null,
    photoUrl: p.photos[0] ? supabase.storage.from("public-media").getPublicUrl(p.photos[0]).data.publicUrl : null,
  }));
}
