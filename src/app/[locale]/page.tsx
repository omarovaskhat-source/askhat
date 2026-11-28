import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { createClient } from "@/lib/supabase/server";

export default async function Landing({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("landing");
  const supabase = await createClient();
  const { data: settings } = await supabase.from("platform_settings").select("*").single();

  const steps = ["step1", "step2", "step3", "step4", "step5", "step6"] as const;
  return (
    <div className="space-y-12">
      <section className="rounded-2xl bg-brand-700 px-6 py-12 text-white sm:px-10">
        <h1 className="max-w-2xl text-3xl font-bold leading-tight sm:text-4xl">{t("hero")}</h1>
        <p className="mt-4 max-w-2xl text-brand-100">{t("sub")}</p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Link href="/login?mode=signup&role=customer" className="btn bg-white text-brand-700 hover:bg-brand-50">
            {t("ctaCustomer")}
          </Link>
          <Link href="/login?mode=signup&role=contractor" className="btn border border-white/50 text-white hover:bg-white/10">
            {t("ctaContractor")}
          </Link>
        </div>
        <p className="mt-6 text-sm text-brand-100">
          {t("bankNote", { bank: settings?.bank_partner_name ?? "—" })}
        </p>
      </section>

      <section>
        <h2 className="mb-4 text-xl font-semibold">{t("howTitle")}</h2>
        <ol className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {steps.map((s, i) => (
            <li key={s} className="card">
              <div className="text-sm font-semibold text-brand-600">{i + 1}</div>
              <div className="mt-1 text-sm">{t(s)}</div>
            </li>
          ))}
        </ol>
      </section>

      <section className="grid gap-4 sm:grid-cols-3">
        <div className="card">
          <div className="text-sm text-neutral-500">{t("feeCustomer")}</div>
          <div className="text-2xl font-semibold">{settings?.customer_fee_percent ?? 2}%</div>
        </div>
        <div className="card">
          <div className="text-sm text-neutral-500">{t("feeContractor")}</div>
          <div className="text-2xl font-semibold">{settings?.contractor_fee_percent ?? 3}%</div>
        </div>
        <div className="card">
          <div className="text-sm text-neutral-500">{t("promo")}</div>
          <div className="text-2xl font-semibold">{settings?.free_deals_limit ?? 100}</div>
        </div>
      </section>
    </div>
  );
}
