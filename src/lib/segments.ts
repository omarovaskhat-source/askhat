import type { PlatformSettings, Segment } from "./types";

export const SEGMENTS: Segment[] = ["comfort", "business", "premium"];
export const segmentRank = (s: Segment) => SEGMENTS.indexOf(s);
export const isSegment = (s: unknown): s is Segment => SEGMENTS.includes(s as Segment);

/** Guarantee the platform requires for a segment. */
export function requiredGuarantee(s: PlatformSettings | null, seg: Segment): number {
  if (!s) return 0;
  return Number(seg === "comfort" ? s.guarantee_comfort : seg === "business" ? s.guarantee_business : s.guarantee_premium);
}

export function segmentThresholds(s: PlatformSettings | null, seg: Segment) {
  if (!s || seg === "comfort") return { deals: 0, rating: 0 };
  return seg === "business"
    ? { deals: s.business_min_deals, rating: Number(s.business_min_rating) }
    : { deals: s.premium_min_deals, rating: Number(s.premium_min_rating) };
}
