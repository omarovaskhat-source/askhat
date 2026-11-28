import { getTranslations } from "next-intl/server";
import { ArrowRight, Calculator, Clock, Ruler, Hammer, Handshake, Hourglass, Landmark, PenTool, Star, CircleCheck, Plus, Wrench } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { dateTime } from "@/lib/format";
import type { NextAction } from "@/lib/next-actions";

const ICON: Record<NextAction["kind"], LucideIcon> = {
  sign: PenTool, fund: Landmark, accept: CircleCheck, approve_extra: Plus, fund_extra: Landmark,
  review: Star, start: Hammer, submit: Handshake, rework: Wrench, wait_customer: Hourglass, fund_stage: Landmark, measure: Ruler, price: Calculator, fund_balance: Landmark,
};

export async function NextActions({ actions, locale }: { actions: NextAction[]; locale: string }) {
  const t = await getTranslations("next");
  if (!actions.length) {
    return (
      <div className="flex items-center gap-3 rounded-2xl bg-brand-50 p-4 text-sm text-brand-700 ring-1 ring-brand-100">
        <CircleCheck className="h-5 w-5 shrink-0" aria-hidden="true" /> {t("allDone")}
      </div>
    );
  }
  return (
    <section>
      <h2 className="mb-3 text-lg font-bold">{t("title")}</h2>
      <ul className="grid gap-3 md:grid-cols-2">
        {actions.slice(0, 6).map((a, i) => {
          const Icon = ICON[a.kind];
          const passive = a.kind === "wait_customer";
          return (
            <li key={`${a.dealId}-${a.kind}-${i}`}>
              <Link
                href={`/deals/${a.dealId}`}
                className={`flex h-full items-center gap-4 rounded-2xl p-4 ring-1 transition hover:shadow-(--shadow-soft) ${
                  a.urgent ? "bg-wood-50 ring-wood-300" : passive ? "bg-white ring-line" : "bg-white ring-brand-200"
                }`}
              >
                <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl ${passive ? "bg-paper text-muted" : a.urgent ? "bg-wood-500 text-white" : "bg-brand-600 text-white"}`}>
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">{t(`kinds.${a.kind}`, { stage: a.stageTitle ?? "" })}</span>
                  <span className="block truncate text-sm text-muted">{a.dealTitle}</span>
                  {a.deadline && (
                    <span className={`mt-1 inline-flex items-center gap-1 text-xs font-medium ${a.urgent ? "text-wood-700" : "text-muted"}`}>
                      <Clock className="h-3.5 w-3.5" aria-hidden="true" /> {t("until", { at: dateTime(a.deadline, locale) })}
                    </span>
                  )}
                </span>
                {!passive && <ArrowRight className="h-5 w-5 shrink-0 text-brand-600" aria-hidden="true" />}
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
