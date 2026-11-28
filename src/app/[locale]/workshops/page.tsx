import { getTranslations, setRequestLocale } from "next-intl/server";
import { BadgeCheck, MapPin, Store } from "lucide-react";
import { RatingLine, SegmentBadge } from "@/components/segment";
import { SEGMENTS, isSegment } from "@/lib/segments";
import { Link } from "@/i18n/navigation";
import { createClient } from "@/lib/supabase/server";
import { localized } from "@/lib/format";
import { Empty, PageTitle } from "@/components/ui";
import { WorkshopCover } from "@/components/illustrations";
import type { Workshop } from "@/lib/types";

export default async function WorkshopsPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ category?: string; segment?: string; sort?: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { category, segment, sort } = await searchParams;
  const ts = await getTranslations("segment");
  const t = await getTranslations("workshops");
  const tc = await getTranslations("category");
  const supabase = await createClient();
  let q = supabase.from("workshops").select("*").eq("status", "verified");
  if (sort === "deals") q = q.order("completed_deals_count", { ascending: false });
  else if (sort === "on_time") q = q.order("on_time_percent", { ascending: false, nullsFirst: false });
  q = q.order("rating", { ascending: false, nullsFirst: false }).order("reviews_count", { ascending: false });
  if (category === "kitchen" || category === "cabinet_furniture") q = q.contains("categories", [category]);
  if (isSegment(segment)) q = q.eq("segment", segment);
  const href = (patch: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ category, segment, sort, ...patch })) if (v) p.set(k, v);
    const qs = p.toString();
    return qs ? `/workshops?${qs}` : "/workshops";
  };
  const chip = (on: boolean) =>
    `rounded-full px-4 py-2 font-medium ring-1 transition ${on ? "bg-brand-600 text-white ring-brand-600" : "bg-white text-ink ring-line hover:ring-brand-200"}`;
  const { data } = await q;
  const items = (data ?? []) as Workshop[];
  const cover = (w: Workshop) =>
    w.portfolio[0] ? supabase.storage.from("public-media").getPublicUrl(w.portfolio[0]).data.publicUrl : null;

  return (
    <div>
      <PageTitle sub={t("sub")}>{t("title")}</PageTitle>
      <div className="mb-3 flex flex-wrap gap-2 text-sm">
        {[undefined, ...SEGMENTS].map((sg) => (
          <Link key={sg ?? "all"} href={href({ segment: sg })} className={chip(segment === sg)}>
            {sg ? ts(sg) : t("allSegments")}
          </Link>
        ))}
      </div>
      <div className="mb-6 flex flex-wrap items-center gap-2 text-sm">
        {[undefined, "kitchen", "cabinet_furniture"].map((c) => (
          <Link key={c ?? "all"} href={href({ category: c })} className={chip(category === c)}>
            {c ? tc(c) : t("all")}
          </Link>
        ))}
        <span className="ml-auto flex items-center gap-1 text-xs text-muted">
          {t("sortBy")}
          {(["rating", "deals", "on_time"] as const).map((k) => (
            <Link
              key={k}
              href={href({ sort: k === "rating" ? undefined : k })}
              className={`rounded-lg px-2 py-1 font-medium ${(sort ?? "rating") === k ? "bg-brand-50 text-brand-700" : "hover:text-ink"}`}
            >
              {t(`sort.${k}`)}
            </Link>
          ))}
        </span>
      </div>
      {items.length === 0 ? (
        <Empty icon={Store}>{t("empty")}</Empty>
      ) : (
        <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((w) => {
            const src = cover(w);
            return (
              <li key={w.id}>
                <Link href={`/workshops/${w.id}`} className="group block h-full overflow-hidden rounded-2xl bg-white ring-1 ring-line transition hover:-translate-y-0.5 hover:shadow-(--shadow-soft) hover:ring-brand-200">
                  <div className="relative aspect-[16/9] overflow-hidden bg-brand-50">
                    {src ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={src} alt="" className="h-full w-full object-cover transition group-hover:scale-105" />
                    ) : (
                      <WorkshopCover name={w.name} className="h-full w-full" />
                    )}
                    <span className="absolute top-3 left-3 inline-flex items-center gap-1 rounded-full bg-white/95 px-2.5 py-1 text-xs font-semibold text-brand-700 shadow-sm">
                      <BadgeCheck className="h-3.5 w-3.5" aria-hidden="true" /> {t("verified")}
                    </span>
                    <SegmentBadge segment={w.segment} className="absolute top-3 right-3 shadow-sm" />
                  </div>
                  <div className="p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        {w.logo_path && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={supabase.storage.from("public-media").getPublicUrl(w.logo_path).data.publicUrl} alt="" className="h-8 w-8 shrink-0 rounded-lg object-cover ring-1 ring-line" />
                        )}
                        <h2 className="truncate font-semibold">{w.name}</h2>
                      </div>
                    </div>
                    <div className="mt-1 flex items-center gap-1 text-xs text-muted">
                      <MapPin className="h-3.5 w-3.5" aria-hidden="true" /> {w.city} · {w.categories.map((c) => tc(c)).join(", ")}
                    </div>
                    <div className="mt-2"><RatingLine w={w} locale={locale} /></div>
                    <p className="mt-3 line-clamp-2 text-sm text-muted">{localized(w.description, locale)}</p>
                    <div className="mt-3 text-xs font-medium text-brand-700">{t("completedDeals", { count: w.completed_deals_count })}</div>
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
