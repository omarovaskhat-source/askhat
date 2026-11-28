import { getTranslations, setRequestLocale } from "next-intl/server";
import { Search, Store } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { createClient } from "@/lib/supabase/server";
import { CATEGORIES, type Product } from "@/lib/catalog";
import { withWorkshops } from "@/lib/products";
import { ProductCard } from "@/components/product-card";
import { Empty } from "@/components/ui";
import { SEGMENTS, isSegment } from "@/lib/segments";

export default async function CatalogPage({
  params, searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ c?: string; q?: string; sort?: string; seg?: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { c, q, sort, seg } = await searchParams;
  const t = await getTranslations("market");
  const tc = await getTranslations("productCategory");
  const ts = await getTranslations("segment");
  const supabase = await createClient();
  let query = supabase.from("products").select("*").eq("is_active", true).limit(60);
  if (c && CATEGORIES.some((x) => x.key === c)) query = query.eq("category", c);
  if (isSegment(seg)) query = query.eq("segment", seg);
  if (q?.trim()) query = query.ilike("title", `%${q.trim().replace(/[%_]/g, "")}%`);
  query = sort === "price_asc" ? query.order("price_from", { ascending: true, nullsFirst: false })
    : sort === "price_desc" ? query.order("price_from", { ascending: false, nullsFirst: false })
    : query.order("created_at", { ascending: false });
  const { data } = await query;
  const items = await withWorkshops(supabase, (data ?? []) as Product[]);
  const href = (patch: Record<string, string | undefined>) => {
    const sp = new URLSearchParams();
    const next = { c, q, sort, seg, ...patch };
    Object.entries(next).forEach(([k, v]) => v && sp.set(k, v));
    const s = sp.toString();
    return s ? `/catalog?${s}` : "/catalog";
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold sm:text-3xl">{c ? tc(c) : t("catalog")}</h1>
        <p className="mt-1 text-sm text-muted">{t("catalogSub")}</p>
      </div>
      <form action={`/${locale}/catalog`} className="flex gap-2">
        {c && <input type="hidden" name="c" value={c} />}
        <label className="relative flex-1">
          <span className="sr-only">{t("search")}</span>
          <Search className="pointer-events-none absolute top-1/2 left-3.5 h-5 w-5 -translate-y-1/2 text-muted" aria-hidden="true" />
          <input name="q" defaultValue={q} className="input h-12 pl-11 text-base" placeholder={t("searchPlaceholder")} />
        </label>
        <button className="btn-primary h-12 px-6">{t("find")}</button>
      </form>
      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
        <Link href={href({ c: undefined })} className={`shrink-0 rounded-full px-4 py-2 text-sm font-medium ring-1 ${!c ? "bg-brand-600 text-white ring-brand-600" : "bg-white ring-line"}`}>{t("all")}</Link>
        {CATEGORIES.map((x) => (
          <Link key={x.key} href={href({ c: x.key })} className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-4 py-2 text-sm font-medium ring-1 ${c === x.key ? "bg-brand-600 text-white ring-brand-600" : "bg-white ring-line"}`}>
            <x.icon className="h-4 w-4" aria-hidden="true" />{tc(x.key)}
          </Link>
        ))}
      </div>
      <div className="flex flex-wrap gap-2 text-sm" role="group" aria-label={t("segmentFilter")}>
        {[undefined, ...SEGMENTS].map((x) => (
          <Link key={x ?? "all"} href={href({ seg: x })} className={`rounded-xl px-3 py-1.5 font-medium ring-1 ${seg === x ? "bg-ink text-white ring-ink" : "bg-white ring-line"}`}>
            {x ? ts(x) : t("allSegments")}
          </Link>
        ))}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className="text-muted">{t("found", { n: items.length })}</span>
        <div className="flex gap-1">
          {[["new", undefined], ["price_asc", "price_asc"], ["price_desc", "price_desc"]].map(([label, v]) => (
            <Link key={label} href={href({ sort: v })} className={`rounded-lg px-3 py-1.5 ${sort === v || (!sort && !v) ? "bg-white font-semibold ring-1 ring-line" : "text-muted"}`}>{t(`sort.${label}`)}</Link>
          ))}
        </div>
      </div>
      {items.length === 0 ? (
        <Empty icon={Store}>{t("emptyCatalog")}</Empty>
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {items.map((it) => <li key={it.product.id}><ProductCard {...it} locale={locale} /></li>)}
        </ul>
      )}
    </div>
  );
}
