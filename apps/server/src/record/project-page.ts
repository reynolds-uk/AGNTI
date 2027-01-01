// One project's own page: what it holds, what is due, what happened and what is running.
// Plain reads from the record; nothing here is written and no model is involved.
import type { DatabaseSync } from "node:sqlite";
import type { Item, Life, ProjectSummary, RecordStore } from "./record.ts";
import { activePromiseActions } from "./promise-actions.ts";
import { dueDate } from "../../../../packages/shared/src/due.ts";

type Row = Record<string, unknown>;

export const PROJECT_PAGE_RECENT_LIMIT = 5;

export interface ProjectPageDue {
  id: number;
  text: string;
  /** Local calendar day, YYYY-MM-DD. */
  due: string;
}

export interface ProjectPageJob {
  id: string;
  title: string;
  lane: "research" | "build";
  status: "queued" | "running" | "needs-you" | "stopping";
  projectId: number | null;
  model: string | null;
  ask: string | null;
  budgetPence: number;
  spentPence: number;
  lastStep: string | null;
  verdict: string | null;
  createdAt: string;
  startedAt: string | null;
  endedAt: string | null;
}

export interface ProjectPageSummary extends ProjectSummary {
  lastChanged: string;
}

export interface ProjectPage {
  project: ProjectPageSummary;
  /** Promises with a due day, earliest day first, so overdue promises come first. */
  due: ProjectPageDue[];
  /** Promises that name no day, the newest first. */
  undated: { id: number; text: string }[];
  /** The project's five newest current items, newest first, each with its source. */
  recent: Item[];
  /** Jobs still running or waiting for the owner. */
  jobs: {
    running: ProjectPageJob[];
    waiting: ProjectPageJob[];
  };
  /** The same moment as project.lastChanged, for callers reading it at the top level. */
  lastChanged: string;
}

function timeMs(value: unknown): number {
  return typeof value === "string" ? Date.parse(value) : Number.NaN;
}

function projectCreatedAt(db: DatabaseSync, projectId: number): string {
  const row = db.prepare("SELECT created_at FROM projects WHERE id = ?").get(projectId) as Row | undefined;
  return typeof row?.created_at === "string" ? row.created_at : "";
}

function lastChangedFor(store: RecordStore, projectId: number): string {
  // The same as on the list of projects: a question asked in it counts as well.
  const row = store.db.prepare(`
    SELECT MAX(at) AS changed_at FROM (
      SELECT MAX(imported_at) AS at FROM records
        WHERE project_id = ? AND retracted_at IS NULL AND superseded_by IS NULL AND confidential = 0
      UNION ALL SELECT MAX(asked_at) AS at FROM chat_turns WHERE project_id = ?)
  `).get(projectId, projectId) as Row | undefined;
  const newest = typeof row?.changed_at === "string" && Number.isFinite(timeMs(row.changed_at))
    ? row.changed_at
    : "";
  const created = projectCreatedAt(store.db, projectId);
  if (newest === "") return Number.isFinite(timeMs(created)) ? created : "";
  if (created === "" || !Number.isFinite(timeMs(created))) return newest;
  return timeMs(newest) >= timeMs(created) ? newest : created;
}

function promisesOpen(store: RecordStore, projectId: number): Pick<ProjectPage, "due" | "undated"> {
  const actions = activePromiseActions(store.db);
  const rows = store.db.prepare(`
    SELECT id, text, imported_at
    FROM records
    WHERE project_id = ?
      AND kind = 'commitment'
      AND superseded_by IS NULL
      AND retracted_at IS NULL
      AND confidential = 0
    ORDER BY CASE WHEN julianday(imported_at) IS NULL THEN 1 ELSE 0 END,
             julianday(imported_at) DESC, id DESC
  `).all(projectId) as Row[];
  const due: ProjectPageDue[] = [], undated: ProjectPage["undated"] = [];
  for (const row of rows) {
    const id = Number(row.id);
    if (!Number.isSafeInteger(id) || id < 1) continue;
    const state = actions.get(id);
    if (state?.done) continue;
    const text = String(row.text ?? "");
    const savedMs = timeMs(row.imported_at);
    const saved = new Date(Number.isFinite(savedMs) ? savedMs : 0);
    const day = state?.due ?? dueDate(text, saved);
    if (day === null) undated.push({ id, text });
    else due.push({ id, text, due: day });
  }
  due.sort((a, b) => a.due.localeCompare(b.due) || a.id - b.id);
  return { due, undated };
}

function jobOf(row: Row): ProjectPageJob {
  return {
    id: String(row.id),
    title: String(row.title),
    lane: row.lane === "build" ? "build" : "research",
    status: row.status as ProjectPageJob["status"],
    projectId: row.project_id == null ? null : Number(row.project_id),
    model: (row.model as string | null) ?? null,
    ask: (row.ask as string | null) ?? null,
    budgetPence: Number(row.budget_pence ?? 0),
    spentPence: Number(row.spent_pence ?? 0),
    lastStep: (row.last_step as string | null) ?? null,
    verdict: (row.verdict as string | null) ?? null,
    createdAt: String(row.created_at ?? ""),
    startedAt: (row.started_at as string | null) ?? null,
    endedAt: (row.ended_at as string | null) ?? null,
  };
}

function projectJobs(store: RecordStore, projectId: number): ProjectPage["jobs"] {
  const rows = store.db.prepare(`
    SELECT * FROM jobs
    WHERE project_id = ?
      AND status IN ('queued', 'running', 'stopping', 'needs-you')
    ORDER BY created_at DESC, rowid DESC
  `).all(projectId) as Row[];
  const running: ProjectPageJob[] = [];
  const waiting: ProjectPageJob[] = [];
  for (const row of rows) {
    const job = jobOf(row);
    if (job.status === "needs-you") waiting.push(job);
    else running.push(job);
  }
  return { running, waiting };
}

/**
 * One project's page data, or null when no project has that number.
 * Confidential items are left out, as they are from the project list and counts.
 */
export function projectPage(store: RecordStore, projectId: number, _now: Date = new Date()): ProjectPage | null {
  if (!store || typeof store !== "object" || !store.db || typeof store.db.prepare !== "function") return null;
  const base = store.getProject(projectId);
  if (base === null) return null;
  const lastChanged = lastChangedFor(store, projectId);
  const project: ProjectPageSummary = {
    id: base.id,
    name: base.name,
    life: base.life as Life,
    counts: base.counts,
    total: base.total,
    lastChanged,
  };
  return {
    project,
    ...promisesOpen(store, projectId),
    recent: store.listProjectItems(projectId, { limit: PROJECT_PAGE_RECENT_LIMIT }),
    jobs: projectJobs(store, projectId),
    lastChanged,
  };
}

/** Another name for the same read, when a caller is not a screen. */
export const buildProjectPage = projectPage;
