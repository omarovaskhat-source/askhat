"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { ShieldCheck, TriangleAlert } from "lucide-react";

function fmt(n: number, locale: string) {
  const tag = locale === "kk" ? "kk-KZ" : locale === "en" ? "en-US" : "ru-RU";
  return new Intl.NumberFormat(tag, { maximumFractionDigits: 0 }).format(Math.round(n)) + " ₸";
}

/** Shows what a customer risks with a 40% prepayment vs. a Senim safe deal. */
export function FeeCalculator({ feePercent }: { feePercent: number }) {
  const t = useTranslations("calc");
  const locale = useLocale();
  const [amount, setAmount] = useState(1500000);
  const risk = amount * 0.4;
  const fee = (amount * feePercent) / 100;

  return (
    <div className="card grid gap-5 p-5 sm:p-7 lg:grid-cols-[1fr_1.2fr] lg:items-center">
      <div>
        <p className="eyebrow">{t("eyebrow")}</p>
        <h2 className="mt-2 text-2xl font-bold">{t("title")}</h2>
        <label className="label mt-5" htmlFor="calc-amount">{t("amount")}</label>
        <input
          id="calc-amount"
          type="range"
          min={300000}
          max={5000000}
          step={50000}
          value={amount}
          onChange={(e) => setAmount(Number(e.target.value))}
          className="w-full accent-brand-600"
        />
        <div className="mt-2 text-3xl font-bold tabular-nums text-brand-700">{fmt(amount, locale)}</div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-2xl bg-red-50 p-4 ring-1 ring-red-100">
          <div className="flex items-center gap-2 text-sm font-semibold text-red-700">
            <TriangleAlert className="h-4 w-4" aria-hidden="true" /> {t("without")}
          </div>
          <div className="mt-2 text-2xl font-bold tabular-nums text-red-700">{fmt(risk, locale)}</div>
          <p className="mt-1 text-xs text-red-700/80">{t("withoutHint")}</p>
        </div>
        <div className="rounded-2xl bg-brand-50 p-4 ring-1 ring-brand-100">
          <div className="flex items-center gap-2 text-sm font-semibold text-brand-700">
            <ShieldCheck className="h-4 w-4" aria-hidden="true" /> {t("with")}
          </div>
          <div className="mt-2 text-2xl font-bold tabular-nums text-brand-700">{fmt(fee, locale)}</div>
          <p className="mt-1 text-xs text-brand-700/80">{t("withHint", { percent: feePercent })}</p>
        </div>
      </div>
    </div>
  );
}
