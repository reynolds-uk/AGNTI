import type { DatabaseSync } from "node:sqlite";
import { nextRun, parseSchedule } from "../../../../packages/shared/src/schedule.ts";
import type { Schedule as ScheduleRule } from "../../../../packages/shared/src/schedule.ts";

export type Schedule = {
  id: number;
  title: string;
  lane: "research" | "build";
  ask: string;
  budgetPence: number;
  rule: string;
  nextRunAt: string;
  lastJobId: string | null;
  paused: boolean;
  createdAt: string;
  endedAt: string | null;
};

type ScheduleRow = {
  id: number;
  title: string;
  lane: "research" | "build";
  ask: string;
  budget_pence: number;
  rule: string;
  next_run_at: string;
  last_job_id: string | null;
  paused: number;
  created_at: string;
  ended_at: string | null;
};

function fromRow(row: ScheduleRow): Schedule {
  return {
    id: row.id,
    title: row.title,
    lane: row.lane,
    ask: row.ask,
    budgetPence: row.budget_pence,
    rule: row.rule,
    nextRunAt: row.next_run_at,
    lastJobId: row.last_job_id,
    paused: row.paused === 1,
    createdAt: row.created_at,
    endedAt: row.ended_at,
  };
}

function following(rule: string, after: Date): string {
  const parsed = parseSchedule(rule);
  if (!parsed.ok) throw new Error(parsed.error);
  return nextRun(parsed.schedule as ScheduleRule, after).toISOString();
}

export class ScheduleStore {
  private db: DatabaseSync;
  private now: () => string;

  constructor(db: DatabaseSync, now?: () => string) {
    this.db = db;
    this.now = now ?? (() => new Date().toISOString());
  }

  get database(): DatabaseSync {
    return this.db;
  }

  add({ title, lane, ask, budgetPence, rule }: {
    title: string;
    lane: Schedule["lane"];
    ask: string;
    budgetPence: number;
    rule: string;
  }): Schedule {
    const parsed = parseSchedule(rule);
    if (!parsed.ok) throw new Error(parsed.error);
    const createdAt = this.now();
    const nextRunAt = nextRun(parsed.schedule, new Date(createdAt)).toISOString();
    const result = this.db.prepare(
      `INSERT INTO schedules (title, lane, ask, budget_pence, rule, next_run_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(title, lane, ask, budgetPence, rule, nextRunAt, createdAt);
    return this.require(Number(result.lastInsertRowid));
  }

  get(id: number): Schedule | null {
    const row = this.db.prepare("SELECT * FROM schedules WHERE id = ?").get(id) as ScheduleRow | undefined;
    return row ? fromRow(row) : null;
  }

  list(): Schedule[] {
    const rows = this.db.prepare(
      "SELECT * FROM schedules WHERE ended_at IS NULL ORDER BY next_run_at, id",
    ).all() as ScheduleRow[];
    return rows.map(fromRow);
  }

  due(nowIso: string): Schedule[] {
    const rows = this.db.prepare(
      `SELECT * FROM schedules
       WHERE ended_at IS NULL AND paused = 0 AND next_run_at <= ?
       ORDER BY next_run_at, id`,
    ).all(nowIso) as ScheduleRow[];
    return rows.map(fromRow);
  }

  ran(id: number, jobId: string | null, now: Date): Schedule {
    const current = this.require(id);
    if (current.endedAt) throw new Error("An ended schedule cannot run");
    const nextRunAt = following(current.rule, now);
    this.db.prepare(
      "UPDATE schedules SET last_job_id = ?, next_run_at = ? WHERE id = ?",
    ).run(jobId, nextRunAt, id);
    return this.require(id);
  }

  pause(id: number, paused: boolean): Schedule {
    const current = this.require(id);
    if (current.endedAt) throw new Error("An ended schedule cannot be paused");
    this.db.prepare("UPDATE schedules SET paused = ? WHERE id = ?").run(paused ? 1 : 0, id);
    return this.require(id);
  }

  end(id: number): Schedule {
    const current = this.require(id);
    if (current.endedAt) return current;
    this.db.prepare("UPDATE schedules SET ended_at = ? WHERE id = ?").run(this.now(), id);
    return this.require(id);
  }

  private require(id: number): Schedule {
    const schedule = this.get(id);
    if (!schedule) throw new Error("Schedule not found");
    return schedule;
  }
}
