import { getTranslations, setRequestLocale } from "next-intl/server";
import {
  ArrowRight, BadgeCheck, Building2, CircleCheck, Clock, Hammer, Landmark, Package, PenTool, Ruler, ShieldCheck, Star, Truck, Scale,
} from "lucide-react";
import { Link } from "@/i18n/navigation";
import { createClient } from "@/lib/supabase/server";
import { FeeCalculator } from "@/components/fee-calculator";

export default async function Landing({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("landing");
  const supabase = await createClient();
  const { data: settings } = await supabase.from("platform_settings").select("*").single();
  const { count: workshops } = await supabase.from("workshops").select("id", { count: "exact", head: true }).eq("status", "verified");
  const bank = settings?.bank_partner_name ?? "—";

  const stages = [
    { icon: Ruler, key: "stMeasure" },
    { icon: PenTool, key: "stDesign" },
    { icon: Package, key: "stMaterials" },
    { icon: Hammer, key: "stProduction" },
    { icon: Truck, key: "stDelivery" },
  ] as const;
  const faq = ["q1", "q2", "q3", "q4"] as const;

  return (
    <div className="space-y-16 sm:space-y-24">
      {/* hero */}
      <section className="grid items-center gap-10 pt-2 lg:grid-cols-[1.05fr_1fr]">
        <div>
          <span className="inline-flex items-center gap-2 rounded-full bg-brand-50 px-3 py-1 text-xs font-semibold text-brand-700 ring-1 ring-brand-100">
            <ShieldCheck className="h-4 w-4" aria-hidden="true" /> {t("badge")}
          </span>
          <h1 className="mt-5 text-4xl leading-[1.08] font-bold tracking-tight sm:text-5xl">{t("hero")}</h1>
          <p className="mt-5 max-w-xl text-lg text-muted">{t("sub")}</p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link href="/login?mode=signup&role=customer" className="btn-primary px-5 py-3 text-base">
              {t("ctaCustomer")} <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
            <Link href="/login?mode=signup&role=contractor" className="btn-secondary px-5 py-3 text-base">
              {t("ctaContractor")}
            </Link>
          </div>
        </div>
        <div className="relative">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/hero-kitchen.webp"
            alt={t("heroAlt")}
            width={800}
            height={401}
            fetchPriority="high"
            className="aspect-[4/3] w-full rounded-3xl object-cover shadow-(--shadow-soft) ring-1 ring-line sm:aspect-[2/1] lg:aspect-[4/3]"
          />
          <div className="absolute top-4 right-4 hidden items-center gap-2 rounded-2xl bg-white px-3 py-2 text-sm font-semibold shadow-(--shadow-soft) ring-1 ring-line sm:flex">
            <Landmark className="h-4 w-4 text-brand-600" aria-hidden="true" /> {t("floatBank")}
          </div>
        </div>
      </section>

      {/* trust strip */}
      <section className="grid gap-3 sm:grid-cols-3">
        {[
          { icon: Landmark, title: t("trust1"), sub: bank },
          { icon: BadgeCheck, title: t("trust2"), sub: t("trust2sub", { count: workshops ?? 0 }) },
          { icon: Clock, title: t("trust3"), sub: t("trust3sub") },
        ].map((x) => (
          <div key={x.title} className="flex items-center gap-4 rounded-2xl bg-white p-4 ring-1 ring-line">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-wood-50 text-wood-700">
              <x.icon className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <div className="font-semibold">{x.title}</div>
              <div className="text-sm text-muted">{x.sub}</div>
            </div>
          </div>
        ))}
      </section>

      {/* developer partners */}
      <section className="flex flex-col gap-4 rounded-3xl bg-white p-6 ring-1 ring-line sm:flex-row sm:items-center sm:justify-between sm:p-8">
        <div className="flex items-start gap-4">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700">
            <Building2 className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <h2 className="text-lg font-bold">{t("partnersTitle")}</h2>
            <p className="mt-1 max-w-xl text-sm text-muted">{t("partnersSub")}</p>
          </div>
        </div>
        <ul className="flex flex-wrap gap-3" aria-label={t("partnersTitle")}>
          {["BI Group", "Bazis-A"].map((name) => (
            <li key={name} className="rounded-2xl bg-paper px-6 py-3 text-lg font-extrabold tracking-tight text-ink ring-1 ring-line">{name}</li>
          ))}
        </ul>
      </section>

      {/* how it works */}
      <section>
        <p className="eyebrow">{t("howEyebrow")}</p>
        <h2 className="mt-2 text-3xl font-bold">{t("howTitle")}</h2>
        <p className="mt-2 max-w-2xl text-muted">{t("howSub")}</p>
        <ol className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {stages.map((s, i) => (
            <li key={s.key} className="relative rounded-2xl bg-white p-5 ring-1 ring-line">
              <div className="flex items-center justify-between">
                <span className="grid h-11 w-11 place-items-center rounded-xl bg-brand-600 text-white">
                  <s.icon className="h-5 w-5" aria-hidden="true" />
                </span>
                <span className="text-sm font-semibold text-muted tabular-nums">0{i + 1}</span>
              </div>
              <div className="mt-4 font-semibold">{t(`${s.key}.title`)}</div>
              <p className="mt-1 text-sm text-muted">{t(`${s.key}.text`)}</p>
            </li>
          ))}
        </ol>
      </section>

      {/* calculator */}
      <FeeCalculator feePercent={Number(settings?.customer_fee_percent ?? 2)} />
      <div className="-mt-8 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-wood-50 p-4 ring-1 ring-wood-100 sm:-mt-16">
        <span className="font-semibold">{t("kitchenCalcCta")}</span>
        <Link href="/calculator" className="btn-wood">{t("kitchenCalcBtn")} <ArrowRight className="h-4 w-4" aria-hidden="true" /></Link>
      </div>

      {/* audiences */}
      <section className="grid gap-4 lg:grid-cols-2">
        {(["forCustomers", "forWorkshops"] as const).map((k) => (
          <div key={k} className={`rounded-3xl p-6 sm:p-8 ${k === "forCustomers" ? "bg-brand-700 text-white" : "bg-wood-50 ring-1 ring-wood-100"}`}>
            <h3 className="text-2xl font-bold">{t(`${k}.title`)}</h3>
            <ul className="mt-5 space-y-3">
              {(["p1", "p2", "p3"] as const).map((p) => (
                <li key={p} className="flex gap-3">
                  <CircleCheck className={`mt-0.5 h-5 w-5 shrink-0 ${k === "forCustomers" ? "text-brand-200" : "text-wood-500"}`} aria-hidden="true" />
                  <span className={k === "forCustomers" ? "text-brand-50" : "text-ink"}>{t(`${k}.${p}`)}</span>
                </li>
              ))}
            </ul>
            <Link
              href={`/login?mode=signup&role=${k === "forCustomers" ? "customer" : "contractor"}`}
              className={`mt-6 ${k === "forCustomers" ? "btn bg-white text-brand-700 hover:bg-brand-50" : "btn-wood"}`}
            >
              {t(`${k}.cta`)} <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
        ))}
      </section>

      {/* disputes / expert */}
      <section className="grid items-center gap-6 rounded-3xl bg-white p-6 ring-1 ring-line sm:p-8 lg:grid-cols-[auto_1fr]">
        <span className="grid h-16 w-16 place-items-center rounded-2xl bg-wood-50 text-wood-700">
          <Scale className="h-8 w-8" aria-hidden="true" />
        </span>
        <div>
          <h2 className="text-2xl font-bold">{t("expertTitle")}</h2>
          <p className="mt-2 max-w-3xl text-muted">{t("expertText")}</p>
          <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
            <span className="inline-flex items-center gap-1 text-wood-700"><Star className="h-4 w-4 fill-current" aria-hidden="true" /> {t("ratingNote")}</span>
            <Link href="/trust" className="link">{t("trustLink")}</Link>
          </div>
        </div>
      </section>

      {/* faq */}
      <section className="mx-auto max-w-3xl">
        <h2 className="text-center text-3xl font-bold">{t("faqTitle")}</h2>
        <div className="mt-8 space-y-3">
          {faq.map((q) => (
            <details key={q} className="group rounded-2xl bg-white p-5 ring-1 ring-line open:ring-brand-200">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-semibold">
                {t(`faq.${q}`)}
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-brand-50 text-brand-700 transition group-open:rotate-45">+</span>
              </summary>
              <p className="mt-3 text-muted">{t(`faq.a${q.slice(1)}`, { bank, fee: settings?.customer_fee_percent ?? 2, free: settings?.free_deals_limit ?? 100 })}</p>
            </details>
          ))}
        </div>
      </section>
    </div>
  );
}
