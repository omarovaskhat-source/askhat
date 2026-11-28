import { getTranslations } from "next-intl/server";
import { ActionForm, SubmitButton } from "@/components/action-form";
import type { Deal, Stage } from "@/lib/types";
import { deleteStage, saveStage } from "./actions";

/** Editable stage form, used while the deal is a draft (both parties may edit). */
export async function StageEditor({
  deal,
  stage: s,
  stages,
  deps,
}: {
  deal: Deal;
  stage: Stage | null;
  stages: Stage[];
  deps: { stage_id: string; depends_on_stage_id: string }[];
}) {
  const t = await getTranslations("stage");
  const myDeps = new Set(s ? deps.filter((d) => d.stage_id === s.id).map((d) => d.depends_on_stage_id) : []);
  const others = stages.filter((x) => x.kind === "regular" && x.id !== s?.id);
  const criteria = (s?.acceptance_criteria ?? []).map((c) => (c.method ? `${c.item} | ${c.method}` : c.item)).join("\n");

  return (
    <details className="card">
      <summary className="cursor-pointer">
        {s ? (
          <span className="font-medium">
            {s.position}. {s.title} — {Number(s.amount).toLocaleString("ru-RU")} ₸{s.duration_days ? ` · ${s.duration_days} ${t("daysShort")}` : ""}
          </span>
        ) : (
          <span className="font-medium text-brand-700">+ {t("addStage")}</span>
        )}
      </summary>
      <ActionForm action={saveStage} className="mt-3 space-y-3" successText={t("saved")}>
        <input type="hidden" name="deal_id" value={deal.id} />
        {s && <input type="hidden" name="stage_id" value={s.id} />}
        {!s && <input type="hidden" name="position" value={stages.length + 1} />}
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="sm:col-span-2">
            <span className="label">{t("title")}</span>
            <input name="title" defaultValue={s?.title} className="input" required />
          </label>
          <label>
            <span className="label">{t("amount")}</span>
            <input name="amount" type="number" min={0} defaultValue={s?.amount} className="input" required />
          </label>
        </div>
        <label className="block">
          <span className="label">{t("description")}</span>
          <textarea name="description" rows={2} defaultValue={s?.description ?? ""} className="input" />
        </label>
        <label className="block">
          <span className="label">{t("criteria")}</span>
          <textarea name="criteria" rows={3} defaultValue={criteria} className="input" placeholder={t("criteriaPlaceholder")} />
        </label>
        <div className="grid gap-3 sm:grid-cols-3">
          <label>
            <span className="label">{t("dueDate")}</span>
            <input name="due_date" type="date" defaultValue={s?.due_date ?? ""} className="input" />
          </label>
          <label>
            <span className="label">{t("revisionPolicy")}</span>
            <select name="revision_policy" defaultValue={s?.revision_policy ?? "free"} className="input">
              <option value="free">{t("policyFree")}</option>
              <option value="paid_only">{t("policyPaid")}</option>
            </select>
          </label>
          <label>
            <span className="label">{t("revisionWindow")}</span>
            <input name="revision_window_hours" type="number" min={1} defaultValue={s?.revision_window_hours ?? 48} className="input" />
          </label>
          <label>
            <span className="label">{t("maxRevisions")}</span>
            <input name="max_free_revisions" type="number" min={0} defaultValue={s?.max_free_revisions ?? 1} className="input" />
          </label>
          <label>
            <span className="label">{t("durationDays")}</span>
            <input name="duration_days" type="number" min={1} max={365} defaultValue={s?.duration_days ?? 7} className="input" />
          </label>
          <label>
            <span className="label">{t("payoutMode")}</span>
            <select name="payout_mode" defaultValue={s?.payout_mode ?? "on_accept"} className="input">
              <option value="on_accept">{t("payoutOnAccept")}</option>
              <option value="at_completion">{t("payoutAtCompletion")}</option>
            </select>
          </label>
          <label>
            <span className="label">{t("autoAcceptHours")}</span>
            <input name="auto_accept_after_hours" type="number" min={1} defaultValue={s?.auto_accept_after_hours ?? ""} className="input" />
          </label>
        </div>
        <div className="flex flex-wrap gap-4 text-sm">
          <label className="flex items-center gap-2">
            <input type="checkbox" name="is_critical" defaultChecked={s?.is_critical ?? true} />
            {t("critical")}
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" name="payout_on_submit" defaultChecked={s?.payout_on_submit ?? false} />
            {t("payoutOnSubmit")}
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" name="in_advance" defaultChecked={s?.in_advance ?? true} />
            {t("inAdvance")}
          </label>
        </div>
        <p className="text-xs text-muted">{t("criticalHint")}</p>
        {s && others.length > 0 && (
          <fieldset>
            <legend className="label">{t("dependsOn")}</legend>
            <div className="flex flex-wrap gap-3 text-sm">
              {others.map((o) => (
                <label key={o.id} className="flex items-center gap-1">
                  <input type="checkbox" name="depends_on" value={o.id} defaultChecked={myDeps.has(o.id)} />
                  {o.title}
                </label>
              ))}
            </div>
          </fieldset>
        )}
        <p className="text-xs text-amber-700">{t("editResetsSignatures")}</p>
        <SubmitButton>{t("save")}</SubmitButton>
      </ActionForm>
      {s && (
        <ActionForm action={deleteStage} className="mt-2">
          <input type="hidden" name="deal_id" value={deal.id} />
          <input type="hidden" name="stage_id" value={s.id} />
          <SubmitButton variant="secondary" confirm={t("deleteConfirm")}>{t("delete")}</SubmitButton>
        </ActionForm>
      )}
    </details>
  );
}
