// What needs attention today, read from the record with plain SELECTs.
import type { DatabaseSync } from "node:sqlite";
import { dueDate } from "../../../../packages/shared/src/due.ts";
import { stuckJobs } from "../jobs/stuck.ts";

type Row = Record<string, unknown>;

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
  const approvalRows = db
    .prepare(`
      SELECT a.id AS id, j.title AS job_title, a.amount_pence AS amount_pence, a.expires_at AS expires_at
      FROM approvals a
      JOIN jobs j ON j.id = a.job_id
      WHERE a.state = 'waiting' AND a.expires_at > ?
      ORDER BY a.expires_at ASC, a.rowid ASC
    `)
    .all(nowIso) as Row[];

  const needsYouRows = db
    .prepare(`
      SELECT id, title FROM jobs
      WHERE status = 'needs-you'
      ORDER BY created_at DESC, rowid DESC
    `)
    .all() as Row[];

  const cutoff = new Date(Date.parse(nowIso) - 24 * 60 * 60 * 1000).toISOString();
  const failedRows = db
    .prepare(`
      SELECT id, title, ended_at FROM jobs
      WHERE status = 'failed' AND ended_at IS NOT NULL AND ended_at >= ?
      ORDER BY ended_at DESC, rowid DESC
    `)
    .all(cutoff) as Row[];

  const stuck = stuckJobs(db, new Date(nowIso)).map((j) => ({
    id: j.id,
    title: j.title,
    minutes: j.minutes,
  }));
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
      ORDER BY imported_at DESC, id DESC
      LIMIT 10
    `)
    .all() as Row[];

  const now = new Date(nowIso);
  const commitments = commitmentRows
    .map((r) => {
      const text = String(r.text);
      const saved = new Date(String(r.imported_at));
      return {
        id: Number(r.id),
        text,
        due: dueDate(text, Number.isNaN(saved.getTime()) ? now : saved),
      };
    })
    .sort((a, b) => {
      if (a.due === null && b.due === null) return 0;
      if (a.due === null) return 1;
      if (b.due === null) return -1;
      return a.due < b.due ? -1 : a.due > b.due ? 1 : 0;
    });

  return {
    approvals: approvalRows.map((r) => ({
      id: String(r.id),
      jobTitle: String(r.job_title),
      amountPence: Number(r.amount_pence),
      expiresAt: String(r.expires_at),
    })),
    needsYou: needsYouRows.map((r) => ({
      id: String(r.id),
      title: String(r.title),
    })),
    failed: failedRows.map((r) => ({
      id: String(r.id),
      title: String(r.title),
      endedAt: String(r.ended_at),
    })),
    running: runningRows.map((r) => ({
      id: String(r.id),
      title: String(r.title),
    })),
    stuck,
    commitments,
  };
}
