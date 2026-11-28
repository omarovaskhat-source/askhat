import { getTranslations } from "next-intl/server";
import { dateTime, date, money } from "@/lib/format";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { UploadButton } from "@/components/upload-button";
import { Badge, stageTone } from "@/components/ui";
import type { Act, Attachment, Deal, Dispute, PlatformSettings, Profile, Stage } from "@/lib/types";
import {
  acceptStage, addAttachment, approveExtra, fundExtra, openDispute, rejectExtra, requestRevision,
  resolveDispute, startStage, submitStage,
} from "./actions";

const HOUR = 3600_000;

export async function StageCard({
  deal, stage: s, stages, deps, attachments, urls, dispute, acts, settings, me, isCustomer, isContractor, locale, expertName,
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
}) {
  const t = await getTranslations("stage");
  const tss = await getTranslations("stageStatus");
  const tr = await getTranslations("resolution");
  const active = deal.status === "active";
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

  return (
    <article className="card space-y-3">
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="text-xs text-neutral-500">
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
        {s.auto_accepted && <Badge tone="amber">{t("autoAccepted")}</Badge>}
      </div>

      {s.description && <p className="whitespace-pre-line text-sm text-neutral-700">{s.description}</p>}
      {myDeps.length > 0 && (
        <p className="text-xs text-neutral-500">
          {t("dependsOn")}: {myDeps.map((d) => d?.title).join(", ")}
        </p>
      )}
      {s.acceptance_criteria.length > 0 && (
        <div>
          <div className="text-xs font-medium uppercase text-neutral-500">{t("criteria")}</div>
          <ul className="mt-1 list-disc pl-5 text-sm">
            {s.acceptance_criteria.map((c, i) => (
              <li key={i}>
                {c.item}
                {c.method && <span className="text-neutral-500"> — {c.method}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}

      {attachments.length > 0 && (
        <ul className="flex flex-wrap gap-2 text-xs">
          {attachments.map((a) => (
            <li key={a.id}>
              <a className="link" href={urls.get(a.storage_path) ?? "#"} target="_blank" rel="noreferrer">
                {a.kind === "photo" ? "🖼" : "📄"} {a.storage_path.split("/").pop()?.slice(37)}
              </a>
            </li>
          ))}
        </ul>
      )}

      {acts.map((a) => (
        <p key={a.id} className="rounded-lg bg-emerald-50 p-2 text-xs text-emerald-800">
          {t("act", {
            number: a.act_number,
            at: dateTime(a.signed_at, locale),
            payout: money(a.contractor_payout, locale),
            fee: money(a.contractor_fee, locale),
          })}
        </p>
      ))}

      {s.status === "submitted" && autoAt && (
        <p className="text-xs text-amber-700">
          {s.is_critical
            ? t("escalatesAt", { at: dateTime(new Date(autoAt).toISOString(), locale) })
            : t("autoAcceptAt", { at: dateTime(new Date(autoAt).toISOString(), locale) })}
        </p>
      )}

      {dispute && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm">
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
        <div className="flex flex-wrap items-start gap-3 border-t border-neutral-100 pt-3">
          {/* extra work approvals */}
          {s.kind === "extra" && !s.is_funded && (
            <>
              <p className="w-full text-xs text-neutral-600">
                {t("extraApprovals", {
                  customer: s.customer_approved_at ? "✓" : "—",
                  contractor: s.contractor_approved_at ? "✓" : "—",
                })}
              </p>
              {((isCustomer && !s.customer_approved_at) || (isContractor && !s.contractor_approved_at)) && (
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

          {isContractor && s.status === "draft" && s.is_funded && (
            <div>
              <ActionForm action={startStage}>{hidden}<SubmitButton>{t("start")}</SubmitButton></ActionForm>
              {!depsReady && <p className="mt-1 text-xs text-neutral-500">{t("waitDeps")}</p>}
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
                <p className="text-xs text-neutral-500">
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
            <ActionForm action={resolveDispute} className="w-full space-y-2 rounded-lg border border-neutral-200 p-3">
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
    </article>
  );
}
