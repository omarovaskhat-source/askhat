import { getTranslations } from "next-intl/server";
import { ArrowRight, BadgeCheck, Landmark, Search, ShieldCheck, Star } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { createClient } from "@/lib/supabase/server";
import { CATEGORIES, type Product } from "@/lib/catalog";
import { withWorkshops } from "@/lib/products";
import { loadOrders } from "@/lib/my-orders";
import { nextActions } from "@/lib/next-actions";
import { ProductCard } from "./product-card";
import { OrderList } from "./order-list";
import { NextActions } from "./next-actions";
import { WorkshopCover } from "./illustrations";
import { InstallHint } from "./install-hint";
import type { Profile, Workshop } from "@/lib/types";

/** Marketplace-style home for customers: search, categories, products, a compact orders strip. */
export async function CustomerHome({ profile, locale }: { profile: Profile; locale: string }) {
  const t = await getTranslations("market");
  const tc = await getTranslations("productCategory");
  const supabase = await createClient();
  const [{ data: productsData }, { data: wsData }, orders, { data: reviews }, { data: settings }] = await Promise.all([
    supabase.from("products").select("*").eq("is_active", true).order("created_at", { ascending: false }).limit(12),
    supabase.from("workshops").select("*").eq("status", "verified").order("rating", { ascending: false, nullsFirst: false }).limit(4),
    loadOrders(supabase),
    supabase.from("reviews").select("deal_id").eq("author_id", profile.id),
    supabase.from("platform_settings").select("silent_acceptance_hours").single(),
  ]);
  const products = await withWorkshops(supabase, (productsData ?? []) as Product[]);
  const workshops = (wsData ?? []) as Workshop[];
  const active = orders.deals.filter((d) => !["completed", "cancelled"].includes(d.status));
  const actions = nextActions({
    role: "customer", deals: orders.deals, stages: orders.stages, deps: orders.deps,
    reviewedDealIds: new Set((reviews ?? []).map((r) => r.deal_id as string)),
    silentHours: settings?.silent_acceptance_hours ?? 72,
  }).filter((a) => a.kind !== "wait_customer");

  return (
    <div className="space-y-10">
      {/* search hero */}
      <section className="rounded-3xl bg-brand-700 px-5 py-7 text-white sm:px-8 sm:py-9">
        <p className="text-sm text-brand-200">{t("hello", { name: profile.full_name ?? "" })}</p>
        <h1 className="mt-1 text-2xl font-bold sm:text-3xl">{t("heroTitle")}</h1>
        <form action={`/${locale}/catalog`} className="mt-5 flex gap-2">
          <label className="relative flex-1">
            <span className="sr-only">{t("search")}</span>
            <Search className="pointer-events-none absolute top-1/2 left-3.5 h-5 w-5 -translate-y-1/2 text-muted" aria-hidden="true" />
            <input name="q" className="input h-12 border-0 pl-11 text-base" placeholder={t("searchPlaceholder")} />
          </label>
          <button className="btn h-12 bg-wood-500 px-6 text-white hover:bg-wood-700">{t("find")}</button>
        </form>
        <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-xs text-brand-100">
          <span className="inline-flex items-center gap-1.5"><ShieldCheck className="h-4 w-4" aria-hidden="true" />{t("trust1")}</span>
          <span className="inline-flex items-center gap-1.5"><BadgeCheck className="h-4 w-4" aria-hidden="true" />{t("trust2")}</span>
          <span className="inline-flex items-center gap-1.5"><Landmark className="h-4 w-4" aria-hidden="true" />{t("trust3")}</span>
        </div>
      </section>

      <InstallHint />

      {/* what needs attention + orders strip */}
      {actions.length > 0 && <NextActions actions={actions.slice(0, 2)} locale={locale} />}
      {active.length > 0 && (
        <section>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-lg font-bold">{t("myOrders", { n: active.length })}</h2>
            <Link href="/deals" className="link inline-flex items-center gap-1 text-sm">{t("allOrders")}<ArrowRight className="h-4 w-4" aria-hidden="true" /></Link>
          </div>
          <OrderList deals={active.slice(0, 2)} stages={orders.stages} deps={orders.deps} photos={orders.photos} locale={locale} compact />
        </section>
      )}

      {/* categories */}
      <section>
        <h2 className="mb-3 text-lg font-bold">{t("categories")}</h2>
        <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
          {CATEGORIES.map((c) => (
            <li key={c.key}>
              <Link href={`/catalog?c=${c.key}`} className="flex h-full flex-col items-center gap-2 rounded-2xl bg-white p-3 text-center ring-1 ring-line transition hover:ring-brand-200">
                <span className={`grid h-12 w-12 place-items-center rounded-2xl ${c.tone}`}><c.icon className="h-6 w-6" aria-hidden="true" /></span>
                <span className="text-xs font-medium leading-tight sm:text-sm">{tc(c.key)}</span>
              </Link>
            </li>
          ))}
          <li>
            <Link href="/calculator" className="flex h-full flex-col items-center gap-2 rounded-2xl bg-wood-50 p-3 text-center ring-1 ring-wood-100 hover:ring-wood-300">
              <span className="grid h-12 w-12 place-items-center rounded-2xl bg-wood-500 text-white"><Star className="h-6 w-6" aria-hidden="true" /></span>
              <span className="text-xs font-medium leading-tight sm:text-sm">{t("kitchenCalc")}</span>
            </Link>
          </li>
        </ul>
      </section>

      {/* products */}
      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-bold">{t("newProducts")}</h2>
          <Link href="/catalog" className="link inline-flex items-center gap-1 text-sm">{t("toCatalog")}<ArrowRight className="h-4 w-4" aria-hidden="true" /></Link>
        </div>
        {products.length ? (
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {products.map((it) => <li key={it.product.id}><ProductCard {...it} locale={locale} /></li>)}
          </ul>
        ) : (
          <div className="rounded-2xl bg-white p-6 text-center text-sm text-muted ring-1 ring-line">{t("noProductsYet")}</div>
        )}
      </section>

      {/* safe deal banner */}
      <Link href="/trust" className="flex flex-wrap items-center gap-4 rounded-3xl bg-wood-50 p-5 ring-1 ring-wood-100 sm:p-6">
        <span className="grid h-12 w-12 place-items-center rounded-2xl bg-wood-500 text-white"><ShieldCheck className="h-6 w-6" aria-hidden="true" /></span>
        <div className="min-w-0 flex-1">
          <div className="font-bold">{t("bannerTitle")}</div>
          <div className="text-sm text-muted">{t("bannerText")}</div>
        </div>
        <ArrowRight className="h-5 w-5 text-wood-700" aria-hidden="true" />
      </Link>

      {/* workshops */}
      {workshops.length > 0 && (
        <section>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-lg font-bold">{t("topWorkshops")}</h2>
            <Link href="/workshops" className="link inline-flex items-center gap-1 text-sm">{t("allWorkshops")}<ArrowRight className="h-4 w-4" aria-hidden="true" /></Link>
          </div>
          <ul className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {workshops.map((w) => (
              <li key={w.id}>
                <Link href={`/workshops/${w.id}`} className="block overflow-hidden rounded-2xl bg-white ring-1 ring-line hover:ring-brand-200">
                  <div className="aspect-[16/9] bg-brand-50">
                    {w.portfolio[0] ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={supabase.storage.from("public-media").getPublicUrl(w.portfolio[0]).data.publicUrl} alt="" className="h-full w-full object-cover" />
                    ) : <WorkshopCover name={w.name} className="h-full w-full" />}
                  </div>
                  <div className="flex items-center justify-between gap-2 p-3 text-sm">
                    <span className="truncate font-semibold">{w.name}</span>
                    <span className="inline-flex items-center gap-1 text-wood-700"><Star className="h-3.5 w-3.5 fill-current" aria-hidden="true" />{w.rating ?? "—"}</span>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
