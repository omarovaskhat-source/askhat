import type { Deal, Stage } from "./types";

export type NextAction = {
  dealId: string;
  dealTitle: string;
  kind:
    | "sign" | "fund" | "accept" | "approve_extra" | "fund_extra" | "review"
    | "start" | "submit" | "rework" | "wait_customer" | "fund_stage" | "measure" | "price";
  stageTitle?: string;
  deadline?: string | null; // ISO, when something happens automatically
  urgent?: boolean;
};

const HOUR = 3600_000;

/** What the viewer should do next across their deals, most urgent first. */
export function nextActions(opts: {
  role: "customer" | "contractor";
  deals: Deal[];
  stages: Stage[];
  deps: { stage_id: string; depends_on_stage_id: string }[];
  reviewedDealIds: Set<string>;
  silentHours: number;
}): NextAction[] {
  const { role, deals, stages, deps, reviewedDealIds, silentHours } = opts;
  const out: NextAction[] = [];
  const byDeal = new Map<string, Stage[]>();
  stages.forEach((s) => byDeal.set(s.deal_id, [...(byDeal.get(s.deal_id) ?? []), s]));

  for (const d of deals) {
    const base = { dealId: d.id, dealTitle: d.title };
    const own = byDeal.get(d.id) ?? [];
    const pre = own.filter((s) => s.pre_contract).sort((a, b) => a.position - b.position).find((s) => !s.closed_at);
    const preContract = d.status === "draft" || d.status === "pending_signature";
    const mySigned = role === "customer" ? d.customer_signed_version : d.contractor_signed_version;
    if (preContract && d.customer_id && pre) {
      // free measurement / paid design project happen before the contract
      const st = { ...base, stageTitle: pre.title };
      if (role === "customer" && !pre.is_funded && Number(pre.amount) > 0) out.push({ ...st, kind: "fund_stage" });
      else if (role === "contractor" && pre.status === "draft" && pre.is_funded) out.push({ ...st, kind: pre.template_code === "measure" ? "measure" : "start" });
      if (role === "contractor" && pre.status === "in_progress") out.push({ ...st, kind: pre.revision_count > 0 ? "rework" : "submit" });
      if (role === "customer" && pre.status === "submitted") out.push({ ...st, kind: "accept" });
      if (role === "contractor" && pre.status === "submitted") out.push({ ...st, kind: "wait_customer" });
      continue;
    }
    const unpriced = own.some((x) => x.kind === "regular" && !x.pre_contract && Number(x.amount) <= 0);
    if (preContract && d.customer_id && unpriced) {
      if (role === "contractor") out.push({ ...base, kind: "price" });
      continue;
    }
    if (preContract && d.customer_id && mySigned !== d.version) {
      out.push({ ...base, kind: "sign" });
    }
    if (d.status === "awaiting_funding" && role === "customer") out.push({ ...base, kind: "fund" });
    if (d.status === "completed" && !reviewedDealIds.has(d.id)) out.push({ ...base, kind: "review" });
    if (d.status !== "active") continue;

    for (const s of byDeal.get(d.id) ?? []) {
      const st = { ...base, stageTitle: s.title };
      if (s.kind === "extra" && !s.is_funded) {
        const mine = role === "customer" ? s.customer_approved_at : s.contractor_approved_at;
        if (!mine) out.push({ ...st, kind: "approve_extra" });
        else if (role === "customer" && s.customer_approved_at && s.contractor_approved_at) out.push({ ...st, kind: "fund_extra" });
        continue;
      }
      if (s.status === "submitted") {
        const hours = s.is_critical ? silentHours : s.auto_accept_after_hours;
        const deadline = s.submitted_at && hours ? new Date(new Date(s.submitted_at).getTime() + hours * HOUR).toISOString() : null;
        const urgent = !!deadline && new Date(deadline).getTime() - Date.now() < 24 * HOUR;
        out.push({ ...st, kind: role === "customer" ? "accept" : "wait_customer", deadline, urgent: role === "customer" && urgent });
      }
      const depsClosed = deps
        .filter((x) => x.stage_id === s.id)
        .every((x) => own.find((y) => y.id === x.depends_on_stage_id)?.closed_at);
      if (role === "customer" && s.kind === "regular" && s.status === "draft" && !s.is_funded && depsClosed) {
        out.push({ ...st, kind: "fund_stage", urgent: true });
      }
      if (role === "contractor") {
        if (s.status === "in_progress") out.push({ ...st, kind: s.revision_count > 0 ? "rework" : "submit" });
        if (s.status === "draft" && s.is_funded) {
          const ready = deps
            .filter((x) => x.stage_id === s.id)
            .every((x) => (byDeal.get(d.id) ?? []).find((y) => y.id === x.depends_on_stage_id)?.closed_at);
          if (ready) out.push({ ...st, kind: "start" });
        }
      }
    }
  }
  const order: NextAction["kind"][] = ["accept", "fund", "fund_stage", "price", "sign", "measure", "fund_extra", "approve_extra", "rework", "submit", "start", "review", "wait_customer"];
  return out.sort((a, b) => Number(!!b.urgent) - Number(!!a.urgent) || order.indexOf(a.kind) - order.indexOf(b.kind));
}
