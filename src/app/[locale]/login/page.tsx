import { getTranslations, setRequestLocale } from "next-intl/server";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { signIn, signUp } from "./actions";
import { ShieldCheck } from "lucide-react";

export default async function LoginPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ mode?: string; role?: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { mode, role } = await searchParams;
  const t = await getTranslations("auth");
  const isSignUp = mode === "signup";

  return (
    <div className="mx-auto grid max-w-5xl items-center gap-10 lg:grid-cols-2">
      <div>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/hero-kitchen.webp"
          alt={t("photoAlt")}
          width={800}
          height={401}
          className="aspect-[2/1] w-full rounded-3xl object-cover shadow-(--shadow-soft) ring-1 ring-line lg:aspect-[4/3]"
        />
        <p className="mt-4 flex items-center gap-2 text-sm text-muted">
          <ShieldCheck className="h-4 w-4 text-brand-600" aria-hidden="true" /> {t("sideNote")}
        </p>
      </div>
      <div className="card mx-auto w-full max-w-md p-6 sm:p-8">
        <h1 className="mb-6 text-2xl font-bold">{isSignUp ? t("signUpTitle") : t("signInTitle")}</h1>
        <ActionForm action={isSignUp ? signUp : signIn} className="space-y-4" successText={t("checkEmail")}>
          {isSignUp && (
            <>
              <div>
                <label className="label" htmlFor="full_name">{t("fullName")}</label>
                <input id="full_name" name="full_name" className="input" required />
              </div>
              <fieldset>
                <legend className="label">{t("iAm")}</legend>
                <div className="grid grid-cols-2 gap-2">
                  {(["customer", "contractor"] as const).map((r) => (
                    <label key={r} className="flex cursor-pointer items-center gap-2 rounded-lg border border-line p-3 text-sm has-[:checked]:border-brand-500 has-[:checked]:bg-brand-50">
                      <input type="radio" name="role" value={r} defaultChecked={(role ?? "customer") === r} />
                      {t(r)}
                    </label>
                  ))}
                </div>
              </fieldset>
            </>
          )}
          <div>
            <label className="label" htmlFor="email">{t("email")}</label>
            <input id="email" name="email" type="email" autoComplete="email" className="input" required />
          </div>
          <div>
            <label className="label" htmlFor="password">{t("password")}</label>
            <input id="password" name="password" type="password" minLength={8} autoComplete={isSignUp ? "new-password" : "current-password"} className="input" required />
          </div>
          <div className="[&>button]:w-full"><SubmitButton>{isSignUp ? t("signUp") : t("signIn")}</SubmitButton></div>
        </ActionForm>
        <p className="mt-4 text-sm text-muted">
          {isSignUp ? (
            <a className="link" href={`/${locale}/login`}>{t("haveAccount")}</a>
          ) : (
            <a className="link" href={`/${locale}/login?mode=signup`}>{t("noAccount")}</a>
          )}
        </p>
      </div>
    </div>
  );
}
