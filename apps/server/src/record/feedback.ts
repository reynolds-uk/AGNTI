// Feedback in the record: one row per "this was wrong" from the owner.
import type { DatabaseSync } from "node:sqlite";

export type FeedbackKind = "answer" | "job" | "screen";

export interface FeedbackInput {
  kind: FeedbackKind;
  about?: string;
  note?: string;
}

export interface Feedback {
  id: number;
  kind: FeedbackKind;
  about: string | null;
  note: string | null;
  createdAt: string;
  closedAt: string | null;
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
    return this.get(Number(result.lastInsertRowid))!;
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
}
