// The standing jobs: what is asked, when, of which AI, and how the last time went. The answers are kept as a conversation,
// one for each job, so a job knows what it said last time and the owner can ask on from there.
import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { nextTime } from "../../../../packages/shared/src/standing-rule.ts";
import type { StandingRule } from "../../../../packages/shared/src/standing-rule.ts";

export const MOST_STANDING = 30;
export const AGAIN_MS = 60 * 60_000;
/** Stands where a problem would while a job is being done. It is nothing to tell the owner. */
export const BEGUN = "begun";
export const CUT_WORDS = "AGNTI was restarted while this was being done.";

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
    rule: { every: Number(r.once) === 1 ? "once" : r.every as StandingRule["every"], day: r.day === null ? null : Number(r.day), hour: Number(r.hour), minute: Number(r.minute) },
    ai: String(r.ai), aiName: String(r.ai_name), chatId: String(r.chat_id), nextRunAt: text(r.next_run_at), paused: Number(r.paused) === 1,
    createdAt: String(r.created_at), lastTurn: r.last_turn === null ? null : Number(r.last_turn), lastAt: text(r.last_at), problem: r.problem === BEGUN ? null : text(r.problem),
  };
}

/** How a rule stands in the table. */
const kept = (r: StandingRule): [every: string, once: number] => (r.every === "once" ? ["day", 1] : [r.every, 0]);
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

  /** The one that writes in this conversation, also when it was ended since. */
  inChat(chatId: string): StandingJob | null {
    const r = this.db.prepare("SELECT * FROM standing_jobs WHERE chat_id = ?").get(chatId) as Row | undefined;
    return r === undefined ? null : toJob(r);
  }

  add(j: Pick<StandingJob, "title" | "ask" | "projectId" | "web" | "rule" | "ai" | "aiName">): StandingJob {
    const id = Number(this.db.prepare(`INSERT INTO standing_jobs (title, ask, project_id, web, every, day, hour, minute, ai, ai_name, chat_id, created_at, once, next_run_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(j.title, j.ask, j.projectId, j.web ? 1 : 0, kept(j.rule)[0], j.rule.day, j.rule.hour, j.rule.minute, j.ai, j.aiName, newChat(), this.now().toISOString(), kept(j.rule)[1],
        // One that is done once has nothing to show before its time.
        j.rule.every === "once" ? nextTime(j.rule, this.now()).toISOString() : null).lastInsertRowid);
    return this.get(id)!;
  }

  /** Its first answer was there before it was made, and was read. So it has worked once, and waits for its time. */
  began(id: number, turn: number, at: string): void {
    const job = this.get(id);
    if (job === null) return;
    this.db.prepare("UPDATE standing_jobs SET last_turn = ?, seen_turn = ?, last_at = ?, next_run_at = ? WHERE id = ?").run(turn, turn, at, nextTime(job.rule, this.now()).toISOString(), id);
  }

  /** The one that has waited longest, among those whose time has come. */
  due(): StandingJob | null {
    const r = this.db.prepare("SELECT * FROM standing_jobs WHERE ended_at IS NULL AND paused = 0 AND next_run_at <= ? ORDER BY next_run_at, id LIMIT 1").get(this.now().toISOString()) as Row | undefined;
    return r === undefined ? null : toJob(r);
  }

  /**
   * Written down before anything is asked: that it was begun, and when it runs next. Whatever stops AGNTI halfway, the job is
   * not asked again a minute later, but once more in an hour, and after that at its next time. False when its time was taken
   * already, by another AGNTI on the same record. Gives back when it was begun.
   */
  take(job: StandingJob): { ok: boolean; came: number } {
    const now = this.now().getTime();
    const came = job.nextRunAt === null ? Number.NaN : Date.parse(job.nextRunAt);
    // A mark that is still there is from a run that never came to its end, and counts as one that failed.
    const failed = job.problem !== null || this.db.prepare("SELECT 1 FROM standing_jobs WHERE id = ? AND problem = ?").get(job.id, BEGUN) !== undefined;
    // One that is run by hand before its time keeps that time.
    if (!(came <= now)) return { ok: this.db.prepare("UPDATE standing_jobs SET problem = ? WHERE id = ?").run(BEGUN, job.id).changes > 0, came: now };
    const next = Math.min(nextTime(job.rule, this.now()).getTime(), failed ? Infinity : now + AGAIN_MS);
    return { ok: this.db.prepare("UPDATE standing_jobs SET problem = ?, next_run_at = ? WHERE id = ? AND next_run_at = ?").run(BEGUN, new Date(next).toISOString(), job.id, job.nextRunAt).changes > 0, came: now };
  }

  /** Called once at the start: a job that AGNTI went down in says so. */
  cut(): void {
    this.db.prepare("UPDATE standing_jobs SET problem = ?, last_at = ? WHERE problem = ?").run(CUT_WORDS, this.now().toISOString(), BEGUN);
  }

  /** A next time further off than its rule allows was worked out while the clock was wrong. */
  mend(): void {
    for (const job of this.list()) {
      if (job.nextRunAt === null) continue;
      const next = nextTime(job.rule, this.now());
      if (Date.parse(job.nextRunAt) > nextTime(job.rule, next).getTime()) this.db.prepare("UPDATE standing_jobs SET next_run_at = ? WHERE id = ?").run(next.toISOString(), job.id);
    }
  }

  /** How it went, and after how long it is tried again when that is sooner than its next time. A time that was missed while the computer was off is made up once, not once for each. */
  ran(id: number, turn: number | null, problem: string | null, againMs: number | null = null, came = 0, byHand = false): void {
    const job = this.get(id);
    if (job === null) return;
    // What is done once keeps the time that was set, when the owner tried it before and it did not work or was stopped.
    const waits = byHand && problem !== null && job.rule.every === "once" && job.nextRunAt !== null && Date.parse(job.nextRunAt) > this.now().getTime();
    const started = job.nextRunAt !== null || problem === null;
    // A clock that was put back while it was asked does not bring the same time round again.
    const next = nextTime(job.rule, new Date(Math.max(this.now().getTime(), came))).getTime();
    const at = againMs === null ? next : Math.min(next, this.now().getTime() + againMs);
    this.db.prepare("UPDATE standing_jobs SET last_turn = COALESCE(?, last_turn), last_at = ?, problem = ?, next_run_at = ? WHERE id = ?")
      .run(turn, this.now().toISOString(), problem === null ? null : problem.slice(0, 500), waits ? job.nextRunAt : started && (job.rule.every !== "once" || againMs !== null) ? new Date(at).toISOString() : null, id);
  }

  /** The owner changed what it does or when. A new time counts from now. One that never worked still waits for that. */
  change(id: number, j: Pick<StandingJob, "title" | "ask" | "projectId" | "rule" | "ai" | "aiName">): void {
    const job = this.get(id);
    if (job === null) return;
    const same = (["every", "day", "hour", "minute"] as const).every((k) => job.rule[k] === j.rule[k]);
    const once = j.rule.every === "once" || job.rule.every === "once";
    // One that is done is not done again because its name was changed.
    const over = same && job.nextRunAt === null && job.lastAt !== null && job.problem === null && j.ask === job.ask && j.projectId === job.projectId && j.ai === job.ai;
    const next = job.nextRunAt === null && (!once || over) ? null : same && job.nextRunAt !== null ? job.nextRunAt : nextTime(j.rule, this.now()).toISOString();
    this.db.prepare("UPDATE standing_jobs SET title = ?, ask = ?, project_id = ?, every = ?, day = ?, hour = ?, minute = ?, ai = ?, ai_name = ?, next_run_at = ?, once = ? WHERE id = ?")
      .run(j.title, j.ask, j.projectId, kept(j.rule)[0], j.rule.day, j.rule.hour, j.rule.minute, j.ai, j.aiName, next, kept(j.rule)[1], id);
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
    // What is done once is over when it has been read. Its answer stays in Chat.
    this.db.prepare("UPDATE standing_jobs SET ended_at = ? WHERE chat_id = ? AND once = 1 AND ended_at IS NULL AND next_run_at IS NULL AND problem IS NULL AND last_turn IS NOT NULL").run(this.now().toISOString(), chatId);
  }

  /** How many of its answers were written since its conversation was last opened. */
  unread(id: number): number {
    const r = this.db.prepare(`SELECT count(*) AS n FROM chat_turns t JOIN standing_jobs s ON s.chat_id = t.chat_id WHERE s.id = ? AND t.state = 'done' AND t.id > COALESCE(s.seen_turn, 0)`).get(id) as { n: number };
    return Number(r.n);
  }

  /** A new conversation, when the old one is full. */
  fresh(id: number): string {
    const chatId = newChat();
    this.db.prepare("UPDATE standing_jobs SET chat_id = ? WHERE id = ?").run(chatId, id);
    return chatId;
  }
}
