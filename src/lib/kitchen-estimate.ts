// Rough custom-kitchen estimate for Astana (KZT, late 2026). These are marketing-grade
// assumptions to start a conversation, not quotes: edit the numbers here as real workshop prices come in.
export const FACADES = { ldsp: 170000, mdf_film: 230000, mdf_enamel: 320000, veneer: 450000 } as const; // per running metre, lower + upper rows
export const COUNTERTOPS = { ldsp: 25000, stone: 90000, quartz: 160000 } as const; // per running metre
export const LAYOUTS = { straight: 0, corner: 0.8, u_shape: 1.6 } as const; // extra running metres for corners
export type Facade = keyof typeof FACADES;
export type Countertop = keyof typeof COUNTERTOPS;
export type Layout = keyof typeof LAYOUTS;

export function estimateKitchen(o: {
  length: number; layout: Layout; facade: Facade; countertop: Countertop; toCeiling: boolean; premiumHardware: boolean; install: boolean;
}) {
  const metres = o.length + LAYOUTS[o.layout];
  let cabinets = metres * FACADES[o.facade];
  if (o.toCeiling) cabinets *= 1.2;
  if (o.premiumHardware) cabinets *= 1.18;
  const top = metres * COUNTERTOPS[o.countertop];
  const subtotal = cabinets + top;
  const install = o.install ? subtotal * 0.1 : 0;
  const mid = subtotal + install;
  const round = (n: number) => Math.round(n / 10000) * 10000;
  return { low: round(mid * 0.85), mid: round(mid), high: round(mid * 1.15), cabinets: round(cabinets), top: round(top), install: round(install) };
}
