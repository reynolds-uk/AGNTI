import type { DatabaseSync } from "node:sqlite";
import { attention } from "../attention/today.ts";
import { briefWithModel, morningBrief } from "./morning.ts";
import type { Brief, BriefInput, BriefModel, BriefWithModel } from "./morning.ts";

type Row = Record<string, unknown>;

const DAY_MS = 24 * 60 * 60 * 1000;

/** The rows whose moment is in the day before now, with the moment worked out from its text. */
function inLastDay(rows: Row[], column: string, now: Date): { row: Row; ms: number }[] {
  const nowMs = now.getTime();
  return rows
    .map((row) => {
      const at = row[column];
      return { row, ms: typeof at === "string" ? Date.parse(at) : Number.NaN };
    })
    .filter(({ ms }) => ms >= nowMs - DAY_MS && ms <= nowMs);
}

/**
 * The jobs that finished and the scheduled jobs that were made in the day before now.
 * T97-03: a time may carry a time-zone offset, so moments are compared, never their text. The
 * query only drops rows more than a day outside that day (the two may differ over a time with no
 * zone) and keeps any time it cannot read; inLastDay() decides.
 */
export function lastDaysJobs(
  db: DatabaseSync,
  now: Date,
): { jobs: BriefInput["jobs"]; scheduled: NonNullable<BriefInput["scheduled"]> } {
  // The database counts days from noon at the start of its calendar: 2440587.5 is the start of 1970.
  const today = now.getTime() / DAY_MS + 2440587.5;
  const [from, to] = [today - 2, today + 1];
  const near = (column: string) =>
    `(julianday(${column}) IS NULL OR julianday(${column}) BETWEEN ? AND ?)`;
  const jobRows = db
    .prepare(`
      SELECT title, status, ended_at, verdict
      FROM jobs
      WHERE ended_at IS NOT NULL AND ${near("ended_at")}
      ORDER BY rowid DESC
    `)
    .all(from, to) as Row[];
  const scheduledRows = db
    .prepare(`
      SELECT schedules.title AS title, jobs.status AS status, jobs.created_at AS created_at
      FROM schedules
      JOIN jobs ON jobs.id = schedules.last_job_id
      WHERE ${near("jobs.created_at")}
      ORDER BY schedules.id ASC
    `)
    .all(from, to) as Row[];
  // Sorting keeps the order of the query for two jobs at the same moment.
  return {
    jobs: inLastDay(jobRows, "ended_at", now)
      .sort((a, b) => b.ms - a.ms)
      .map(({ row }) => ({
        title: String(row.title),
        status: String(row.status),
        endedAt: String(row.ended_at),
        verdict: row.verdict === null ? null : String(row.verdict),
      })),
    scheduled: inLastDay(scheduledRows, "created_at", now)
      .sort((a, b) => a.ms - b.ms)
      .map(({ row }) => ({ title: String(row.title), status: String(row.status) })),
  };
}

export function briefFromRecord(db: DatabaseSync, now: Date): Brief {
  const nowIso = now.toISOString();
  const current = attention(db, nowIso);
  return morningBrief({
    now: nowIso,
    approvals: current.approvals,
    commitments: current.commitments.map((commitment) => ({
      text: commitment.text,
      due: commitment.due,
    })),
    ...lastDaysJobs(db, now),
  });
}

/**
 * Builds the brief from the record and, when a model is given, lets it write
 * the headline. The sections still come straight from the record.
 */
export async function briefFromRecordWithModel(
  db: DatabaseSync,
  now: Date,
  model?: BriefModel | null,
): Promise<BriefWithModel & { madeAt: string }> {
  const madeAt = now.toISOString();
  const base = briefFromRecord(db, now);
  const composed = await briefWithModel(base, model, { now: madeAt });
  return { ...composed, madeAt };
}
