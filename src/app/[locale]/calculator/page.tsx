import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageTitle } from "@/components/ui";
import { KitchenCalculator } from "@/components/kitchen-calculator";

export default async function CalculatorPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("kitchenCalc");
  return (
    <div>
      <PageTitle sub={t("sub")}>{t("title")}</PageTitle>
      <KitchenCalculator />
    </div>
  );
}
