"use client";

import { useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { ArrowRight, Info } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { COUNTERTOPS, FACADES, LAYOUTS, estimateKitchen, type Countertop, type Facade, type Layout } from "@/lib/kitchen-estimate";

const fmt = (n: number, locale: string) =>
  new Intl.NumberFormat(locale === "kk" ? "kk-KZ" : locale === "en" ? "en-US" : "ru-RU", { maximumFractionDigits: 0 }).format(n) + " ₸";

function Choice<T extends string>({ name, value, options, label, onChange }: { name: string; value: T; options: readonly T[]; label: (o: T) => string; onChange: (v: T) => void }) {
  return (
    <div className="flex flex-wrap gap-2" role="radiogroup">
      {options.map((o) => (
        <label key={o} className={`cursor-pointer rounded-xl px-3.5 py-2 text-sm font-medium ring-1 transition ${value === o ? "bg-brand-600 text-white ring-brand-600" : "bg-white text-ink ring-line hover:ring-brand-200"}`}>
          <input type="radio" name={name} value={o} checked={value === o} onChange={() => onChange(o)} className="sr-only" />
          {label(o)}
        </label>
      ))}
    </div>
  );
}

export function KitchenCalculator() {
  const t = useTranslations("kitchenCalc");
  const locale = useLocale();
  const [length, setLength] = useState(3.2);
  const [layout, setLayout] = useState<Layout>("corner");
  const [facade, setFacade] = useState<Facade>("mdf_film");
  const [countertop, setCountertop] = useState<Countertop>("stone");
  const [toCeiling, setToCeiling] = useState(false);
  const [premium, setPremium] = useState(false);
  const [install, setInstall] = useState(true);
  const est = useMemo(
    () => estimateKitchen({ length, layout, facade, countertop, toCeiling, premiumHardware: premium, install }),
    [length, layout, facade, countertop, toCeiling, premium, install],
  );

  return (
    <div className="grid gap-6 lg:grid-cols-[1.3fr_1fr]">
      <div className="card space-y-6 p-5 sm:p-7">
        <div>
          <label className="label" htmlFor="len">{t("length")}: <b className="tabular-nums">{length.toFixed(1)} м</b></label>
          <input id="len" type="range" min={1.5} max={8} step={0.1} value={length} onChange={(e) => setLength(Number(e.target.value))} className="w-full accent-brand-600" />
        </div>
        <fieldset><legend className="label">{t("layout")}</legend>
          <Choice name="layout" value={layout} options={Object.keys(LAYOUTS) as Layout[]} label={(o) => t(`layouts.${o}`)} onChange={setLayout} />
        </fieldset>
        <fieldset><legend className="label">{t("facade")}</legend>
          <Choice name="facade" value={facade} options={Object.keys(FACADES) as Facade[]} label={(o) => t(`facades.${o}`)} onChange={setFacade} />
        </fieldset>
        <fieldset><legend className="label">{t("countertop")}</legend>
          <Choice name="top" value={countertop} options={Object.keys(COUNTERTOPS) as Countertop[]} label={(o) => t(`tops.${o}`)} onChange={setCountertop} />
        </fieldset>
        <div className="flex flex-wrap gap-x-6 gap-y-3 text-sm">
          {[
            [toCeiling, setToCeiling, "toCeiling"],
            [premium, setPremium, "premium"],
            [install, setInstall, "install"],
          ].map(([v, set, k]) => (
            <label key={k as string} className="flex items-center gap-2">
              <input type="checkbox" checked={v as boolean} onChange={(e) => (set as (b: boolean) => void)(e.target.checked)} className="h-4 w-4 accent-brand-600" />
              {t(k as string)}
            </label>
          ))}
        </div>
      </div>

      <aside className="h-fit space-y-4 rounded-3xl bg-brand-700 p-6 text-white lg:sticky lg:top-24">
        <div className="text-sm text-brand-200">{t("result")}</div>
        <div className="text-3xl font-bold tabular-nums">{fmt(est.low, locale)} — {fmt(est.high, locale)}</div>
        <dl className="space-y-1 text-sm text-brand-50">
          <div className="flex justify-between"><dt>{t("cabinets")}</dt><dd className="tabular-nums">{fmt(est.cabinets, locale)}</dd></div>
          <div className="flex justify-between"><dt>{t("countertop")}</dt><dd className="tabular-nums">{fmt(est.top, locale)}</dd></div>
          {install && <div className="flex justify-between"><dt>{t("install")}</dt><dd className="tabular-nums">{fmt(est.install, locale)}</dd></div>}
        </dl>
        <p className="flex gap-2 rounded-xl bg-white/10 p-3 text-xs text-brand-50">
          <Info className="h-4 w-4 shrink-0" aria-hidden="true" /> {t("disclaimer")}
        </p>
        <Link href="/workshops?category=kitchen" className="btn w-full bg-white text-brand-700 hover:bg-brand-50">
          {t("cta")} <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      </aside>
    </div>
  );
}
