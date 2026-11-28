import { getTranslations, setRequestLocale } from "next-intl/server";
import { redirect } from "@/i18n/navigation";
import { getViewer } from "@/lib/auth";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { completeOnboarding } from "./actions";

export default async function OnboardingPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const viewer = await getViewer();
  if (!viewer) redirect({ href: "/login", locale });
  const p = viewer!.profile;
  if (p.onboarded_at) redirect({ href: "/dashboard", locale });
  const t = await getTranslations("onboarding");
  const ta = await getTranslations("auth");
  const selectable = p.role === "contractor" || p.role === "customer";

  return (
    <div className="mx-auto max-w-lg">
      <div className="card">
        <h1 className="text-xl font-semibold">{t("title")}</h1>
        <p className="mb-4 mt-1 text-sm text-neutral-600">{t("intro")}</p>
        <ActionForm action={completeOnboarding} className="space-y-4">
          {selectable ? (
            <fieldset>
              <legend className="label">{ta("iAm")}</legend>
              <div className="grid grid-cols-2 gap-2">
                {(["customer", "contractor"] as const).map((r) => (
                  <label key={r} className="flex cursor-pointer items-center gap-2 rounded-lg border border-neutral-300 p-3 text-sm has-[:checked]:border-brand-500 has-[:checked]:bg-brand-50">
                    <input type="radio" name="role" value={r} defaultChecked={p.role === r} />
                    {ta(r)}
                  </label>
                ))}
              </div>
            </fieldset>
          ) : (
            <input type="hidden" name="role" value={p.role} />
          )}
          <div>
            <label className="label" htmlFor="full_name">{ta("fullName")}</label>
            <input id="full_name" name="full_name" defaultValue={p.full_name ?? ""} className="input" required />
          </div>
          <div>
            <label className="label" htmlFor="phone">{t("phone")}</label>
            <input id="phone" name="phone" type="tel" placeholder="+7 7__ ___ __ __" className="input" required />
          </div>
          <div>
            <label className="label" htmlFor="locale">{t("language")}</label>
            <select id="locale" name="locale" defaultValue={p.locale} className="input">
              <option value="ru">Русский</option>
              <option value="kk">Қазақша</option>
              <option value="en">English</option>
            </select>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="channel">{t("channel")}</label>
              <select id="channel" name="channel" className="input" defaultValue="">
                <option value="">—</option>
                {(["developer", "instagram", "referral", "search", "other"] as const).map((c) => (
                  <option key={c} value={c}>{t(`channels.${c}`)}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="residential_complex">{t("residentialComplex")}</label>
              <input id="residential_complex" name="residential_complex" className="input" />
            </div>
          </div>
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" name="consent" required className="mt-1" />
            <span>{t("consent")}</span>
          </label>
          <SubmitButton>{t("submit")}</SubmitButton>
        </ActionForm>
      </div>
    </div>
  );
}
