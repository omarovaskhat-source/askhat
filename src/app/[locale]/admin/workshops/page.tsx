import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { requireViewer } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, PageTitle } from "@/components/ui";
import type { SegmentApplication, Workshop } from "@/lib/types";
import { addCheck, decideSegment, setWorkshopStatus, spendGuarantee } from "../actions";
import { RatingLine, SegmentBadge } from "@/components/segment";
import { money } from "@/lib/format";

export default async function AdminWorkshops({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  await requireViewer(["admin"]);
  const t = await getTranslations("admin");
  const tw = await getTranslations("workshops");
  const tv = await getTranslations("verification");
  const supabase = await createClient();
  const { data } = await supabase.from("workshops").select("*").order("created_at", { ascending: false });
  const { data: checks } = await supabase.from("verification_checks").select("*");
  const items = (data ?? []) as Workshop[];
  const ts = await getTranslations("segment");
  const tp = await getTranslations("segmentPage");
  const [{ data: apps }, { data: deals }] = await Promise.all([
    supabase.from("segment_applications").select("*").eq("status", "pending"),
    supabase.from("deals").select("id, title, workshop_id, status").order("created_at", { ascending: false }),
  ]);
  const pending = (apps ?? []) as SegmentApplication[];
  const gapsFor = async (a: SegmentApplication) =>
    ((await supabase.rpc("segment_gaps", { p_workshop: a.workshop_id, p_segment: a.requested })).data ?? []) as string[];
  const appGaps = new Map(await Promise.all(pending.map(async (a) => [a.id, await gapsFor(a)] as const)));
  const photo = (p: string) => supabase.storage.from("public-media").getPublicUrl(p).data.publicUrl;

  return (
    <div>
      <PageTitle>{t("workshops")}</PageTitle>
      {pending.length > 0 && <p className="mb-3 text-sm font-medium text-wood-700">{t("seg.pendingCount", { n: pending.length })}</p>}
      <ul className="space-y-3">
        {[...items].sort((a, b) => Number(pending.some((p) => p.workshop_id === b.id)) - Number(pending.some((p) => p.workshop_id === a.id))).map((w) => {
          const app = pending.find((p) => p.workshop_id === w.id);
          const g = app ? appGaps.get(app.id) ?? [] : [];
          return (
          <li key={w.id} className="card space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <Link href={`/workshops/${w.id}`} className="font-semibold hover:underline">{w.name}</Link>
                <div className="text-xs text-muted">{t("binLabel")}: {w.bin} · {w.city}</div>
                <div className="mt-1 flex flex-wrap items-center gap-2"><SegmentBadge segment={w.segment} /><RatingLine w={w} locale={locale} full /></div>
              </div>
              <Badge tone={w.status === "verified" ? "green" : w.status === "pending" ? "amber" : "red"}>{tw(`status.${w.status}`)}</Badge>
            </div>
            <div className="flex flex-wrap gap-2 text-xs">
              {(checks ?? []).filter((c) => c.workshop_id === w.id).map((c) => (
                <Badge key={c.id} tone={c.result === "passed" ? "green" : c.result === "warning" ? "amber" : "red"}>
                  {tv(`types.${c.check_type}`)}: {tv(`results.${c.result}`)}
                </Badge>
              ))}
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              <ActionForm action={addCheck} className="flex flex-wrap gap-2">
                <input type="hidden" name="workshop_id" value={w.id} />
                <select name="check_type" className="input w-auto">
                  {(["bin", "tax_debt", "court_cases", "other"] as const).map((c) => <option key={c} value={c}>{tv(`types.${c}`)}</option>)}
                </select>
                <select name="result" className="input w-auto">
                  {(["passed", "warning", "failed"] as const).map((c) => <option key={c} value={c}>{tv(`results.${c}`)}</option>)}
                </select>
                <input name="source" className="input w-40" placeholder={t("source")} />
                <SubmitButton variant="secondary">{t("addCheck")}</SubmitButton>
              </ActionForm>
              <ActionForm action={setWorkshopStatus} className="flex flex-wrap gap-2">
                <input type="hidden" name="workshop_id" value={w.id} />
                <select name="status" defaultValue={w.status} className="input w-auto">
                  {(["pending", "verified", "suspended", "excluded"] as const).map((st) => <option key={st} value={st}>{tw(`status.${st}`)}</option>)}
                </select>
                <input name="comment" className="input w-40" placeholder={t("comment")} />
                <SubmitButton>{t("apply")}</SubmitButton>
              </ActionForm>
            </div>
            {app && (
              <div className="space-y-2 rounded-xl bg-sky-50 p-3 text-sm">
                <div className="font-semibold">{t("seg.application", { segment: ts(app.requested) })}</div>
                <div>{tp("staff")}: {app.staff_count} · {tp("experience")}: {app.years_experience}</div>
                <div><span className="text-muted">{tp("materials")}:</span> {app.materials}</div>
                {app.equipment && <div><span className="text-muted">{tp("equipment")}:</span> {app.equipment}</div>}
                {app.documents.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {app.documents.map((d) => (
                      <a key={d} href={photo(d)} target="_blank" rel="noreferrer" className="block h-16 w-16 overflow-hidden rounded-lg ring-1 ring-line">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={photo(d)} alt="" className="h-full w-full object-cover" />
                      </a>
                    ))}
                  </div>
                )}
                <div className={g.length ? "text-wood-700" : "text-brand-700"}>
                  {g.length ? t("seg.gaps", { list: g.map((x) => t(`seg.gap.${x}`)).join(", ") }) : t("seg.noGaps")}
                </div>
                <ActionForm action={decideSegment} className="flex flex-wrap gap-2">
                  <input type="hidden" name="application_id" value={app.id} />
                  <input name="comment" className="input w-56" placeholder={t("comment")} />
                  <select name="decision" className="input w-auto" defaultValue={g.length ? "reject" : "approve"}>
                    <option value="approve">{t("seg.approve")}</option>
                    <option value="reject">{t("seg.reject")}</option>
                  </select>
                  <SubmitButton>{t("apply")}</SubmitButton>
                </ActionForm>
              </div>
            )}
            <details className="rounded-xl ring-1 ring-line">
              <summary className="cursor-pointer px-3 py-2 text-sm font-medium">
                {t("seg.useGuarantee")} · {money(w.guarantee_balance, locale)}
              </summary>
              <ActionForm action={spendGuarantee} className="grid gap-2 p-3 sm:grid-cols-2" successText={t("saved")}>
                <input type="hidden" name="workshop_id" value={w.id} />
                <select name="type" className="input">
                  {(["compensation", "completion", "withdrawal"] as const).map((x) => <option key={x} value={x}>{tp(`tx.${x}`)}</option>)}
                </select>
                <select name="deal_id" className="input" defaultValue="">
                  <option value="">{t("seg.noDeal")}</option>
                  {(deals ?? []).filter((d) => d.workshop_id === w.id).map((d) => <option key={d.id} value={d.id}>{d.title}</option>)}
                </select>
                <input name="amount" type="number" min={1} step={1} max={Number(w.guarantee_balance) || undefined} required className="input" placeholder={t("seg.amount")} />
                <input name="comment" required minLength={5} className="input" placeholder={t("seg.reason")} />
                <div className="sm:col-span-2">
                  <SubmitButton variant="danger" confirm={t("seg.confirm")}>{t("seg.useGuarantee")}</SubmitButton>
                </div>
              </ActionForm>
            </details>
          </li>
          );
        })}
      </ul>
    </div>
  );
}
