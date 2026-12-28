// Feedback in the record: one row per "this was wrong" from the owner.
import type { DatabaseSync } from "node:sqlite";

export type FeedbackKind = "answer" | "job" | "screen";

export interface FeedbackInput {
  kind: FeedbackKind;
  about?: string;
  note?: string;
  /** What was asked, when the caller knows it separately from `about`. */
  asked?: string;
  /** Another name for `asked`. */
  question?: string;
  /** What was answered, kept whole here and cut to 400 characters in the miss list. */
  answered?: string;
  /** Another name for `answered`. */
  answer?: string;
  /** The model that answered, when known. */
  model?: string;
}

export interface Feedback {
  id: number;
  kind: FeedbackKind;
  about: string | null;
  note: string | null;
  createdAt: string;
  closedAt: string | null;
}

export interface Miss extends Feedback {
  asked: string | null;
  answered: string | null;
  model: string | null;
}

type Row = Record<string, unknown>;

const KINDS: readonly FeedbackKind[] = ["answer", "job", "screen"];

function toFeedback(r: Row): Feedback {
  return {
    id: Number(r.id),
    kind: r.kind as FeedbackKind,
    about: (r.about as string | null) ?? null,
    note: (r.note as string | null) ?? null,
    createdAt: String(r.created_at),
    closedAt: (r.closed_at as string | null) ?? null,
  };
}

function text(value: string | undefined, max: number, label: string): string | null {
  if (value === undefined) return null;
  const trimmed = value.trim();
  if (trimmed.length > max) throw new Error(`${label} is longer than ${max} characters`);
  return trimmed.length === 0 ? null : trimmed;
}

function optional(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const s = String(value).trim();
  return s.length === 0 ? null : s;
}

export class FeedbackStore {
  private readonly db: DatabaseSync;
  private readonly now: () => string;

  constructor(db: DatabaseSync, now?: () => string) {
    this.db = db;
    this.now = now ?? (() => new Date().toISOString());
  }

  add(input: FeedbackInput): Feedback {
    if (!KINDS.includes(input.kind)) throw new Error(`unknown feedback kind: ${String(input.kind)}`);
    const about = text(input.about, 120, "about");
    const note = text(input.note, 500, "note");
    const asked = text(input.asked ?? input.question, 4000, "asked");
    const answered = text(input.answered ?? input.answer, 20000, "answered");
    const model = text(input.model, 200, "model");
    const now = this.now();
    const since = new Date(Date.parse(now) - 24 * 3600_000).toISOString();
    const recent = this.db
      .prepare("SELECT COUNT(*) AS n FROM feedback WHERE created_at > ?")
      .get(since) as Row;
    if (Number(recent.n) >= 100) {
      const error = new Error("100 notes today is the limit");
      error.name = "FeedbackLimit";
      throw error;
    }
    const result = this.db.prepare(`
      INSERT INTO feedback (kind, about, note, created_at)
      VALUES (?, ?, ?, ?)
    `).run(input.kind, about, note, now);
    const id = Number(result.lastInsertRowid);
    if (asked !== null || answered !== null || model !== null) {
      this.ensureDetailTable();
      this.db.prepare(`
        INSERT OR REPLACE INTO feedback_context (feedback_id, asked, answered, model)
        VALUES (?, ?, ?, ?)
      `).run(id, asked, answered, model);
    }
    return this.get(id)!;
  }

  get(id: number): Feedback | null {
    const r = this.db.prepare("SELECT * FROM feedback WHERE id = ?").get(id) as Row | undefined;
    return r ? toFeedback(r) : null;
  }

  open(): Feedback[] {
    return (this.db
      .prepare("SELECT * FROM feedback WHERE closed_at IS NULL ORDER BY created_at DESC, id DESC")
      .all() as Row[])
      .map(toFeedback);
  }

  close(id: number): Feedback | null {
    const now = this.now();
    this.db
      .prepare("UPDATE feedback SET closed_at = ? WHERE id = ? AND closed_at IS NULL")
      .run(now, id);
    return this.get(id);
  }

  countOpen(): number {
    const r = this.db
      .prepare("SELECT COUNT(*) AS n FROM feedback WHERE closed_at IS NULL")
      .get() as Row;
    return Number(r.n);
  }

  private ensureDetailTable(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS feedback_context (
        feedback_id INTEGER PRIMARY KEY,
        asked       TEXT,
        answered    TEXT,
        model       TEXT
      ) STRICT
    `);
  }
}

function tableColumns(db: DatabaseSync, table: string): Set<string> {
  return new Set(
    (db.prepare(`PRAGMA table_info(${table})`).all() as Row[]).map((row) => String(row.name)),
  );
}

function hasTable(db: DatabaseSync, table: string): boolean {
  return Boolean(
    db.prepare("SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = ?").get(table),
  );
}

/**
 * Every miss in the record, newest first, with what the record knows about the
 * question, answer and model. Reads only: it creates no table and changes nothing.
 */
export function listMisses(db: DatabaseSync, opts: { since?: string } = {}): Miss[] {
  const columns = tableColumns(db, "feedback");
  const askedColumn = ["asked", "question"].find((name) => columns.has(name));
  const answeredColumn = ["answered", "answer"].find((name) => columns.has(name));
  const modelColumn = ["model"].find((name) => columns.has(name));

  const detailColumns = hasTable(db, "feedback_context")
    ? tableColumns(db, "feedback_context")
    : new Set<string>();
  const detailAsked = ["asked", "question"].find((name) => detailColumns.has(name));
  const detailAnswered = ["answered", "answer"].find((name) => detailColumns.has(name));
  const detailModel = ["model"].find((name) => detailColumns.has(name));
  const detailStmt = detailColumns.has("feedback_id") && (detailAsked || detailAnswered || detailModel)
    ? db.prepare(`
        SELECT
          ${detailAsked ? `"${detailAsked}" AS asked` : "NULL AS asked"},
          ${detailAnswered ? `"${detailAnswered}" AS answered` : "NULL AS answered"},
          ${detailModel ? `"${detailModel}" AS model` : "NULL AS model"}
        FROM feedback_context WHERE feedback_id = ?
      `)
    : null;

  const jobColumns = hasTable(db, "jobs") ? tableColumns(db, "jobs") : new Set<string>();
  const jobsReadable = ["id", "title", "created_at"].every((name) => jobColumns.has(name));
  const jobSelect = [
    jobColumns.has("ask") ? "ask" : "NULL AS ask",
    jobColumns.has("verdict") ? "verdict" : "NULL AS verdict",
    jobColumns.has("last_step") ? "last_step" : "NULL AS last_step",
    jobColumns.has("model") ? "model" : "NULL AS model",
  ].join(", ");
  const jobById = jobsReadable
    ? db.prepare(`SELECT ${jobSelect} FROM jobs WHERE id = ?`)
    : null;
  const jobByTitle = jobsReadable
    ? db.prepare(
      `SELECT ${jobSelect} FROM jobs WHERE title = ? ORDER BY created_at DESC LIMIT 1`,
    )
    : null;

  let rows = db.prepare("SELECT * FROM feedback ORDER BY created_at DESC, id DESC").all() as Row[];
  if (opts.since !== undefined) {
    const from = Date.parse(`${opts.since}T00:00:00.000Z`);
    rows = rows.filter((row) => {
      const at = Date.parse(String(row.created_at));
      return Number.isNaN(at) || at >= from;
    });
  }

  return rows.map((row) => {
    const f = toFeedback(row);
    const detail = (detailStmt?.get(f.id) as Row | undefined) ?? {};
    const explicitAsked =
      optional(detail.asked) ?? (askedColumn ? optional(row[askedColumn]) : null);
    const explicitAnswered =
      optional(detail.answered) ?? (answeredColumn ? optional(row[answeredColumn]) : null);
    const explicitModel =
      optional(detail.model) ?? (modelColumn ? optional(row[modelColumn]) : null);

    let asked = explicitAsked;
    let answered = explicitAnswered;
    let model = explicitModel;

    if (f.kind === "job" && f.about && jobById && jobByTitle) {
      const job = (jobById.get(f.about) ?? jobByTitle.get(f.about)) as Row | undefined;
      if (job) {
        asked = asked ?? optional(job.ask);
        answered = answered ?? optional(job.verdict) ?? optional(job.last_step);
        model = model ?? optional(job.model);
      }
    }

    return {
      ...f,
      asked: asked ?? f.about,
      answered,
      model,
    };
  });
}
