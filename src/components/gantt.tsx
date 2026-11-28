import { getTranslations } from "next-intl/server";
import { CalendarClock, Flag } from "lucide-react";
import type { Stage } from "@/lib/types";
import type { StagePlan } from "@/lib/schedule";

const fmt = (d: Date, locale: string) =>
  new Intl.DateTimeFormat(locale === "kk" ? "kk-KZ" : locale === "en" ? "en-GB" : "ru-RU", { day: "numeric", month: "short" }).format(d);

const BAR: Record<string, string> = {
  done: "bg-brand-600",
  in_progress: "bg-sky-400",
  submitted: "bg-wood-300",
  disputed: "bg-red-400",
  draft: "bg-brand-100 ring-1 ring-inset ring-brand-200",
  overdue: "bg-red-500",
};

/** Timeline of stages with planned dates, today marker and the final deadline. */
export async function Gantt({
  stages, plan, rangeStart, finalDeadline, today, locale,
}: {
  stages: Stage[];
  plan: Map<string, StagePlan>;
  rangeStart: Date;
  finalDeadline: Date | null;
  today: Date;
  locale: string;
}) {
  const t = await getTranslations("schedule");
  if (!finalDeadline || !stages.length) return null;
  const span = Math.max(finalDeadline.getTime() - rangeStart.getTime(), 86_400_000);
  const pos = (d: Date) => Math.min(Math.max(((d.getTime() - rangeStart.getTime()) / span) * 100, 0), 100);
  const todayPos = pos(today);
  const anyOverdue = [...plan.values()].some((p) => p.overdue);
  const daysToFinal = Math.round((finalDeadline.getTime() - today.getTime()) / 86_400_000);

  return (
    <section className="card space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-lg font-bold"><CalendarClock className="h-5 w-5 text-brand-600" aria-hidden="true" />{t("title")}</h2>
        <div className={`inline-flex items-center gap-2 rounded-xl px-3 py-1.5 text-sm font-semibold ring-1 ${anyOverdue ? "bg-red-50 text-red-700 ring-red-200" : "bg-brand-50 text-brand-700 ring-brand-100"}`}>
          <Flag className="h-4 w-4" aria-hidden="true" />
          {t("final", { date: fmt(finalDeadline, locale) })}
          <span className="font-normal">· {daysToFinal >= 0 ? t("daysLeft", { n: daysToFinal }) : t("daysOver", { n: -daysToFinal })}</span>
        </div>
      </div>
      <div className="overflow-x-auto">
        <div className="min-w-[560px] space-y-2">
          {stages.map((s) => {
            const p = plan.get(s.id)!;
            const left = pos(p.start);
            const width = Math.max(pos(p.end) - left, 2);
            const tone = p.done ? "done" : p.overdue ? "overdue" : s.status;
            return (
              <div key={s.id} className="grid grid-cols-[minmax(0,11rem)_1fr] items-center gap-3 text-sm">
                <div className="min-w-0">
                  <div className="truncate font-medium">{s.title}</div>
                  <div className={`text-xs ${p.overdue ? "font-semibold text-red-600" : "text-muted"}`}>
                    {fmt(p.start, locale)} – {fmt(p.end, locale)} · {t("days", { n: p.durationDays })}
                  </div>
                </div>
                <div className="relative h-7 rounded-lg bg-paper ring-1 ring-line">
                  <div className={`absolute top-1 bottom-1 rounded-md ${BAR[tone] ?? BAR.draft}`} style={{ left: `${left}%`, width: `${width}%` }} />
                  <div className="absolute top-0 bottom-0 w-0.5 bg-wood-500" style={{ left: `${todayPos}%` }} aria-hidden="true" />
                </div>
              </div>
            );
          })}
        </div>
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded bg-brand-600" />{t("lDone")}</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded bg-sky-400" />{t("lWork")}</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded bg-wood-300" />{t("lReview")}</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded bg-brand-100 ring-1 ring-brand-200" />{t("lPlanned")}</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded bg-red-500" />{t("lOverdue")}</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-3 w-0.5 bg-wood-500" />{t("lToday")}</span>
      </div>
    </section>
  );
}
