// What needs attention today, read from the record with plain SELECTs.
import type { DatabaseSync } from "node:sqlite";
import { dueDate } from "../../../../packages/shared/src/due.ts";
import { stuckJobs } from "../jobs/stuck.ts";

type Row = Record<string, unknown>;

function timeMs(value: unknown): number {
  return typeof value === "string" ? Date.parse(value) : Number.NaN;
}

/** How many open promises are read, the newest first, to find the ones that have a day. */
export const PROMISES_READ = 2_000;
const DATED_SHOWN = 50;
const SHOWN = 10;

/** Promises with a day, the soonest first, and then the newest without one, up to ten in all. One that is due is never pushed out by newer ones. */
export function promisesShown(all: { id: number; text: string; due: string | null }[]): { id: number; text: string; due: string | null }[] {
  const dated = all.filter((c) => c.due !== null).sort((a, b) => (a.due! < b.due! ? -1 : a.due! > b.due! ? 1 : 0)).slice(0, DATED_SHOWN);
  return [...dated, ...all.filter((c) => c.due === null).slice(0, Math.max(0, SHOWN - dated.length))];
}

export function attention(
  db: DatabaseSync,
  nowIso: string,
): {
  approvals: { id: string; jobTitle: string; amountPence: number; expiresAt: string }[];
  needsYou: { id: string; title: string }[];
  failed: { id: string; title: string; endedAt: string }[];
  running: { id: string; title: string }[];
  stuck: { id: string; title: string; minutes: number }[];
  commitments: { id: number; text: string; due: string | null }[];
} {
  const nowMs = timeMs(nowIso);
  const nowIsTime = Number.isFinite(nowMs);
  const now = new Date(nowIsTime ? nowMs : Number.NaN);
  const fallbackNow = new Date(nowIsTime ? nowMs : 0);

  const approvalRows = db
    .prepare(`
      SELECT a.id AS id, j.title AS job_title, a.amount_pence AS amount_pence,
             a.expires_at AS expires_at, a.rowid AS position
      FROM approvals a
      JOIN jobs j ON j.id = a.job_id
      WHERE a.state = 'waiting' AND j.status NOT IN ('stopping', 'stopped', 'passed', 'failed')
    `)
    .all() as Row[];

  const approvals = approvalRows
    .map((r) => ({
      id: String(r.id),
      jobTitle: String(r.job_title),
      amountPence: Number(r.amount_pence),
      expiresAt: String(r.expires_at),
      expiresMs: timeMs(r.expires_at),
      position: Number(r.position),
    }))
    .filter((a) => nowIsTime && Number.isFinite(a.expiresMs) && a.expiresMs > nowMs)
    .sort((a, b) => a.expiresMs - b.expiresMs || a.position - b.position)
    .map((a) => ({
      id: a.id,
      jobTitle: a.jobTitle,
      amountPence: a.amountPence,
      expiresAt: a.expiresAt,
    }));

  const needsYouRows = db
    .prepare(`
      SELECT id, title FROM jobs
      WHERE status = 'needs-you'
      ORDER BY created_at DESC, rowid DESC
    `)
    .all() as Row[];

  const failedRows = db
    .prepare(`
      SELECT id, title, ended_at, rowid AS position FROM jobs
      WHERE status = 'failed' AND ended_at IS NOT NULL
    `)
    .all() as Row[];

  const cutoffMs = nowMs - 24 * 60 * 60 * 1000;
  const failed = failedRows
    .map((r) => ({
      id: String(r.id),
      title: String(r.title),
      endedAt: String(r.ended_at),
      endedMs: timeMs(r.ended_at),
      position: Number(r.position),
    }))
    .filter((j) => nowIsTime && Number.isFinite(j.endedMs) && j.endedMs >= cutoffMs)
    .sort((a, b) => b.endedMs - a.endedMs || b.position - a.position)
    .map((j) => ({
      id: j.id,
      title: j.title,
      endedAt: j.endedAt,
    }));

  const stuck = stuckJobs(db, now).map((j) => ({
    id: j.id,
    title: j.title,
    minutes: j.minutes,
  }));
  stuck.sort((a, b) => b.minutes - a.minutes);
  const stuckIds = new Set(stuck.map((j) => j.id));

  const runningRows = (db
    .prepare(`
      SELECT id, title FROM jobs
      WHERE status IN ('queued', 'running')
      ORDER BY created_at DESC, rowid DESC
    `)
    .all() as Row[]).filter((r) => !stuckIds.has(String(r.id)));

  const commitmentRows = db
    .prepare(`
      SELECT id, text, imported_at FROM records
      WHERE kind = 'commitment'
        AND superseded_by IS NULL
        AND retracted_at IS NULL
        AND confidential = 0
      ORDER BY CASE WHEN julianday(imported_at) IS NULL THEN 1 ELSE 0 END,
               julianday(imported_at) DESC, id DESC
      LIMIT ${PROMISES_READ}
    `)
    .all() as Row[];

  const commitments = promisesShown(commitmentRows.map((r) => {
    const text = String(r.text);
    const savedMs = timeMs(r.imported_at);
    const savedIsTime = Number.isFinite(savedMs);
    const saved = new Date(savedIsTime ? savedMs : fallbackNow.getTime());
    return { id: Number(r.id), text, due: dueDate(text, saved) };
  }));

  return {
    approvals,
    needsYou: needsYouRows.map((r) => ({
      id: String(r.id),
      title: String(r.title),
    })),
    failed,
    running: runningRows.map((r) => ({
      id: String(r.id),
      title: String(r.title),
    })),
    stuck,
    commitments,
  };
}
