export interface JobRow {
  id: string;
  title: string;
  lane: "research" | "build";
  status: "queued" | "running" | "needs-you" | "passed" | "failed" | "stopping" | "stopped";
  spentPence: number;
  budgetPence: number;
  model: string | null;
  lastStep: string | null;
  verdict: string | null;
  createdAt: string;
  startedAt: string | null;
  endedAt: string | null;
}

export type Filter = "running" | "needs-you" | "finished";

/** queued, running and stopping count as running; passed, failed and stopped as finished. */
export function inFilter(j: JobRow, f: Filter): boolean {
  if (f === "running") {
    return j.status === "queued" || j.status === "running" || j.status === "stopping";
  }
  if (f === "finished") {
    return j.status === "passed" || j.status === "failed" || j.status === "stopped";
  }
  return j.status === "needs-you";
}

function timeOf(iso: string | null, fallback: string): number {
  const t = Date.parse(iso ?? fallback);
  return Number.isNaN(t) ? 0 : t;
}

/** Running: oldest started first. Needs you: oldest first. Finished: newest ended first. */
export function visible(jobs: JobRow[], f: Filter): JobRow[] {
  const rows = jobs.filter((j) => inFilter(j, f));
  if (f === "running") {
    return rows.sort(
      (a, b) =>
        timeOf(a.startedAt, a.createdAt) - timeOf(b.startedAt, b.createdAt) ||
        timeOf(a.createdAt, a.createdAt) - timeOf(b.createdAt, b.createdAt),
    );
  }
  if (f === "needs-you") {
    return rows.sort(
      (a, b) =>
        Date.parse(a.createdAt) - Date.parse(b.createdAt),
    );
  }
  return rows.sort(
    (a, b) =>
      timeOf(b.endedAt, b.createdAt) - timeOf(a.endedAt, a.createdAt) ||
      timeOf(b.createdAt, b.createdAt) - timeOf(a.createdAt, a.createdAt),
  );
}

export function counts(jobs: JobRow[]): Record<Filter, number> {
  const out: Record<Filter, number> = { running: 0, "needs-you": 0, finished: 0 };
  for (const j of jobs) {
    if (inFilter(j, "running")) out.running++;
    else if (inFilter(j, "needs-you")) out["needs-you"]++;
    else out.finished++;
  }
  return out;
}

/** Pence spent today (jobs whose startedAt is today in local time). */
export function spentToday(jobs: JobRow[], now: Date): number {
  const y = now.getFullYear();
  const m = now.getMonth();
  const d = now.getDate();
  let total = 0;
  for (const j of jobs) {
    if (j.startedAt === null) continue;
    const t = new Date(j.startedAt);
    if (t.getFullYear() === y && t.getMonth() === m && t.getDate() === d) {
      total += j.spentPence;
    }
  }
  return total;
}
