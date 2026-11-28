import type { Stage } from "./types";

const DAY = 86_400_000;
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

export type StagePlan = {
  start: Date;
  end: Date;
  durationDays: number;
  done: boolean;
  overdue: boolean;
  daysLeft: number; // negative when overdue
};

/**
 * Planned dates for every stage: a stage starts when it actually started, otherwise when
 * all its dependencies are planned to finish (never earlier than today), and lasts
 * duration_days (or ends at an explicit due_date).
 */
export function planSchedule(
  stages: Stage[],
  deps: { stage_id: string; depends_on_stage_id: string }[],
  createdAt: string,
  now = new Date(),
) {
  const today = startOfDay(now);
  const plan = new Map<string, StagePlan>();
  const ordered = [...stages].sort((a, b) => a.position - b.position);
  // a few passes settle dependency chains regardless of position order
  for (let pass = 0; pass < 3; pass++) {
    for (const s of ordered) {
      const depEnds = deps
        .filter((d) => d.stage_id === s.id)
        .map((d) => {
          const dep = stages.find((x) => x.id === d.depends_on_stage_id);
          if (dep?.closed_at) return startOfDay(new Date(dep.closed_at));
          return plan.get(d.depends_on_stage_id)?.end ?? startOfDay(new Date(createdAt));
        });
      const notBefore = depEnds.length ? new Date(Math.max(...depEnds.map((d) => d.getTime()))) : startOfDay(new Date(createdAt));
      const start = s.started_at
        ? startOfDay(new Date(s.started_at))
        : s.closed_at
          ? startOfDay(new Date(s.closed_at))
          : new Date(Math.max(notBefore.getTime(), today.getTime()));
      const durationDays = s.duration_days ?? 7;
      const end = s.due_date ? startOfDay(new Date(s.due_date)) : new Date(start.getTime() + durationDays * DAY);
      const done = !!s.closed_at;
      const daysLeft = Math.round((end.getTime() - today.getTime()) / DAY);
      plan.set(s.id, { start, end, durationDays, done, overdue: !done && daysLeft < 0, daysLeft });
    }
  }
  const ends = [...plan.values()].map((p) => p.end.getTime());
  const starts = [...plan.values()].map((p) => p.start.getTime());
  return {
    plan,
    finalDeadline: ends.length ? new Date(Math.max(...ends)) : null,
    rangeStart: starts.length ? new Date(Math.min(...starts)) : today,
    today,
  };
}
