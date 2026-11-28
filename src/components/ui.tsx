import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

const tones = {
  neutral: "bg-paper text-muted ring-line",
  green: "bg-brand-50 text-brand-700 ring-brand-200",
  blue: "bg-sky-50 text-sky-800 ring-sky-200",
  amber: "bg-wood-50 text-wood-700 ring-wood-100",
  red: "bg-red-50 text-red-700 ring-red-200",
  violet: "bg-violet-50 text-violet-700 ring-violet-200",
} as const;

export type Tone = keyof typeof tones;

export function Badge({ tone = "neutral", children }: { tone?: Tone; children: ReactNode }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${tones[tone]}`}>
      {children}
    </span>
  );
}

export function PageTitle({ children, action, sub }: { children: ReactNode; action?: ReactNode; sub?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{children}</h1>
        {sub && <p className="mt-1 text-sm text-muted">{sub}</p>}
      </div>
      {action}
    </div>
  );
}

export function Empty({ children, icon: Icon }: { children: ReactNode; icon?: LucideIcon }) {
  return (
    <div className="card flex flex-col items-center gap-3 py-10 text-center text-sm text-muted">
      {Icon && (
        <span className="grid h-12 w-12 place-items-center rounded-2xl bg-brand-50 text-brand-600">
          <Icon className="h-6 w-6" aria-hidden="true" />
        </span>
      )}
      <div className="max-w-sm">{children}</div>
    </div>
  );
}

export function Stat({ label, value, hint, icon: Icon }: { label: string; value: ReactNode; hint?: string; icon?: LucideIcon }) {
  return (
    <div className="card">
      <div className="flex items-center gap-2 text-xs font-semibold tracking-wide text-muted uppercase">
        {Icon && <Icon className="h-4 w-4 text-brand-600" aria-hidden="true" />}
        {label}
      </div>
      <div className="mt-2 text-2xl font-bold tabular-nums">{value}</div>
      {hint && <div className="mt-1 text-xs text-muted">{hint}</div>}
    </div>
  );
}

export const dealTone: Record<string, Tone> = {
  draft: "neutral",
  pending_signature: "amber",
  awaiting_funding: "amber",
  active: "blue",
  completed: "green",
  cancelled: "red",
};

export const stageTone: Record<string, Tone> = {
  draft: "neutral",
  in_progress: "blue",
  submitted: "amber",
  accepted: "green",
  disputed: "red",
};
