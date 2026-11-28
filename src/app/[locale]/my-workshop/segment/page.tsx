import { getTranslations, setRequestLocale } from "next-intl/server";
import { Check, ShieldCheck, X } from "lucide-react";
import { requireViewer } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { date, money } from "@/lib/format";
import { SEGMENTS, requiredGuarantee, segmentRank, segmentThresholds } from "@/lib/segments";
import type { GuaranteeTx, PlatformSettings, SegmentApplication, Workshop } from "@/lib/types";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { PhotoPicker } from "@/components/photo-picker";
import { RatingLine, SegmentBadge } from "@/components/segment";
import { Badge, Empty, PageTitle } from "@/components/ui";
import { applyForSegment, depositGuarantee } from "./actions";

export default async function SegmentPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { profile } = await requireViewer(["contractor"]);
  const t = await getTranslations("segmentPage");
  const ts = await getTranslations("segment");
  const supabase = await createClient();
  const { data } = await supabase.from("workshops").select("*").eq("owner_id", profile.id).maybeSingle();
  const w = data as Workshop | null;
  if (!w) return <Empty>{t("noWorkshop")}</Empty>;
  const [{ data: st }, { data: apps }, { data: txs }] = await Promise.all([
    supabase.from("platform_settings").select("*").maybeSingle(),
    supabase.from("segment_applications").select("*").eq("workshop_id", w.id).order("created_at", { ascending: false }),
    supabase.from("guarantee_transactions").select("*").eq("workshop_id", w.id).order("created_at", { ascending: false }).limit(30),
  ]);
  const settings = st as PlatformSettings | null;
  const applications = (apps ?? []) as SegmentApplication[];
  const ledger = (txs ?? []) as GuaranteeTx[];
  const pending = applications.find((a) => a.status === "pending");
  const higher = SEGMENTS.filter((s) => segmentRank(s) > segmentRank(w.segment));
  const needHere = requiredGuarantee(settings, w.segment);

  const reqs = (s: (typeof SEGMENTS)[number]) => {
    const th = segmentThresholds(settings, s);
    const g = requiredGuarantee(settings, s);
    return [
      ...(s === "comfort" ? [{ ok: w.status === "verified", text: t("reqVerified") }] : [
        { ok: w.completed_deals_count >= th.deals, text: t("reqDeals", { n: th.deals, have: w.completed_deals_count }) },
        { ok: Number(w.rating ?? 0) >= th.rating, text: t("reqRating", { r: th.rating.toFixed(1), have: w.rating ? Number(w.rating).toFixed(1) : "—" }) },
        { ok: segmentRank(w.segment) >= segmentRank(s), text: t("reqQualification") },
      ]),
      { ok: Number(w.guarantee_balance) >= g, text: t("reqGuarantee", { amount: money(g, locale) }) },
    ];
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageTitle sub={t("sub")} action={<SegmentBadge segment={w.segment} />}>{t("title")}</PageTitle>

      <div className="card space-y-2">
        <RatingLine w={w} locale={locale} full />
        <p className="text-sm text-muted">{t("ratingHint")}</p>
      </div>

      <ul className="grid gap-4 md:grid-cols-3">
        {SEGMENTS.map((s) => {
          const current = s === w.segment;
          return (
            <li key={s} className={`card space-y-3 ${current ? "ring-2 ring-brand-500" : ""}`}>
              <div className="flex items-center justify-between gap-2">
                <SegmentBadge segment={s} />
                {current && <Badge tone="green">{t("current")}</Badge>}
              </div>
              <p className="text-sm text-muted">{t(`about.${s}`)}</p>
              <ul className="space-y-1.5 text-sm">
                {reqs(s).map((r) => (
                  <li key={r.text} className="flex items-start gap-2">
                    {r.ok ? <Check className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" aria-label={t("met")} /> : <X className="mt-0.5 h-4 w-4 shrink-0 text-muted" aria-label={t("notMet")} />}
                    <span className={r.ok ? "" : "text-muted"}>{r.text}</span>
                  </li>
                ))}
              </ul>
            </li>
          );
        })}
      </ul>

      <section className="card space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 font-semibold"><ShieldCheck className="h-5 w-5 text-brand-600" aria-hidden="true" />{t("guaranteeTitle")}</h2>
            <p className="mt-1 max-w-xl text-sm text-muted">{t("guaranteeHint")}</p>
          </div>
          <div className="text-right">
            <div className="text-2xl font-bold tabular-nums">{money(w.guarantee_balance, locale)}</div>
            <div className={`text-xs ${Number(w.guarantee_balance) >= needHere ? "text-brand-700" : "text-wood-700"}`}>
              {t("requiredFor", { segment: ts(w.segment), amount: money(needHere, locale) })}
            </div>
          </div>
        </div>
        {settings?.guarantee_enforced && Number(w.guarantee_balance) < needHere && (
          <div className="rounded-xl bg-wood-50 p-3 text-sm text-wood-700">{t("enforcedWarning")}</div>
        )}
        <ActionForm action={depositGuarantee} className="flex flex-wrap items-end gap-2" successText={t("deposited")}>
          <label className="flex-1">
            <span className="label">{t("depositAmount")}</span>
            <input name="amount" type="number" min={1} step={1} required className="input"
              defaultValue={Math.max(needHere - Number(w.guarantee_balance), 0) || ""} />
          </label>
          <SubmitButton>{t("deposit")}</SubmitButton>
        </ActionForm>
        <p className="text-xs text-muted">{t("mockNote")}</p>
        {ledger.length > 0 && (
          <ul className="divide-y divide-line text-sm">
            {ledger.map((x) => (
              <li key={x.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>{t(`tx.${x.type}`)}{x.comment && x.type !== "deposit" ? ` · ${x.comment}` : ""}</span>
                <span className="flex items-center gap-3">
                  <span className="text-xs text-muted">{date(x.created_at, locale)}</span>
                  <span className={`font-semibold tabular-nums ${x.type === "deposit" ? "text-brand-700" : "text-red-700"}`}>
                    {x.type === "deposit" ? "+" : "−"}{money(x.amount, locale)}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {higher.length > 0 && (
        <section className="card space-y-4">
          <div>
            <h2 className="font-semibold">{t("applyTitle")}</h2>
            <p className="mt-1 text-sm text-muted">{t("applyHint")}</p>
          </div>
          {w.status !== "verified" ? (
            <p className="text-sm text-wood-700">{t("verifyFirst")}</p>
          ) : pending ? (
            <div className="rounded-xl bg-sky-50 p-3 text-sm text-sky-800">{t("pending", { segment: ts(pending.requested) })}</div>
          ) : (
            <ActionForm action={applyForSegment} className="space-y-3" successText={t("applied")}>
              <div className="grid gap-3 sm:grid-cols-3">
                <label><span className="label">{t("requested")}</span>
                  <select name="requested" className="input" defaultValue={higher[0]}>
                    {higher.map((s) => <option key={s} value={s}>{ts(s)}</option>)}
                  </select>
                </label>
                <label><span className="label">{t("staff")}</span>
                  <input name="staff_count" type="number" min={1} max={1000} required defaultValue={w.staff_count ?? ""} className="input" />
                </label>
                <label><span className="label">{t("experience")}</span>
                  <input name="years_experience" type="number" min={0} max={80} required defaultValue={w.years_experience ?? ""} className="input" />
                </label>
              </div>
              <label className="block"><span className="label">{t("materials")}</span>
                <textarea name="materials" rows={3} required minLength={10} maxLength={2000} className="input" placeholder={t("materialsPlaceholder")} />
              </label>
              <label className="block"><span className="label">{t("equipment")}</span>
                <textarea name="equipment" rows={2} maxLength={2000} className="input" placeholder={t("equipmentPlaceholder")} />
              </label>
              <div>
                <span className="label">{t("photos")}</span>
                <PhotoPicker name="documents" prefix={`${profile.id}/qualification`} max={10} label={t("addPhotos")} />
                <p className="mt-1 text-xs text-muted">{t("photosHint")}</p>
              </div>
              <SubmitButton>{t("submit")}</SubmitButton>
            </ActionForm>
          )}
          {applications.filter((a) => a.status !== "pending").length > 0 && (
            <ul className="divide-y divide-line border-t border-line text-sm">
              {applications.filter((a) => a.status !== "pending").map((a) => (
                <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span>{ts(a.requested)} · {date(a.created_at, locale)}{a.admin_comment ? ` · ${a.admin_comment}` : ""}</span>
                  <Badge tone={a.status === "approved" ? "green" : "red"}>{t(`status.${a.status}`)}</Badge>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
