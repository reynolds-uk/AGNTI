// Read-only: a job still running long after it started needs a look.
import type { DatabaseSync } from "node:sqlite";

type Row = Record<string, unknown>;

export function stuckJobs(
  db: DatabaseSync,
  now: Date,
  afterMinutes = 90,
): { id: string; title: string; startedAt: string; minutes: number }[] {
  const rows = db
    .prepare("SELECT id, title, started_at FROM jobs WHERE status = 'running' AND started_at IS NOT NULL ORDER BY started_at ASC, rowid ASC")
    .all() as Row[];
  const nowMs = now.getTime();
  const result: { id: string; title: string; startedAt: string; minutes: number }[] = [];
  for (const r of rows) {
    const startedAt = String(r.started_at);
    const startedMs = Date.parse(startedAt);
    if (Number.isNaN(startedMs)) continue;
    const minutes = Math.floor((nowMs - startedMs) / 60_000);
    if (minutes > afterMinutes) {
      result.push({
        id: String(r.id),
        title: String(r.title),
        startedAt,
        minutes,
      });
    }
  }
  return result;
}
