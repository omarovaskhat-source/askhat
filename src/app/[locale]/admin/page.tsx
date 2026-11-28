import { getTranslations, setRequestLocale } from "next-intl/server";
import { requireViewer } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { money } from "@/lib/format";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { PageTitle, Stat } from "@/components/ui";
import type { PlatformSettings } from "@/lib/types";
import { saveSettings, saveSegmentSettings, connectTelegram } from "./actions";
import { telegramEnabled, botUsername } from "@/lib/telegram";
import { aiEnabled } from "@/lib/ai";
import { Send, Sparkles } from "lucide-react";

type Metrics = {
  completed_deals: number; active_deals: number; deals_with_dispute: number; deals_started: number;
  nps: number | null; repeat_workshop_share: number | null; escrow_balance: number; platform_revenue: number; open_disputes: number;
};

export default async function AdminPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  await requireViewer(["admin"]);
  const t = await getTranslations("admin");
  const supabase = await createClient();
  const { data: m } = await supabase.rpc("admin_mvp_metrics");
  const metrics = (m ?? {}) as Metrics;
  const { data: st } = await supabase.from("platform_settings").select("*").single();
  const settings = st as PlatformSettings;
  const tsg = await getTranslations("segment");
  const segFields: [keyof PlatformSettings, string, string][] = [
    ["guarantee_comfort", t("seg.guarantee", { segment: tsg("comfort") }), "1"],
    ["guarantee_business", t("seg.guarantee", { segment: tsg("business") }), "1"],
    ["guarantee_premium", t("seg.guarantee", { segment: tsg("premium") }), "1"],
    ["business_min_deals", t("seg.minDeals", { segment: tsg("business") }), "1"],
    ["business_min_rating", t("seg.minRating", { segment: tsg("business") }), "0.1"],
    ["premium_min_deals", t("seg.minDeals", { segment: tsg("premium") }), "1"],
    ["premium_min_rating", t("seg.minRating", { segment: tsg("premium") }), "0.1"],
  ];
  const disputeShare = metrics.deals_started ? Math.round((1000 * metrics.deals_with_dispute) / metrics.deals_started) / 10 : 0;

  const fields: [keyof PlatformSettings, string, string][] = [
    ["customer_fee_percent", t("customerFee"), "0.1"],
    ["contractor_fee_percent", t("contractorFee"), "0.1"],
    ["free_deals_limit", t("freeDeals"), "1"],
    ["silent_acceptance_hours", t("silentHours"), "1"],
    ["payout_delay_hours", t("payoutDelay"), "1"],
    ["dispute_business_days", t("disputeDays"), "1"],
    ["expert_fee", t("expertFee"), "1000"],
  ];

  return (
    <div className="space-y-8">
      <PageTitle>{t("title")}</PageTitle>
      <section>
        <h2 className="mb-3 font-semibold">{t("mvpGoals")}</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Stat label={t("completed")} value={`${metrics.completed_deals ?? 0} / 50`} />
          <Stat label={t("disputeShare")} value={`${disputeShare}%`} hint={t("goalBelow10")} />
          <Stat label="NPS" value={metrics.nps ?? "—"} hint={t("goalAbove50")} />
          <Stat label={t("repeatShare")} value={`${metrics.repeat_workshop_share ?? 0}%`} hint={t("goal30")} />
        </div>
      </section>
      <section className="grid gap-4 sm:grid-cols-3">
        <Stat label={t("active")} value={metrics.active_deals ?? 0} />
        <Stat label={t("escrow")} value={money(metrics.escrow_balance, locale)} />
        <Stat label={t("revenue")} value={money(metrics.platform_revenue, locale)} hint={t("revenueHint")} />
      </section>
      <section className="grid gap-4 md:grid-cols-2">
        <div className="card space-y-3">
          <div className="flex items-center gap-2 font-semibold"><Send className="h-5 w-5 text-brand-600" aria-hidden="true" /> Telegram</div>
          {telegramEnabled() ? (
            <>
              <p className="text-sm text-muted">{t("tgReady", { bot: botUsername() })}</p>
              <ActionForm action={connectTelegram} successText={t("tgConnected")}>
                <SubmitButton>{t("tgConnect")}</SubmitButton>
              </ActionForm>
            </>
          ) : (
            <p className="text-sm text-muted">{t("tgMissing")}</p>
          )}
        </div>
        <div className="card space-y-2">
          <div className="flex items-center gap-2 font-semibold"><Sparkles className="h-5 w-5 text-brand-600" aria-hidden="true" /> {t("aiTitle")}</div>
          <p className="text-sm text-muted">{aiEnabled() ? t("aiOn") : t("aiOff")}</p>
        </div>
      </section>
      <section className="card max-w-2xl">
        <h2 className="mb-3 font-semibold">{t("settings")}</h2>
        <ActionForm action={saveSettings} className="grid gap-3 sm:grid-cols-2" successText={t("saved")}>
          {fields.map(([k, label, step]) => (
            <label key={k}>
              <span className="label">{label}</span>
              <input name={k} type="number" step={step} min={0} defaultValue={String(settings[k])} className="input" required />
            </label>
          ))}
          <label className="sm:col-span-2">
            <span className="label">{t("bank")}</span>
            <input name="bank_partner_name" defaultValue={settings.bank_partner_name} className="input" required />
          </label>
          <div className="sm:col-span-2">
            <SubmitButton>{t("save")}</SubmitButton>
          </div>
        </ActionForm>
      </section>
      <section className="card max-w-2xl">
        <h2 className="font-semibold">{t("seg.title")}</h2>
        <p className="mt-1 mb-3 text-sm text-muted">{t("seg.hint")}</p>
        <ActionForm action={saveSegmentSettings} className="grid gap-3 sm:grid-cols-2" successText={t("saved")}>
          {segFields.map(([k, label, step]) => (
            <label key={k}>
              <span className="label">{label}</span>
              <input name={k} type="number" step={step} min={0} defaultValue={String(settings[k])} className="input" required />
            </label>
          ))}
          <label className="flex items-start gap-2 text-sm sm:col-span-2">
            <input type="checkbox" name="guarantee_enforced" defaultChecked={settings.guarantee_enforced} className="mt-1" />
            <span>{t("seg.enforced")}<span className="block text-xs text-muted">{t("seg.enforcedHint")}</span></span>
          </label>
          <div className="sm:col-span-2">
            <SubmitButton>{t("save")}</SubmitButton>
          </div>
        </ActionForm>
      </section>
    </div>
  );
}
