// What changed since you last looked, read from the tables the record already has.
// No model, no new table, no guessed time for a backup.
import type { DatabaseSync } from "node:sqlite";
import { BEGUN } from "../standing/store.ts";

export type ActivityKind =
  | "added"
  | "imported"
  | "job-finished"
  | "job-stopped"
  | "approval-asked"
  | "backup";

export interface ActivityEvent {
  at: string;
  kind: ActivityKind;
  title: string;
  project: string | null;
  opens: string | null;
}

export const ACTIVITY_LIMIT = 30;
const DAY_MS = 24 * 60 * 60 * 1000;
const CONFIDENTIAL_TITLE = "A confidential item";
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/;
const IMPORT_SOURCE_KINDS = new Set(["pack", "file", "web"]);

type Row = Record<string, unknown>;

function ms(value: unknown): number {
  return typeof value === "string" ? Date.parse(value) : Number.NaN;
}

/** A strict ISO time, or null when the value is missing or cannot be read. */
export function parseIso(value: unknown): string | null {
  return typeof value === "string" && ISO_TIME.test(value) && Number.isFinite(Date.parse(value))
    ? value
    : null;
}

/** The time to look back from: a valid `since`, or 24 hours before `nowIso`. */
export function sinceOrDay(since: unknown, nowIso: string): string {
  const valid = parseIso(since);
  if (valid !== null) return valid;
  const now = Date.parse(nowIso);
  return new Date(Number.isFinite(now) ? now - DAY_MS : 0).toISOString();
}

function shortTitle(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.replace(/\s+/g, " ").trim().slice(0, 300);
}

function projectOf(row: Row): string | null {
  return typeof row.project_name === "string" && row.project_name.trim() !== ""
    ? row.project_name
    : null;
}

/** Events newest first, at most 30, every time read from a column that already exists. */
export function activitySince(
  db: DatabaseSync,
  since: unknown,
  nowIso: string,
  lastBackup: string | null = null,
  /** Changes to code that the owner has not looked at, however old: they are kept outside the record. */
  changes: readonly { at: string; failed: boolean; title: string; projectId: number; opens: string }[] = [],
): ActivityEvent[] {
  const cutoffIso = sinceOrDay(since, nowIso);
  const cutoffMs = Date.parse(cutoffIso);
  // Two days wide of it, for a time that was written in another zone: the exact test is made below, on the few that are left.
  const from = new Date(Math.max(cutoffMs, 172_800_000) - 172_800_000).toISOString().slice(0, 10);
  const events: (ActivityEvent & { atMs: number; order: number })[] = [];
  let order = 0;

  const recordRows = db.prepare(`
    SELECT r.text AS text, r.imported_at AS imported_at, r.confidential AS confidential,
           p.name AS project_name, s.kind AS source_kind
    FROM records r
    LEFT JOIN projects p ON p.id = r.project_id
    LEFT JOIN sources s ON s.id = r.source_id
    WHERE r.imported_at >= ?
  `).all(from) as Row[];
  for (const row of recordRows) {
    const atMs = ms(row.imported_at);
    if (!Number.isFinite(atMs) || atMs < cutoffMs) continue;
    // What came in with a file or a page is told once, by the name of the file below.
    if (row.source_kind === "file" && Number(row.confidential) !== 1) continue;
    const confidential = Number(row.confidential) === 1;
    const imported = row.source_kind === "pack";
    events.push({
      at: String(row.imported_at),
      atMs,
      order: order++,
      kind: confidential ? "added" : imported ? "imported" : "added",
      title: confidential ? CONFIDENTIAL_TITLE : shortTitle(row.text),
      project: confidential ? null : projectOf(row),
      opens: confidential ? null : "/projects",
    });
  }

  const sourceRows = db.prepare(`
    SELECT s.title AS title, s.kind AS kind, s.imported_at AS imported_at,
           EXISTS (SELECT 1 FROM records r WHERE r.source_id = s.id AND r.confidential = 1) AS confidential
    FROM sources s
    WHERE s.imported_at >= ? AND s.kind IN ('pack', 'file', 'web')
  `).all(from) as Row[];
  for (const row of sourceRows) {
    const atMs = ms(row.imported_at);
    if (!Number.isFinite(atMs) || atMs < cutoffMs) continue;
    const confidential = Number(row.confidential) === 1;
    events.push({
      at: String(row.imported_at),
      atMs,
      order: order++,
      kind: "imported",
      title: confidential ? CONFIDENTIAL_TITLE : shortTitle(row.title),
      project: null,
      opens: confidential ? null : "/projects",
    });
  }

  const jobRows = db.prepare(`
    SELECT j.title AS title, j.status AS status, j.ended_at AS ended_at,
           p.name AS project_name
    FROM jobs j
    LEFT JOIN projects p ON p.id = j.project_id
    WHERE j.ended_at IS NOT NULL AND j.status IN ('passed', 'failed', 'stopped', 'stopping')
  `).all() as Row[];
  for (const row of jobRows) {
    const atMs = ms(row.ended_at);
    if (!Number.isFinite(atMs) || atMs < cutoffMs) continue;
    const stopped = row.status !== "passed";
    events.push({
      at: String(row.ended_at),
      atMs,
      order: order++,
      kind: stopped ? "job-stopped" : "job-finished",
      title: shortTitle(row.title),
      project: projectOf(row),
      opens: "/work",
    });
  }

  // What a standing job wrote stays here until its conversation is opened, however long that is. One that did not work is news like the rest.
  const standingRows = db.prepare(`
    SELECT s.title AS title, s.chat_id AS chat_id, s.problem AS problem, s.last_at AS last_at, p.name AS project_name
    FROM standing_jobs s
    LEFT JOIN projects p ON p.id = s.project_id
    WHERE s.last_at IS NOT NULL AND s.ended_at IS NULL
      AND ((s.problem IS NOT NULL AND s.problem <> '${BEGUN}') OR (s.last_turn IS NOT s.seen_turn AND EXISTS (SELECT 1 FROM chat_turns t WHERE t.id = s.last_turn AND t.chat_id = s.chat_id)))
  `).all() as Row[];
  for (const row of standingRows) {
    const atMs = ms(row.last_at);
    const failed = row.problem !== null && row.problem !== BEGUN;
    if (!Number.isFinite(atMs) || (failed && atMs < cutoffMs)) continue;
    events.push({
      at: String(row.last_at),
      atMs,
      order: order++,
      kind: failed ? "job-stopped" : "job-finished",
      title: shortTitle(row.title),
      project: projectOf(row),
      opens: failed ? "/work" : `/chat/${String(row.chat_id)}`,
    });
  }

  for (const c of changes) {
    const project = db.prepare("SELECT name AS project_name FROM projects WHERE id = ?").get(c.projectId) as Row | undefined;
    events.push({ at: c.at, atMs: ms(c.at), order: order++, kind: c.failed ? "job-stopped" : "job-finished", title: shortTitle(c.title), project: project === undefined ? null : projectOf(project), opens: c.opens });
  }

  const approvalRows = db.prepare(`
    SELECT a.created_at AS created_at, j.title AS job_title, p.name AS project_name
    FROM approvals a
    JOIN jobs j ON j.id = a.job_id
    LEFT JOIN projects p ON p.id = j.project_id
  `).all() as Row[];
  for (const row of approvalRows) {
    const atMs = ms(row.created_at);
    if (!Number.isFinite(atMs) || atMs < cutoffMs) continue;
    events.push({
      at: String(row.created_at),
      atMs,
      order: order++,
      kind: "approval-asked",
      title: shortTitle(row.job_title),
      project: projectOf(row),
      opens: "/work?filter=needs-you",
    });
  }

  const backupAt = parseIso(lastBackup);
  if (backupAt !== null && Date.parse(backupAt) >= cutoffMs) {
    events.push({
      at: backupAt,
      atMs: Date.parse(backupAt),
      order: order++,
      kind: "backup",
      title: "A backup was made",
      project: null,
      opens: "/system",
    });
  }

  events.sort((a, b) => b.atMs - a.atMs || b.order - a.order);
  return events.slice(0, ACTIVITY_LIMIT).map(({ at, kind, title, project, opens }) => ({
    at, kind, title, project, opens,
  }));
}
