// The standing jobs: what is asked, when, of which AI, and how the last time went. The answers are kept as a conversation,
// one for each job, so a job knows what it said last time and the owner can ask on from there.
import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { nextTime } from "../../../../packages/shared/src/standing-rule.ts";
import type { StandingRule } from "../../../../packages/shared/src/standing-rule.ts";

export const MOST_STANDING = 30;

export interface StandingJob {
  id: number; title: string; ask: string; projectId: number | null; web: boolean; rule: StandingRule;
  ai: string; aiName: string; chatId: string;
  /** Null until it has worked once: nothing runs by itself before the owner could see what it gives. */
  nextRunAt: string | null;
  paused: boolean; createdAt: string; lastTurn: number | null; lastAt: string | null; problem: string | null;
}

type Row = Record<string, unknown>;
const text = (v: unknown): string | null => (v === null ? null : String(v));

function toJob(r: Row): StandingJob {
  return {
    id: Number(r.id), title: String(r.title), ask: String(r.ask), projectId: r.project_id === null ? null : Number(r.project_id), web: Number(r.web) === 1,
    rule: { every: r.every as StandingRule["every"], day: r.day === null ? null : Number(r.day), hour: Number(r.hour), minute: Number(r.minute) },
    ai: String(r.ai), aiName: String(r.ai_name), chatId: String(r.chat_id), nextRunAt: text(r.next_run_at), paused: Number(r.paused) === 1,
    createdAt: String(r.created_at), lastTurn: r.last_turn === null ? null : Number(r.last_turn), lastAt: text(r.last_at), problem: text(r.problem),
  };
}

const newChat = (): string => `standing-${randomUUID()}`;

export class StandingStore {
  private readonly db: DatabaseSync;
  private readonly now: () => Date;

  constructor(db: DatabaseSync, now: () => Date) { this.db = db; this.now = now; }

  list(): StandingJob[] {
    return (this.db.prepare("SELECT * FROM standing_jobs WHERE ended_at IS NULL ORDER BY title, id").all() as Row[]).map(toJob);
  }

  /** One that has not been ended. */
  get(id: number): StandingJob | null {
    const r = this.db.prepare("SELECT * FROM standing_jobs WHERE id = ? AND ended_at IS NULL").get(id) as Row | undefined;
    return r === undefined ? null : toJob(r);
  }

  add(j: Pick<StandingJob, "title" | "ask" | "projectId" | "web" | "rule" | "ai" | "aiName">): StandingJob {
    const id = Number(this.db.prepare(`INSERT INTO standing_jobs (title, ask, project_id, web, every, day, hour, minute, ai, ai_name, chat_id, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(j.title, j.ask, j.projectId, j.web ? 1 : 0, j.rule.every, j.rule.day, j.rule.hour, j.rule.minute, j.ai, j.aiName, newChat(), this.now().toISOString()).lastInsertRowid);
    return this.get(id)!;
  }

  /** The one that has waited longest, among those whose time has come. */
  due(): StandingJob | null {
    const r = this.db.prepare("SELECT * FROM standing_jobs WHERE ended_at IS NULL AND paused = 0 AND next_run_at <= ? ORDER BY next_run_at, id LIMIT 1").get(this.now().toISOString()) as Row | undefined;
    return r === undefined ? null : toJob(r);
  }

  /** How it went, and after how long it is tried again when that is sooner than its next time. A time that was missed while the computer was off is made up once, not once for each. */
  ran(id: number, turn: number | null, problem: string | null, againMs: number | null = null): void {
    const job = this.get(id);
    if (job === null) return;
    const started = job.nextRunAt !== null || problem === null;
    const next = nextTime(job.rule, this.now()).getTime();
    const at = againMs === null ? next : Math.min(next, this.now().getTime() + againMs);
    this.db.prepare("UPDATE standing_jobs SET last_turn = COALESCE(?, last_turn), last_at = ?, problem = ?, next_run_at = ? WHERE id = ?")
      .run(turn, this.now().toISOString(), problem === null ? null : problem.slice(0, 500), started ? new Date(at).toISOString() : null, id);
  }

  pause(id: number, paused: boolean): void {
    const job = this.get(id);
    if (job === null) return;
    // A time that passed while it was paused is not made up.
    const next = job.nextRunAt === null ? null : nextTime(job.rule, this.now()).toISOString();
    this.db.prepare("UPDATE standing_jobs SET paused = ?, next_run_at = ? WHERE id = ?").run(paused ? 1 : 0, next, id);
  }

  /** Its answers stay in Chat until the owner deletes them there. */
  end(id: number): boolean {
    return this.db.prepare("UPDATE standing_jobs SET ended_at = ?, next_run_at = NULL WHERE id = ? AND ended_at IS NULL").run(this.now().toISOString(), id).changes > 0;
  }

  /** Its conversation was opened, so what it wrote last has been read. */
  seen(chatId: string): void {
    this.db.prepare("UPDATE standing_jobs SET seen_turn = last_turn WHERE chat_id = ?").run(chatId);
  }

  /** A new conversation, when the old one is full. */
  fresh(id: number): string {
    const chatId = newChat();
    this.db.prepare("UPDATE standing_jobs SET chat_id = ? WHERE id = ?").run(chatId, id);
    return chatId;
  }
}
