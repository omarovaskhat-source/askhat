import { getTranslations } from "next-intl/server";
import { BadgeCheck, Star, Timer } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { money } from "@/lib/format";
import { SegmentBadge } from "@/components/segment";
import { categoryIcon, categoryTone, type Product } from "@/lib/catalog";

export async function ProductCard({
  product: p, photoUrl, workshop, locale,
}: {
  product: Product;
  photoUrl: string | null;
  workshop: { name: string; rating: number | null; reviews?: number } | null;
  locale: string;
}) {
  const t = await getTranslations("market");
  const Icon = categoryIcon(p.category);
  return (
    <Link href={`/products/${p.id}`} className="group flex h-full flex-col overflow-hidden rounded-2xl bg-white ring-1 ring-line transition hover:-translate-y-0.5 hover:shadow-(--shadow-soft) hover:ring-brand-200">
      <div className={`relative aspect-[4/3] overflow-hidden ${photoUrl ? "bg-paper" : categoryTone(p.category)}`}>
        {photoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={photoUrl} alt="" loading="lazy" className="h-full w-full object-cover transition group-hover:scale-105" />
        ) : (
          <div className="grid h-full w-full place-items-center"><Icon className="h-14 w-14 opacity-70" aria-hidden="true" /></div>
        )}
        <span className="absolute top-2 left-2 inline-flex items-center gap-1 rounded-full bg-white/95 px-2 py-0.5 text-[11px] font-semibold text-brand-700 shadow-sm">
          <BadgeCheck className="h-3.5 w-3.5" aria-hidden="true" /> {t("safeDeal")}
        </span>
        {p.segment && p.segment !== "comfort" && <SegmentBadge segment={p.segment} className="absolute top-2 right-2 shadow-sm" />}
      </div>
      <div className="flex flex-1 flex-col gap-1 p-3">
        <div className="text-base font-bold tabular-nums">
          {p.price_from ? t("priceFrom", { price: money(p.price_from, locale) }) : t("priceOnRequest")}
        </div>
        <div className="line-clamp-2 text-sm font-medium">{p.title}</div>
        <div className="mt-auto flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 text-xs text-muted">
          {workshop && (
            <span className="inline-flex min-w-0 items-center gap-1">
              <span className="truncate">{workshop.name}</span>
              {workshop.rating && <><Star className="h-3 w-3 fill-wood-500 text-wood-500" aria-hidden="true" />{Number(workshop.rating).toFixed(1)}{workshop.reviews ? ` (${workshop.reviews})` : ""}</>}
            </span>
          )}
          {p.lead_time_days && <span className="inline-flex items-center gap-1"><Timer className="h-3 w-3" aria-hidden="true" />{t("days", { n: p.lead_time_days })}</span>}
        </div>
      </div>
    </Link>
  );
}
