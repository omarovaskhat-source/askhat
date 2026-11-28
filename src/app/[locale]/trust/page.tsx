import { getTranslations, setRequestLocale } from "next-intl/server";
import { BadgeCheck, FileText, Gavel, Landmark, Receipt, Scale, ShieldCheck, Star, UserX } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { createClient } from "@/lib/supabase/server";

export default async function TrustPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("trust");
  const supabase = await createClient();
  const { data: s } = await supabase.from("platform_settings").select("*").single();
  const vars = { bank: s?.bank_partner_name ?? "—", days: s?.dispute_business_days ?? 10, hours: s?.payout_delay_hours ?? 24, silent: s?.silent_acceptance_hours ?? 72 };

  const checks = [
    { icon: BadgeCheck, k: "bin" },
    { icon: Receipt, k: "tax" },
    { icon: Gavel, k: "court" },
    { icon: Star, k: "rating" },
    { icon: UserX, k: "exclude" },
  ] as const;
  const money = ["m1", "m2", "m3", "m4"] as const;

  return (
    <div className="mx-auto max-w-4xl space-y-14">
      <header className="text-center">
        <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-brand-600 text-white">
          <ShieldCheck className="h-7 w-7" aria-hidden="true" />
        </span>
        <h1 className="mt-4 text-3xl font-bold sm:text-4xl">{t("title")}</h1>
        <p className="mx-auto mt-3 max-w-2xl text-muted">{t("sub")}</p>
      </header>

      <section>
        <h2 className="text-2xl font-bold">{t("checksTitle")}</h2>
        <ul className="mt-5 grid gap-3 sm:grid-cols-2">
          {checks.map((c) => (
            <li key={c.k} className="flex gap-4 rounded-2xl bg-white p-4 ring-1 ring-line">
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700">
                <c.icon className="h-5 w-5" aria-hidden="true" />
              </span>
              <div>
                <div className="font-semibold">{t(`checks.${c.k}.title`)}</div>
                <p className="text-sm text-muted">{t(`checks.${c.k}.text`)}</p>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section className="rounded-3xl bg-brand-700 p-6 text-white sm:p-8">
        <div className="flex items-center gap-3">
          <Landmark className="h-6 w-6 text-brand-200" aria-hidden="true" />
          <h2 className="text-2xl font-bold">{t("moneyTitle")}</h2>
        </div>
        <ol className="mt-6 grid gap-4 sm:grid-cols-2">
          {money.map((m, i) => (
            <li key={m} className="rounded-2xl bg-white/10 p-4">
              <div className="text-sm font-semibold text-brand-200">0{i + 1}</div>
              <p className="mt-1 text-brand-50">{t(`money.${m}`, vars)}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="grid gap-4 sm:grid-cols-2">
        <div className="rounded-3xl bg-wood-50 p-6 ring-1 ring-wood-100">
          <Scale className="h-7 w-7 text-wood-700" aria-hidden="true" />
          <h2 className="mt-3 text-xl font-bold">{t("disputeTitle")}</h2>
          <p className="mt-2 text-sm text-ink">{t("disputeText", vars)}</p>
        </div>
        <div className="rounded-3xl bg-white p-6 ring-1 ring-line">
          <FileText className="h-7 w-7 text-brand-600" aria-hidden="true" />
          <h2 className="mt-3 text-xl font-bold">{t("actsTitle")}</h2>
          <p className="mt-2 text-sm text-ink">{t("actsText")}</p>
        </div>
      </section>

      <div className="text-center">
        <Link href="/workshops" className="btn-primary px-6 py-3 text-base">{t("cta")}</Link>
      </div>
    </div>
  );
}
