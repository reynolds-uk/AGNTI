import type { DatabaseSync } from "node:sqlite";
import { dueDate } from "../../../../packages/shared/src/due.ts";
import { attention } from "../attention/today.ts";
import { morningBrief } from "./morning.ts";
import type { Brief } from "./morning.ts";

type Row = Record<string, unknown>;

export function briefFromRecord(db: DatabaseSync, now: Date): Brief {
  const nowIso = now.toISOString();
  const cutoff = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
  const current = attention(db, nowIso);
  const jobRows = db
    .prepare(`
      SELECT title, status, ended_at, verdict
      FROM jobs
      WHERE ended_at IS NOT NULL AND ended_at >= ? AND ended_at <= ?
      ORDER BY ended_at DESC, rowid DESC
    `)
    .all(cutoff, nowIso) as Row[];
  const scheduledRows = db
    .prepare(`
      SELECT schedules.title AS title, jobs.status AS status
      FROM schedules
      JOIN jobs ON jobs.id = schedules.last_job_id
      WHERE jobs.created_at >= ? AND jobs.created_at <= ?
      ORDER BY jobs.created_at ASC, schedules.id ASC
    `)
    .all(cutoff, nowIso) as Row[];

  return morningBrief({
    now: nowIso,
    approvals: current.approvals,
    jobs: jobRows.map((row) => ({
      title: String(row.title),
      status: String(row.status),
      endedAt: String(row.ended_at),
      verdict: row.verdict === null ? null : String(row.verdict),
    })),
    commitments: current.commitments.map((commitment) => ({
      text: commitment.text,
      due: dueDate(commitment.text, now),
    })),
    scheduled: scheduledRows.map((row) => ({
      title: String(row.title),
      status: String(row.status),
    })),
  });
}
