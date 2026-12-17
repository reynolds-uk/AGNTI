// A job's steps in the record: each line kept, oldest first. Steps never change and are never deleted.
import type { DatabaseSync } from "node:sqlite";

interface Step {
  at: string;
  line: string;
}

type Row = Record<string, unknown>;

export class StepStore {
  private readonly db: DatabaseSync;
  private readonly now: () => string;

  constructor(db: DatabaseSync, now?: () => string) {
    this.db = db;
    this.now = now ?? (() => new Date().toISOString());
  }

  add(jobId: string, line: string): void {
    if (line.trim().length === 0) throw new Error("a job step cannot be empty");
    const kept = line.length > 300 ? `${line.slice(0, 299)}…` : line;
    this.db.prepare("INSERT INTO job_steps (job_id, at, line) VALUES (?, ?, ?)").run(jobId, this.now(), kept);
  }

  forJob(jobId: string, limit = 200): Step[] {
    const n = Math.max(0, Math.floor(limit));
    if (n === 0) return [];
    const rows = this.db.prepare(`
      SELECT at, line FROM (
        SELECT id, at, line FROM job_steps WHERE job_id = ? ORDER BY id DESC LIMIT ?
      ) ORDER BY id ASC
    `).all(jobId, n) as Row[];
    return rows.map((r) => ({ at: String(r.at), line: String(r.line) }));
  }
}
