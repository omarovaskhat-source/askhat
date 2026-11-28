import { getTranslations } from "next-intl/server";
import { Landmark } from "lucide-react";
import { LogoMark } from "./logo";
import { Link } from "@/i18n/navigation";

export async function Footer() {
  const t = await getTranslations("footer");
  return (
    <footer className="hidden print:hidden border-t border-line bg-white md:block">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-8 gap-y-3 px-4 py-8 text-sm text-muted">
        <span className="inline-flex items-center gap-2 font-semibold text-ink">
          <LogoMark className="h-6 w-6" /> Senim
        </span>
        <span>{t("tagline")}</span>
        <span className="inline-flex items-center gap-1.5">
          <Landmark className="h-4 w-4 text-brand-600" aria-hidden="true" />
          {t("bank")}
        </span>
        <Link href="/trust" className="hover:text-brand-700">{t("trustLink")}</Link>
        <Link href="/calculator" className="hover:text-brand-700">{t("calcLink")}</Link>
        <span className="ml-auto">© 2026 Senim · {t("city")}</span>
      </div>
    </footer>
  );
}
