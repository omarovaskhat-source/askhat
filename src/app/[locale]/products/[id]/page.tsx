import { notFound } from "next/navigation";
import { getLocale, getTranslations, setRequestLocale } from "next-intl/server";
import { BadgeCheck, CircleCheck, MapPin, Ruler, Star, Timer } from "lucide-react";
import { Link, redirect } from "@/i18n/navigation";
import { createClient } from "@/lib/supabase/server";
import { getViewer } from "@/lib/auth";
import { money, localized } from "@/lib/format";
import { errorKey, type ActionState } from "@/lib/actions";
import { type Product } from "@/lib/catalog";
import { ProductArt } from "@/components/product-art";
import { Gallery } from "@/components/gallery";
import { ActionForm, SubmitButton } from "@/components/action-form";
import type { Workshop } from "@/lib/types";

async function orderProduct(_: ActionState, f: FormData): Promise<ActionState> {
  "use server";
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "not_authenticated" };
  const { data: p } = await supabase.from("products").select("*").eq("id", String(f.get("product_id"))).single();
  if (!p) return { error: "unknown" };
  const wish = String(f.get("wish") ?? "").trim();
  const { data: deal, error } = await supabase.from("deals").insert({
    customer_id: user.id,
    workshop_id: p.workshop_id,
    product_id: p.id,
    title: p.title,
    description: [wish, p.description].filter(Boolean).join("\n\n") || null,
    category: p.category === "kitchen" ? "kitchen" : "cabinet_furniture",
    address: String(f.get("address") ?? "").trim() || null,
  }).select("id").single();
  if (error || !deal) return { error: errorKey(error) };
  const { error: e2 } = await supabase.rpc("apply_stage_templates", { p_deal: deal.id, p_total: 0 });
  if (e2) return { error: errorKey(e2) };
  redirect({ href: `/deals/${deal.id}`, locale: await getLocale() });
}

export default async function ProductPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("market");
  const tc = await getTranslations("productCategory");
  const supabase = await createClient();
  const { data } = await supabase.from("products").select("*").eq("id", id).maybeSingle();
  if (!data) notFound();
  const p = data as Product;
  const { data: w } = await supabase.from("workshops").select("*").eq("id", p.workshop_id).maybeSingle();
  const workshop = w as Workshop | null;
  const viewer = await getViewer();
  const photos = p.photos.map((x) => ({ src: supabase.storage.from("public-media").getPublicUrl(x).data.publicUrl, alt: p.title }));

  return (
    <div className="space-y-6">
      <nav className="text-sm text-muted">
        <Link href="/catalog" className="hover:text-ink">{t("catalog")}</Link> / <Link href={`/catalog?c=${p.category}`} className="hover:text-ink">{tc(p.category)}</Link>
      </nav>
      <div className="grid gap-6 lg:grid-cols-[1.2fr_1fr]">
        <div className="space-y-3">
          {photos.length ? (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={photos[0].src} alt={p.title} className="aspect-[4/3] w-full rounded-2xl object-cover ring-1 ring-line" />
              {photos.length > 1 && <Gallery size="sm" items={photos} />}
            </>
          ) : (
            <div className="space-y-2"><ProductArt category={p.category} seed={p.id} label={t("drawnLabel", { title: p.title })} className="aspect-[4/3] w-full rounded-2xl ring-1 ring-line" /><p className="text-xs text-muted">{t("drawnNote")}</p></div>
          )}
        </div>
        <div className="space-y-4">
          <div>
            <div className="text-sm text-muted">{tc(p.category)}</div>
            <h1 className="mt-1 text-2xl font-bold sm:text-3xl">{p.title}</h1>
          </div>
          <div className="card space-y-3">
            <div className="text-3xl font-bold tabular-nums">{p.price_from ? t("priceFrom", { price: money(p.price_from, locale) }) : t("priceOnRequest")}</div>
            <p className="text-xs text-muted">{t("priceNote")}</p>
            {p.lead_time_days && <div className="flex items-center gap-2 text-sm"><Timer className="h-4 w-4 text-brand-600" aria-hidden="true" />{t("leadTime", { n: p.lead_time_days })}</div>}
            {viewer?.profile.role === "customer" ? (
              <ActionForm action={orderProduct} className="space-y-2">
                <input type="hidden" name="product_id" value={p.id} />
                <textarea name="wish" rows={2} className="input" placeholder={t("wishPlaceholder")} maxLength={2000} />
                <input name="address" className="input" placeholder={t("addressPlaceholder")} />
                <div className="[&>button]:w-full [&>button]:py-3 [&>button]:text-base"><SubmitButton>{t("order")}</SubmitButton></div>
              </ActionForm>
            ) : !viewer ? (
              <Link href="/login?mode=signup&role=customer" className="btn-primary w-full py-3 text-base">{t("order")}</Link>
            ) : null}
            <ul className="space-y-1.5 border-t border-line pt-3 text-sm">
              {(["s1", "s2", "s3"] as const).map((k, i) => (
                <li key={k} className="flex gap-2">{[<Ruler key="a" className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" />, <CircleCheck key="b" className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" />, <BadgeCheck key="c" className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" />][i]}{t(`steps.${k}`)}</li>
              ))}
            </ul>
          </div>
          {workshop && (
            <Link href={`/workshops/${workshop.id}`} className="card flex items-center justify-between gap-3 hover:ring-brand-200">
              <div>
                <div className="font-semibold">{workshop.name}</div>
                <div className="flex items-center gap-2 text-xs text-muted">
                  <MapPin className="h-3.5 w-3.5" aria-hidden="true" />{workshop.city}
                  <Star className="h-3.5 w-3.5 fill-wood-500 text-wood-500" aria-hidden="true" />{workshop.rating ?? "—"}
                  · {t("deals", { n: workshop.completed_deals_count })}
                </div>
              </div>
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-brand-700"><BadgeCheck className="h-4 w-4" aria-hidden="true" />{t("verified")}</span>
            </Link>
          )}
        </div>
      </div>
      {(p.description || workshop) && (
        <section className="card">
          <h2 className="mb-2 font-semibold">{t("about")}</h2>
          <p className="whitespace-pre-line text-sm">{p.description || localized(workshop?.description, locale)}</p>
        </section>
      )}
    </div>
  );
}
