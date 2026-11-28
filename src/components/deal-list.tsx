import { getTranslations } from "next-intl/server";
import { FileText, Flag, Hammer } from "lucide-react";
import { planSchedule } from "@/lib/schedule";
import { Link } from "@/i18n/navigation";
import { money, date } from "@/lib/format";
import { Badge, Empty, dealTone } from "./ui";
import type { Deal, Stage } from "@/lib/types";

const DOT: Record<string, string> = {
  draft: "bg-line",
  in_progress: "bg-sky-400",
  submitted: "bg-wood-300",
  accepted: "bg-brand-600",
  disputed: "bg-red-400",
};

export async function DealList({
  deals,
  locale,
  stages = [],
  deps = [],
}: {
  deals: (Deal & { workshops: { name: string } | null })[];
  locale: string;
  stages?: Stage[];
  deps?: { stage_id: string; depends_on_stage_id: string }[];
}) {
  const t = await getTranslations("deals");
  const ts = await getTranslations("dealStatus");
  const tss = await getTranslations("stageStatus");
  if (deals.length === 0) return <Empty icon={FileText}>{t("empty")}</Empty>;
  return (
    <ul className="space-y-3">
      {deals.map((d) => {
        const own = stages.filter((s) => s.deal_id === d.id && (s.kind === "regular" || s.is_funded)).sort((a, b) => a.position - b.position);
        const done = own.filter((s) => s.closed_at).length;
        const sched = own.length ? planSchedule(own, deps, d.created_at) : null;
        const late = sched ? [...sched.plan.values()].some((p) => p.overdue) : false;
        const current = own.find((s) => s.status === "submitted" || s.status === "disputed") ?? own.find((s) => s.status === "in_progress");
        return (
          <li key={d.id}>
            <Link href={`/deals/${d.id}`} className="card block transition hover:border-brand-200 hover:shadow-md">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-wood-50 text-wood-700">
                    <Hammer className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <div className="truncate font-semibold">{d.title}</div>
                    <div className="text-xs text-muted">{d.workshops?.name} · {date(d.created_at, locale)}</div>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-sm font-semibold tabular-nums">{money(d.total_amount, locale)}</span>
                  <Badge tone={dealTone[d.status]}>{ts(d.status)}</Badge>
                </div>
              </div>
              {own.length > 0 && (
                <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
                  <div className="flex flex-1 gap-1" aria-hidden="true" style={{ minWidth: 140 }}>
                    {own.map((s) => (
                      <span key={s.id} className={`h-2 flex-1 rounded-full ${DOT[s.closed_at ? "accepted" : s.status]}`} title={s.title} />
                    ))}
                  </div>
                  <span className="text-xs text-muted">
                    {t("stagesDone", { done, total: own.length })}
                    {current && <> · {current.title}: <b className="font-medium text-ink">{tss(current.status)}</b></>}
                  </span>
                  {sched?.finalDeadline && d.status !== "completed" && d.status !== "cancelled" && (
                    <span className={`inline-flex items-center gap-1 text-xs font-semibold ${late ? "text-red-600" : "text-wood-700"}`}>
                      <Flag className="h-3.5 w-3.5" aria-hidden="true" />
                      {t("finalDeadline", { date: date(sched.finalDeadline.toISOString(), locale) })}
                    </span>
                  )}
                </div>
              )}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
