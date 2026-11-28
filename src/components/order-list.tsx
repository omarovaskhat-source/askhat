import { getTranslations } from "next-intl/server";
import { ChevronRight, Flag, Package } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { date, money } from "@/lib/format";
import { orderStatus } from "@/lib/order-status";
import { planSchedule } from "@/lib/schedule";
import { Badge, Empty } from "./ui";
import type { Deal, Stage } from "@/lib/types";

/** Yandex-style compact order rows: photo, title, workshop, human status, deadline. */
export async function OrderList({
  deals, stages, deps, photos, locale, compact = false,
}: {
  deals: (Deal & { workshops: { name: string } | null })[];
  stages: Stage[];
  deps: { stage_id: string; depends_on_stage_id: string }[];
  photos: Map<string, string>;
  locale: string;
  compact?: boolean;
}) {
  const t = await getTranslations("orders");
  if (!deals.length) return <Empty icon={Package}>{t("empty")}</Empty>;
  return (
    <ul className="divide-y divide-line overflow-hidden rounded-2xl bg-white ring-1 ring-line">
      {deals.map((d) => {
        const st = orderStatus(d, stages);
        const own = stages.filter((s) => s.deal_id === d.id && (s.kind === "regular" || s.is_funded));
        const sched = own.length && !["completed", "cancelled"].includes(d.status) ? planSchedule(own, deps, d.created_at) : null;
        const photo = photos.get(d.id);
        return (
          <li key={d.id}>
            <Link href={`/deals/${d.id}`} className="flex items-center gap-3 p-3 transition hover:bg-brand-50/50 sm:gap-4 sm:p-4">
              <div className="h-14 w-14 shrink-0 overflow-hidden rounded-xl bg-wood-50 ring-1 ring-line sm:h-16 sm:w-16">
                {photo ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={photo} alt="" className="h-full w-full object-cover" />
                ) : <div className="grid h-full place-items-center"><Package className="h-6 w-6 text-wood-500" aria-hidden="true" /></div>}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="truncate font-semibold">{d.title}</span>
                  <Badge tone={st.tone}>{t(`status.${st.key}`, { stage: st.stage ?? "" })}</Badge>
                </div>
                <div className="mt-0.5 truncate text-xs text-muted">
                  {d.workshops?.name} · {t("from", { date: date(d.created_at, locale) })}
                  {!compact && Number(d.total_amount) > 0 && <> · {money(d.total_amount, locale)}</>}
                </div>
                {sched?.finalDeadline && (
                  <div className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-wood-700">
                    <Flag className="h-3 w-3" aria-hidden="true" />{t("until", { date: date(sched.finalDeadline.toISOString(), locale) })}
                  </div>
                )}
              </div>
              <ChevronRight className="h-5 w-5 shrink-0 text-muted" aria-hidden="true" />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
