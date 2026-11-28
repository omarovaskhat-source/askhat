import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { ArrowLeft } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "@/i18n/navigation";
import { requireViewer } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { date, dateTime, money } from "@/lib/format";
import { planSchedule } from "@/lib/schedule";
import { LogoMark } from "@/components/logo";
import { PrintButton } from "@/components/print-button";
import type { Deal, PlatformSettings, Stage, Workshop } from "@/lib/types";

export default async function ContractPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  await requireViewer();
  const t = await getTranslations("contract");
  const tc = await getTranslations("category");
  const supabase = await createClient();

  const { data: dealRow } = await supabase.from("deals").select("*, workshops(*)").eq("id", id).maybeSingle();
  if (!dealRow) notFound();
  const deal = dealRow as Deal & { workshops: Workshop };
  const w = deal.workshops;
  const [{ data: stagesData }, { data: settingsData }] = await Promise.all([
    supabase.from("deal_stages").select("*").eq("deal_id", id).eq("kind", "regular").order("position"),
    supabase.from("platform_settings").select("*").single(),
  ]);
  const stages = (stagesData ?? []) as Stage[];
  const st = settingsData as PlatformSettings;
  const ids = stages.map((s) => s.id);
  const { data: depsData } = ids.length ? await supabase.from("stage_dependencies").select("*").in("stage_id", ids) : { data: [] };
  const schedule = planSchedule(stages, (depsData ?? []) as { stage_id: string; depends_on_stage_id: string }[], deal.created_at);
  const people = [deal.customer_id, w.owner_id].filter(Boolean) as string[];
  const { data: peopleData } = await supabase.from("profiles").select("id, full_name, phone").in("id", people);
  const person = (uid: string | null) => (peopleData ?? []).find((p) => p.id === uid);
  const customer = person(deal.customer_id);
  const owner = person(w.owner_id);

  const paid = stages.filter((s) => Number(s.amount) > 0);
  const total = paid.reduce((a, s) => a + Number(s.amount), 0);
  const advance = paid.filter((s) => s.in_advance !== false && !s.pre_contract);
  const later = paid.filter((s) => s.in_advance === false && !s.pre_contract);
  const free = stages.filter((s) => Number(s.amount) === 0);
  const customerFee = deal.customer_fee_percent ?? st.customer_fee_percent;
  const contractorFee = deal.contractor_fee_percent ?? st.contractor_fee_percent;
  const signed = deal.customer_signed_version === deal.version && deal.contractor_signed_version === deal.version;

  const H = ({ n, children }: { n: number; children: ReactNode }) => (
    <h2 className="mt-7 mb-2 text-base font-bold">{n}. {children}</h2>
  );

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link href={`/deals/${deal.id}`} className="link inline-flex items-center gap-1 text-sm"><ArrowLeft className="h-4 w-4" aria-hidden="true" /> {t("back")}</Link>
        <PrintButton label={t("print")} />
      </div>

      <article className="rounded-2xl bg-white p-6 text-sm leading-relaxed ring-1 ring-line sm:p-10 print:p-0 print:ring-0">
        <header className="flex items-start justify-between gap-4 border-b-2 border-brand-600 pb-4">
          <div className="flex items-center gap-2">
            <LogoMark className="h-9 w-9" />
            <div><div className="text-lg font-bold">Senim</div><div className="text-xs text-muted">{t("platform")}</div></div>
          </div>
          <div className="text-right text-xs text-muted">
            <div>{t("number")} <span className="font-mono font-semibold text-ink">SNM-{deal.id.slice(0, 8).toUpperCase()}</span></div>
            <div>{t("version", { v: deal.version })}</div>
            <div>{deal.city}, {date(deal.created_at, locale)}</div>
          </div>
        </header>

        <h1 className="mt-6 text-center text-xl font-bold">{t("title")}</h1>
        {!signed && <p className="mt-2 rounded-lg bg-wood-50 p-2 text-center text-xs font-semibold text-wood-700 print:hidden">{t("draftNote")}</p>}

        <H n={1}>{t("s1")}</H>
        <p>{t("customerParty", { name: customer?.full_name ?? "—", phone: customer?.phone ?? "—" })}</p>
        <p>{t("contractorParty", { name: w.name, bin: w.bin, city: w.city, owner: owner?.full_name ?? "—" })}</p>
        <p>{t("platformParty", { bank: st.bank_partner_name })}</p>

        <H n={2}>{t("s2")}</H>
        <p>{t("subject", { title: deal.title, category: tc(deal.category), address: deal.address || "—" })}</p>
        {deal.description && <p className="mt-1 whitespace-pre-line text-muted">{deal.description}</p>}
        <p className="mt-1">{t("designIncluded")}</p>

        <H n={3}>{t("s3")}</H>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] border-collapse text-xs">
            <thead>
              <tr className="border-b border-ink text-left">
                <th className="py-1.5 pr-2">№</th><th className="pr-2">{t("colStage")}</th><th className="pr-2">{t("colDays")}</th>
                <th className="pr-2">{t("colDates")}</th><th className="pr-2 text-right">{t("colAmount")}</th><th className="pr-2">{t("colPay")}</th><th>{t("colPayout")}</th>
              </tr>
            </thead>
            <tbody>
              {stages.map((s, i) => {
                const p = schedule.plan.get(s.id);
                return (
                  <tr key={s.id} className="border-b border-line align-top">
                    <td className="py-1.5 pr-2">{i + 1}</td>
                    <td className="pr-2 font-medium">{s.title}</td>
                    <td className="pr-2">{s.duration_days ?? 7}</td>
                    <td className="pr-2">{p ? `${date(p.start.toISOString(), locale)} – ${date(p.end.toISOString(), locale)}` : "—"}</td>
                    <td className="pr-2 text-right tabular-nums">{Number(s.amount) > 0 ? money(s.amount, locale) : t("free")}</td>
                    <td className="pr-2">{Number(s.amount) === 0 ? "—" : s.in_advance !== false ? t("payAdvance") : t("payBefore")}</td>
                    <td>{Number(s.amount) === 0 ? "—" : s.payout_mode === "at_completion" ? t("payoutFinal") : t("payoutAccept")}</td>
                  </tr>
                );
              })}
              <tr className="font-bold"><td /><td className="py-1.5">{t("total")}</td><td /><td /><td className="pr-2 text-right tabular-nums">{money(total, locale)}</td><td /><td /></tr>
            </tbody>
          </table>
        </div>
        {schedule.finalDeadline && <p className="mt-2">{t("finalDeadline", { date: date(schedule.finalDeadline.toISOString(), locale) })}</p>}

        <H n={4}>{t("s4")}</H>
        <ol className="list-decimal space-y-1 pl-5">
          {free.length > 0 && <li>{t("payFree", { stages: free.map((s) => s.title).join(", ") })}</li>}
          <li>{t("payAdvanceText", { stages: advance.map((s) => s.title).join(", ") || "—", amount: money(advance.reduce((a, s) => a + Number(s.amount), 0), locale), bank: st.bank_partner_name })}</li>
          {later.length > 0 && <li>{t("payLaterText", { stages: later.map((s) => s.title).join(", ") })}</li>}
          <li>{t("payoutText", { hours: st.payout_delay_hours })}</li>
          <li>{deal.fee_waived ? t("feesWaived") : t("feesText", { customer: customerFee, contractor: contractorFee })}</li>
        </ol>

        <H n={5}>{t("s5")}</H>
        <p>{t("materialsText")}</p>

        <H n={6}>{t("s6")}</H>
        <p>{t("acceptText", { silent: st.silent_acceptance_hours })}</p>
        <ul className="mt-2 space-y-2">
          {stages.filter((s) => s.acceptance_criteria.length).map((s) => (
            <li key={s.id}>
              <div className="font-semibold">{s.title} <span className="font-normal text-muted">· {s.revision_policy === "free" ? t("revFree", { n: s.max_free_revisions, h: s.revision_window_hours }) : t("revPaid")}</span></div>
              <ul className="list-disc pl-5">
                {s.acceptance_criteria.map((c, i) => <li key={i}>{c.item}{c.method && <span className="text-muted"> — {c.method}</span>}</li>)}
              </ul>
            </li>
          ))}
        </ul>

        <H n={7}>{t("s7")}</H>
        <p>{t("disputeText", { days: st.dispute_business_days })}</p>

        <H n={8}>{t("s8")}</H>
        <p>{t("warrantyText", { months: deal.warranty_months ?? 12 })}</p>

        <H n={9}>{t("s9")}</H>
        <p className="whitespace-pre-line">{deal.special_terms || t("noSpecial")}</p>

        <H n={10}>{t("s10")}</H>
        <p>{t("signText")}</p>
        <div className="mt-6 grid gap-8 sm:grid-cols-2">
          <div>
            <div className="text-muted">{t("customer")}</div>
            <div className="font-semibold">{customer?.full_name ?? "—"}</div>
            <div className={`mt-2 text-xs ${deal.customer_signed_version === deal.version ? "text-brand-700" : "text-wood-700"}`}>
              {deal.customer_signed_version === deal.version ? t("signedAt", { at: dateTime(deal.customer_signed_at, locale), v: deal.version }) : t("notSigned")}
            </div>
          </div>
          <div>
            <div className="text-muted">{t("contractor")}</div>
            <div className="font-semibold">{w.name} ({owner?.full_name ?? "—"})</div>
            <div className={`mt-2 text-xs ${deal.contractor_signed_version === deal.version ? "text-brand-700" : "text-wood-700"}`}>
              {deal.contractor_signed_version === deal.version ? t("signedAt", { at: dateTime(deal.contractor_signed_at, locale), v: deal.version }) : t("notSigned")}
            </div>
          </div>
        </div>
      </article>
    </div>
  );
}
