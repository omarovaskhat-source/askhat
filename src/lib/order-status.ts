import type { Deal, Stage } from "./types";

export type OrderStatus = { key: string; stage?: string; tone: "neutral" | "blue" | "amber" | "green" | "red" };

/** A one-line, human status of an order for lists ("waiting for measurement", "production in progress"…). */
export function orderStatus(d: Deal, stages: Stage[]): OrderStatus {
  if (d.status === "cancelled") return { key: "cancelled", tone: "red" };
  if (d.status === "completed") return { key: "completed", tone: "green" };
  if (!d.customer_id) return { key: "request", tone: "neutral" };
  const own = stages.filter((s) => s.deal_id === d.id).sort((a, b) => a.position - b.position);
  const pre = own.find((s) => s.pre_contract && !s.closed_at);
  if (pre) return { key: pre.status === "submitted" ? "checkStage" : pre.template_code === "measure" ? "measure" : "design", stage: pre.title, tone: pre.status === "submitted" ? "amber" : "blue" };
  if (d.status === "draft" || d.status === "pending_signature") {
    if (own.some((s) => s.kind === "regular" && !s.pre_contract && Number(s.amount) <= 0)) return { key: "pricing", tone: "neutral" };
    return { key: "sign", tone: "amber" };
  }
  if (d.status === "awaiting_funding") return { key: "payment", tone: "amber" };
  const disputed = own.find((s) => s.status === "disputed" && !s.closed_at);
  if (disputed) return { key: "dispute", stage: disputed.title, tone: "red" };
  const submitted = own.find((s) => s.status === "submitted");
  if (submitted) return { key: "checkStage", stage: submitted.title, tone: "amber" };
  const working = own.find((s) => s.status === "in_progress");
  if (working) return { key: "working", stage: working.title, tone: "blue" };
  return { key: "next", tone: "blue" };
}
