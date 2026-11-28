import { getTranslations } from "next-intl/server";
import { dateTime, date, money } from "@/lib/format";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { UploadButton } from "@/components/upload-button";
import { Badge, stageTone } from "@/components/ui";
import { Gallery } from "@/components/gallery";
import { Link } from "@/i18n/navigation";
import { CircleCheck, FileText, Hammer, Hourglass, Package, PenTool, Plus, Ruler, Scale, Truck } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { CalendarDays } from "lucide-react";
import type { StagePlan } from "@/lib/schedule";

const STAGE_ICON: Record<string, LucideIcon> = { measure: Ruler, design: PenTool, materials: Package, production: Hammer, delivery: Truck };
const IMAGE_RE = /\.(jpe?g|png|webp|gif|heic|avif)$/i;
import type { Act, Attachment, Deal, Dispute, PlatformSettings, Profile, Stage } from "@/lib/types";
import {
  acceptStage, addAttachment, approveExtra, fundStage, fundExtra, openDispute, rejectExtra, requestRevision,
  resolveDispute, startStage, submitStage,
} from "./actions";

const HOUR = 3600_000;

export async function StageCard({
  deal, stage: s, stages, deps, attachments, urls, dispute, acts, settings, me, isCustomer, isContractor, locale, expertName, plan, heldPayout,
}: {
  deal: Deal;
  stage: Stage;
  stages: Stage[];
  deps: { stage_id: string; depends_on_stage_id: string }[];
  attachments: Attachment[];
  urls: Map<string | null, string | null>;
  dispute: Dispute | null;
  acts: Act[];
  settings: PlatformSettings;
  me: Profile;
  isCustomer: boolean;
  isContractor: boolean;
  locale: string;
  expertName: string;
  plan: StagePlan | null;
  heldPayout: boolean;
}) {
  const t = await getTranslations("stage");
  const tss = await getTranslations("stageStatus");
  const tr = await getTranslations("resolution");
  const preContractLive = !!s.pre_contract && (deal.status === "draft" || deal.status === "pending_signature") && !!deal.customer_id;
  const active = deal.status === "active" || preContractLive;
  const now = Date.now();

  const myDeps = deps.filter((d) => d.stage_id === s.id).map((d) => stages.find((x) => x.id === d.depends_on_stage_id));
  const depsReady = myDeps.every((d) => d?.closed_at);
  const submittedAt = s.submitted_at ? new Date(s.submitted_at).getTime() : null;
  const revisionEnds = submittedAt ? submittedAt + s.revision_window_hours * HOUR : null;
  const canRevise =
    s.revision_policy === "free" && revisionEnds !== null && now < revisionEnds && s.revision_count < s.max_free_revisions;
  const autoAt =
    submittedAt === null
      ? null
      : s.is_critical
        ? submittedAt + settings.silent_acceptance_hours * HOUR
        : s.auto_accept_after_hours
          ? submittedAt + s.auto_accept_after_hours * HOUR
          : null;
  const openDisputeRow = dispute && dispute.status !== "resolved" ? dispute : null;
  const canResolve = openDisputeRow && (openDisputeRow.expert_id === me.id || me.role === "admin");
  const canAddEvidence =
    s.status === "disputed" && !s.closed_at && (isCustomer || isContractor || openDisputeRow?.expert_id === me.id);
  const hidden = (
    <>
      <input type="hidden" name="deal_id" value={deal.id} />
      <input type="hidden" name="stage_id" value={s.id} />
    </>
  );

  const Icon = s.kind === "extra" ? Plus : (s.template_code && STAGE_ICON[s.template_code]) || Hourglass;
  const iconTone =
    s.status === "accepted" ? "bg-brand-600 text-white"
    : s.status === "disputed" ? "bg-red-100 text-red-700"
    : s.status === "submitted" ? "bg-wood-100 text-wood-700"
    : s.status === "in_progress" ? "bg-sky-100 text-sky-800"
    : "bg-paper text-muted ring-1 ring-line";
  const images = attachments.filter((a) => IMAGE_RE.test(a.storage_path) && urls.get(a.storage_path));
  const docs = attachments.filter((a) => !images.includes(a));

  return (
    <article className="relative grid grid-cols-[auto_1fr] gap-x-4">
      <div className="flex flex-col items-center">
        <span className={`grid h-11 w-11 place-items-center rounded-2xl ${iconTone}`}>
          {s.status === "accepted" ? <CircleCheck className="h-5 w-5" aria-hidden="true" /> : s.status === "disputed" ? <Scale className="h-5 w-5" aria-hidden="true" /> : <Icon className="h-5 w-5" aria-hidden="true" />}
        </span>
        <span className="mt-2 w-0.5 flex-1 rounded bg-line" aria-hidden="true" />
      </div>
    <div className="card mb-4 min-w-0 space-y-3">
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="text-xs text-muted">
            {s.kind === "extra" ? t("extra") : `${t("stage")} ${s.position}`}
            {s.due_date && ` · ${t("due")} ${date(s.due_date, locale)}`}
          </div>
          <h3 className="font-semibold">{s.title}</h3>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-semibold">{money(s.amount, locale)}</span>
          <Badge tone={stageTone[s.status]}>
            {s.closed_at && s.status === "disputed" ? t("closedByExpert") : tss(s.status)}
          </Badge>
        </div>
      </header>

      <div className="flex flex-wrap gap-2 text-xs">
        <Badge tone={s.is_critical ? "violet" : "neutral"}>{s.is_critical ? t("critical") : t("nonCritical")}</Badge>
        <Badge>
          {s.revision_policy === "free"
            ? t("freeRevisions", { used: s.revision_count, max: s.max_free_revisions, hours: s.revision_window_hours })
            : t("paidOnly")}
        </Badge>
        {s.auto_accept_after_hours && <Badge>{t("autoAccept", { hours: s.auto_accept_after_hours })}</Badge>}
        {s.payout_on_submit && <Badge tone="green">{t("payoutOnSubmit")}</Badge>}
        {s.pre_contract && <Badge tone="green">{Number(s.amount) > 0 ? t("paidBeforeContract") : t("freeBeforeContract")}</Badge>}
        {s.payout_mode === "at_completion" && <Badge tone="amber">{t("payoutAtCompletion")}</Badge>}
        {!s.pre_contract && s.kind === "regular" && s.in_advance === false && <Badge tone="amber">{t("paidBeforeStart")}</Badge>}
        {s.auto_accepted && <Badge tone="amber">{t("autoAccepted")}</Badge>}
      </div>

      {plan && (
        <div className={`flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl px-3 py-2 text-sm ring-1 ${
          plan.done ? "bg-brand-50 text-brand-700 ring-brand-100" : plan.overdue ? "bg-red-50 text-red-700 ring-red-200" : "bg-paper text-ink ring-line"
        }`}>
          <span className="inline-flex items-center gap-1.5 font-semibold"><CalendarDays className="h-4 w-4" aria-hidden="true" />
            {date(plan.start.toISOString(), locale)} — {date(plan.end.toISOString(), locale)}
          </span>
          <span>{t("duration", { n: plan.durationDays })}</span>
          <span className="font-medium">
            {plan.done ? t("doneOn", { date: date(s.closed_at, locale) }) : plan.overdue ? t("overdue", { n: -plan.daysLeft }) : t("left", { n: plan.daysLeft })}
          </span>
        </div>
      )}
      {s.description && <p className="whitespace-pre-line text-sm text-ink">{s.description}</p>}
      {myDeps.length > 0 && (
        <p className="text-xs text-muted">
          {t("dependsOn")}: {myDeps.map((d) => d?.title).join(", ")}
        </p>
      )}
      {s.acceptance_criteria.length > 0 && (
        <div>
          <div className="text-xs font-medium uppercase text-muted">{t("criteria")}</div>
          <ul className="mt-1 list-disc pl-5 text-sm">
            {s.acceptance_criteria.map((c, i) => (
              <li key={i}>
                {c.item}
                {c.method && <span className="text-muted"> — {c.method}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}

      {images.length > 0 && (
        <Gallery size="sm" items={images.map((a) => ({ src: urls.get(a.storage_path)!, alt: s.title }))} />
      )}
      {docs.length > 0 && (
        <ul className="flex flex-wrap gap-2 text-xs">
          {docs.map((a) => (
            <li key={a.id}>
              <a className="inline-flex items-center gap-1.5 rounded-lg bg-paper px-2.5 py-1.5 font-medium text-ink ring-1 ring-line hover:ring-brand-200" href={urls.get(a.storage_path) ?? "#"} target="_blank" rel="noreferrer">
                <FileText className="h-3.5 w-3.5 text-brand-600" aria-hidden="true" /> {a.storage_path.split("/").pop()?.slice(37)}
              </a>
            </li>
          ))}
        </ul>
      )}

      {acts.map((a) => (
        <Link key={a.id} href={`/acts/${a.id}`} className="flex items-center justify-between gap-3 rounded-xl bg-brand-50 p-2.5 text-xs text-brand-700 ring-1 ring-brand-100 hover:ring-brand-200">
          <span>
            {t("act", {
              number: a.act_number,
              at: dateTime(a.signed_at, locale),
              payout: money(a.contractor_payout, locale),
              fee: money(a.contractor_fee, locale),
            })}
          </span>
          {heldPayout && <span className="text-wood-700">{t("heldNote")}</span>}
          <span className="inline-flex shrink-0 items-center gap-1 font-semibold"><FileText className="h-3.5 w-3.5" aria-hidden="true" />{t("openAct")}</span>
        </Link>
      ))}

      {s.status === "submitted" && autoAt && (
        <p className="text-xs text-amber-700">
          {s.is_critical
            ? t("escalatesAt", { at: dateTime(new Date(autoAt).toISOString(), locale) })
            : t("autoAcceptAt", { at: dateTime(new Date(autoAt).toISOString(), locale) })}
        </p>
      )}

      {dispute && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm">
          <div className="font-medium">
            {dispute.kind === "silent_acceptance" ? t("silentReview") : t("dispute")} · {expertName}
          </div>
          <p className="mt-1">{dispute.reason}</p>
          {dispute.due_at && dispute.status !== "resolved" && (
            <p className="mt-1 text-xs">{t("expertDue", { at: dateTime(dispute.due_at, locale) })}</p>
          )}
          {dispute.status === "resolved" && (
            <p className="mt-1">
              <b>{dispute.resolution && tr(dispute.resolution)}</b>
              {dispute.contractor_share_percent != null && ` (${dispute.contractor_share_percent}%)`}: {dispute.conclusion}
            </p>
          )}
        </div>
      )}

      {/* ---------------------------------------------------------- actions */}
      {active && (
        <div className="flex flex-wrap items-start gap-3 border-t border-line pt-3 empty:hidden">
          {/* extra work approvals */}
          {s.kind === "extra" && !s.is_funded && (
            <>
              <p className="w-full text-xs text-muted">
                {t("extraApprovals", {
                  customer: s.customer_approved_at ? "✓" : "—",
                  contractor: s.contractor_approved_at ? "✓" : "—",
                })}
              </p>
              {(((isCustomer && !(isContractor && me.role === "contractor")) && !s.customer_approved_at) ||
                ((isContractor && (!isCustomer || me.role === "contractor")) && !s.contractor_approved_at)) && (
                <ActionForm action={approveExtra}>{hidden}<SubmitButton>{t("approve")}</SubmitButton></ActionForm>
              )}
              {isCustomer && s.customer_approved_at && s.contractor_approved_at && (
                <ActionForm action={fundExtra}>{hidden}<SubmitButton>{t("fundExtra")}</SubmitButton></ActionForm>
              )}
              {(isCustomer || isContractor) && (
                <ActionForm action={rejectExtra}>{hidden}<SubmitButton variant="secondary">{t("reject")}</SubmitButton></ActionForm>
              )}
            </>
          )}

          {(deal.status === "active" || preContractLive) && s.kind === "regular" && s.status === "draft" && !s.is_funded && Number(s.amount) > 0 && (
            isCustomer ? (
              <ActionForm action={fundStage}>
                {hidden}
                <SubmitButton>{t("fundStage", { amount: money(s.amount, locale) })}</SubmitButton>
              </ActionForm>
            ) : (
              <p className="text-xs text-wood-700">{t("waitStageFunding")}</p>
            )
          )}

          {isContractor && s.status === "draft" && s.is_funded && (
            <div>
              <ActionForm action={startStage}>{hidden}<SubmitButton>{t("start")}</SubmitButton></ActionForm>
              {!depsReady && <p className="mt-1 text-xs text-muted">{t("waitDeps")}</p>}
            </div>
          )}

          {isContractor && s.status === "in_progress" && (
            <>
              <UploadButton
                bucket="deal-files"
                prefix={`${deal.id}/${s.id}`}
                label={s.payout_on_submit ? t("uploadReceipt") : t("uploadProof")}
                onUploaded={addAttachment.bind(null, deal.id, s.id)}
              />
              <ActionForm action={submitStage} className="flex flex-wrap gap-2">
                {hidden}
                <input name="comment" className="input w-56" placeholder={t("comment")} />
                <SubmitButton>{t("submit")}</SubmitButton>
              </ActionForm>
            </>
          )}

          {isCustomer && s.status === "submitted" && (
            <div className="w-full space-y-3">
              <ActionForm action={acceptStage} className="flex flex-wrap gap-2">
                {hidden}
                <input name="comment" className="input w-56" placeholder={t("comment")} />
                <SubmitButton confirm={t("acceptConfirm", { amount: money(s.amount, locale) })}>{t("accept")}</SubmitButton>
              </ActionForm>
              {canRevise ? (
                <ActionForm action={requestRevision} className="flex flex-wrap gap-2">
                  {hidden}
                  <input name="comment" className="input w-72" placeholder={t("revisionWhat")} required />
                  <SubmitButton variant="secondary">
                    {t("requestRevision", { left: s.max_free_revisions - s.revision_count })}
                  </SubmitButton>
                </ActionForm>
              ) : (
                <p className="text-xs text-muted">
                  {s.revision_policy === "paid_only" ? t("revisionPaidOnlyHint") : t("revisionUnavailable")}
                </p>
              )}
              <details>
                <summary className="cursor-pointer text-sm text-red-600">{t("openDispute")}</summary>
                <ActionForm action={openDispute} className="mt-2 space-y-2">
                  {hidden}
                  <textarea name="reason" className="input" rows={3} minLength={10} placeholder={t("disputeReason")} required />
                  <SubmitButton variant="danger">{t("openDispute")}</SubmitButton>
                </ActionForm>
              </details>
            </div>
          )}

          {canAddEvidence && (
            <UploadButton
              bucket="deal-files"
              prefix={`${deal.id}/${s.id}`}
              label={t("addEvidence")}
              onUploaded={addAttachment.bind(null, deal.id, s.id)}
            />
          )}

          {canResolve && openDisputeRow && (
            <ActionForm action={resolveDispute} className="w-full space-y-2 rounded-lg border border-line p-3">
              <input type="hidden" name="deal_id" value={deal.id} />
              <input type="hidden" name="dispute_id" value={openDisputeRow.id} />
              <div className="font-medium">{t("resolveTitle")}</div>
              <select name="resolution" className="input" required>
                {(["release_to_contractor", "refund_to_customer", "split", "rework"] as const).map((r) => (
                  <option key={r} value={r}>{tr(r)}</option>
                ))}
              </select>
              <input name="share" type="number" min={0} max={100} className="input" placeholder={t("sharePlaceholder")} />
              <textarea name="conclusion" className="input" rows={4} minLength={10} placeholder={t("conclusion")} required />
              <SubmitButton confirm={t("resolveConfirm")}>{t("resolve")}</SubmitButton>
            </ActionForm>
          )}
        </div>
      )}
    </div>
    </article>
  );
}
