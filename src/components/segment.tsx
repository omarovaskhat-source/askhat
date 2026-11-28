import { getTranslations } from "next-intl/server";
import { Briefcase, Gem, Home, ShieldCheck, Star } from "lucide-react";
import { money } from "@/lib/format";
import type { Segment, Workshop } from "@/lib/types";

const STYLE: Record<Segment, { cls: string; Icon: typeof Home }> = {
  comfort: { cls: "bg-brand-50 text-brand-700 ring-brand-200", Icon: Home },
  business: { cls: "bg-sky-50 text-sky-800 ring-sky-200", Icon: Briefcase },
  premium: { cls: "bg-ink text-wood-100 ring-ink", Icon: Gem },
};

export async function SegmentBadge({ segment, className = "" }: { segment: Segment; className?: string }) {
  const t = await getTranslations("segment");
  const { cls, Icon } = STYLE[segment];
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${cls} ${className}`}>
      <Icon className="h-3 w-3" aria-hidden="true" /> {t(segment)}
    </span>
  );
}

/** Yandex-style trust line: stars, reviews, on-time share, guarantee. */
export async function RatingLine({ w, locale, full = false }: { w: Workshop; locale: string; full?: boolean }) {
  const t = await getTranslations("rating");
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
      <span className="inline-flex items-center gap-1 text-sm font-semibold text-ink">
        <Star className="h-4 w-4 fill-wood-500 text-wood-500" aria-hidden="true" />
        {w.rating ? Number(w.rating).toFixed(1) : "—"}
      </span>
      <span>{w.reviews_count ? t("reviews", { count: w.reviews_count }) : t("noReviews")}</span>
      {w.on_time_percent != null && <span>{t("onTime", { p: Math.round(Number(w.on_time_percent)) })}</span>}
      {full && <span>{t("deals", { count: w.completed_deals_count })}</span>}
      {Number(w.guarantee_balance) > 0 && (
        <span className="inline-flex items-center gap-1 font-medium text-brand-700">
          <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
          {full ? t("guaranteeAmount", { amount: money(w.guarantee_balance, locale) }) : t("guarantee")}
        </span>
      )}
    </div>
  );
}
