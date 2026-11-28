import { getTranslations, setRequestLocale } from "next-intl/server";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { signIn, signUp } from "./actions";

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
    <div className="mx-auto max-w-md">
      <div className="card">
        <h1 className="mb-4 text-xl font-semibold">{isSignUp ? t("signUpTitle") : t("signInTitle")}</h1>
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
                    <label key={r} className="flex cursor-pointer items-center gap-2 rounded-lg border border-neutral-300 p-3 text-sm has-[:checked]:border-brand-500 has-[:checked]:bg-brand-50">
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
          <SubmitButton>{isSignUp ? t("signUp") : t("signIn")}</SubmitButton>
        </ActionForm>
        <p className="mt-4 text-sm text-neutral-600">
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
