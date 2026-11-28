import { getTranslations, setRequestLocale } from "next-intl/server";

export default async function BlockedPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("common");
  return <div className="card mx-auto max-w-md text-center">{t("blocked")}</div>;
}
