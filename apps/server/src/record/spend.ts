// Spending in the record: what jobs started this month have spent.
// Read-only; one query for the month's total and one for the top three jobs.
import type { DatabaseSync } from "node:sqlite";

export interface SpendJob {
  id: string;
  title: string;
  spentPence: number;
}

export interface MonthSpend {
  monthPence: number;
  jobs: number;
  from: string;
  top: SpendJob[];
}

type Row = Record<string, unknown>;

function isValidDate(value: unknown): value is Date {
  return value instanceof Date && !Number.isNaN(value.getTime());
}

/** What the jobs started in the moment's UTC calendar month have spent, in whole pence. */
export function monthSpend(db: DatabaseSync, now: Date): MonthSpend {
  if (!isValidDate(now)) throw new TypeError("date must be a valid Date");
  const start = new Date(0);
  start.setUTCFullYear(now.getUTCFullYear(), now.getUTCMonth(), 1);
  start.setUTCHours(0, 0, 0, 0);
  const end = new Date(0);
  end.setUTCFullYear(now.getUTCFullYear(), now.getUTCMonth() + 1, 1);
  end.setUTCHours(0, 0, 0, 0);
  const fromIso = start.toISOString();
  const toIso = end.toISOString();

  const totals = db.prepare(`
    SELECT COALESCE(SUM(spent_pence), 0) AS month_pence,
           COALESCE(SUM(CASE WHEN spent_pence > 0 THEN 1 ELSE 0 END), 0) AS jobs
    FROM jobs
    WHERE started_at >= ? AND started_at < ?
  `).get(fromIso, toIso) as Row;

  const top = db.prepare(`
    SELECT id, title, spent_pence
    FROM jobs
    WHERE started_at >= ? AND started_at < ? AND spent_pence > 0
    ORDER BY spent_pence DESC, id ASC
    LIMIT 3
  `).all(fromIso, toIso) as Row[];

  return {
    monthPence: Number(totals.month_pence),
    jobs: Number(totals.jobs),
    from: fromIso.slice(0, 10),
    top: top.map((row) => ({
      id: String(row.id),
      title: String(row.title),
      spentPence: Number(row.spent_pence),
    })),
  };
}
