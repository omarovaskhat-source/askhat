import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { ArrowLeft } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { requireViewer } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { dateTime, money } from "@/lib/format";
import { LogoMark } from "@/components/logo";
import { PrintButton } from "@/components/print-button";
import type { Act, Deal, PlatformSettings, Stage, Workshop } from "@/lib/types";

export default async function ActPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  await requireViewer();
  const t = await getTranslations("act");
  const tb = await getTranslations("actBasis");
  const supabase = await createClient();
  const { data: actRow } = await supabase.from("acceptance_acts").select("*").eq("id", id).maybeSingle();
  if (!actRow) notFound();
  const act = actRow as Act & { deal_id: string };
  const [{ data: stage }, { data: deal }, { data: settings }] = await Promise.all([
    supabase.from("deal_stages").select("*").eq("id", act.stage_id).single(),
    supabase.from("deals").select("*, workshops(*)").eq("id", act.deal_id).single(),
    supabase.from("platform_settings").select("*").single(),
  ]);
  const s = stage as Stage;
  const d = deal as Deal & { workshops: Workshop };
  const st = settings as PlatformSettings;
  const { data: customer } = await supabase.from("profiles").select("full_name, phone").eq("id", d.customer_id!).maybeSingle();

  const row = (k: string, v: React.ReactNode) => (
    <div className="grid grid-cols-[minmax(0,14rem)_1fr] gap-4 border-b border-line py-2 text-sm last:border-0">
      <dt className="text-muted">{k}</dt>
      <dd className="font-medium">{v}</dd>
    </div>
  );

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link href={`/deals/${d.id}`} className="link inline-flex items-center gap-1 text-sm">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" /> {t("back")}
        </Link>
        <PrintButton label={t("print")} />
      </div>
      <p className="text-xs text-muted print:hidden">{t("printHint")}</p>

      <article className="rounded-2xl bg-white p-6 ring-1 ring-line sm:p-10 print:p-0 print:ring-0">
        <header className="flex items-start justify-between gap-4 border-b-2 border-brand-600 pb-4">
          <div className="flex items-center gap-2">
            <LogoMark className="h-9 w-9" />
            <div>
              <div className="text-lg font-bold">Senim</div>
              <div className="text-xs text-muted">{t("platform")}</div>
            </div>
          </div>
          <div className="text-right">
            <div className="text-xs text-muted">{t("number")}</div>
            <div className="font-mono font-semibold">{act.act_number}</div>
            <div className="text-xs text-muted">{dateTime(act.signed_at, locale)}</div>
          </div>
        </header>

        <h1 className="mt-6 text-center text-xl font-bold">{t("title")}</h1>
        <p className="mt-1 text-center text-sm text-muted">{t("subtitle", { stage: s.title })}</p>

        <dl className="mt-6">
          {row(t("deal"), d.title)}
          {row(t("customer"), `${customer?.full_name ?? "—"}${customer?.phone ? ", " + customer.phone : ""}`)}
          {row(t("contractor"), `${d.workshops.name}, ${t("bin")} ${d.workshops.bin}`)}
          {row(t("stage"), s.title)}
          {row(t("basis"), tb(act.basis))}
          {row(t("amount"), money(act.amount, locale))}
          {row(t("fee"), money(act.contractor_fee, locale))}
          {row(t("payout"), money(act.contractor_payout, locale))}
          {row(t("bank"), st?.bank_partner_name ?? "—")}
        </dl>

        {s.acceptance_criteria.length > 0 && (
          <section className="mt-6">
            <h2 className="text-sm font-semibold">{t("criteria")}</h2>
            <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm">
              {s.acceptance_criteria.map((c, i) => (
                <li key={i}>{c.item}{c.method && <span className="text-muted"> — {c.method}</span>}</li>
              ))}
            </ol>
          </section>
        )}

        <p className="mt-6 text-sm">{t("statement")}</p>

        <footer className="mt-10 grid grid-cols-2 gap-8 text-sm">
          <div>
            <div className="text-muted">{t("customer")}</div>
            <div className="mt-8 border-t border-ink pt-1 text-xs text-muted">{t("signature")}</div>
          </div>
          <div>
            <div className="text-muted">{t("contractor")}</div>
            <div className="mt-8 border-t border-ink pt-1 text-xs text-muted">{t("signature")}</div>
          </div>
        </footer>
        <p className="mt-8 text-center text-xs text-muted">{t("electronic")}</p>
      </article>
    </div>
  );
}
