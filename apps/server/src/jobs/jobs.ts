// Jobs in the record: one row per job, kept for good.
import type { DatabaseSync } from "node:sqlite";
import { StepStore } from "./steps.ts";

export type Lane = "research" | "build";
export type JobStatus =
  | "queued"
  | "running"
  | "needs-you"
  | "passed"
  | "failed"
  | "stopping"
  | "stopped";
export type FinishedStatus = "passed" | "failed" | "stopped";
export type JobFilter = "running" | "needs-you" | "finished";

export interface JobInput {
  id: string;
  title: string;
  lane: Lane;
  budgetPence: number;
  projectId?: number;
  model?: string;
  ask?: string;
  /** Numbers of the record items the job is given to read. Written once; never changed. */
  givenItems?: number[];
  /** The owner chose the web for the job to read. Written once; never changed. */
  readsWeb?: boolean;
}

export interface Job {
  id: string;
  title: string;
  lane: Lane;
  status: JobStatus;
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

type Row = Record<string, unknown>;

/** The most items one job may be given: the Workshop's own limit on files. */
export const MAX_GIVEN_ITEMS = 10;

function isGivenList(value: unknown): value is number[] {
  return (
    Array.isArray(value) &&
    value.length >= 1 &&
    value.length <= MAX_GIVEN_ITEMS &&
    value.every((n) => typeof n === "number" && Number.isSafeInteger(n) && n >= 1) &&
    new Set(value).size === value.length
  );
}

function givenText(ids: number[]): string {
  if (!isGivenList(ids)) throw new Error(`a job is given 1 to ${MAX_GIVEN_ITEMS} different items`);
  return JSON.stringify(ids);
}

function toJob(r: Row): Job {
  return {
    id: String(r.id),
    title: String(r.title),
    lane: r.lane as Lane,
    status: r.status as JobStatus,
    projectId: r.project_id == null ? null : Number(r.project_id),
    model: (r.model as string | null) ?? null,
    ask: (r.ask as string | null) ?? null,
    budgetPence: Number(r.budget_pence),
    spentPence: Number(r.spent_pence),
    lastStep: (r.last_step as string | null) ?? null,
    verdict: (r.verdict as string | null) ?? null,
    createdAt: String(r.created_at),
    startedAt: (r.started_at as string | null) ?? null,
    endedAt: (r.ended_at as string | null) ?? null,
  };
}

export class JobStore {
  private readonly db: DatabaseSync;
  private readonly now: () => string;

  constructor(db: DatabaseSync, now?: () => string) {
    this.db = db;
    this.now = now ?? (() => new Date().toISOString());
  }

  create(input: JobInput): Job {
    const given = input.givenItems === undefined ? null : givenText(input.givenItems);
    if (given !== null && input.readsWeb === true) throw new Error("a job reads items or the web, never both");
    this.db.prepare(`
      INSERT INTO jobs (id, title, lane, status, project_id, model, ask, budget_pence, created_at, given_items, reads_web)
      VALUES (?, ?, ?, 'queued', ?, ?, ?, ?, ?, ?, ?)
    `).run(
      input.id,
      input.title,
      input.lane,
      input.projectId ?? null,
      input.model ?? null,
      input.ask ?? null,
      input.budgetPence,
      this.now(),
      given,
      input.readsWeb === true ? 1 : 0,
    );
    return this.get(input.id)!;
  }

  /**
   * The numbers of the record items a job was given to read, in the order chosen; null when it was
   * given none. A list that cannot be read is an error, never "none": a job that was given items
   * must not be sent as if it had been given nothing.
   */
  givenItems(id: string): number[] | null {
    const r = this.db.prepare("SELECT given_items FROM jobs WHERE id = ?").get(id) as Row | undefined;
    if (!r) throw new Error(`no job ${id}`);
    if (r.given_items == null) return null;
    let parsed: unknown;
    try {
      parsed = JSON.parse(String(r.given_items));
    } catch {
      parsed = null;
    }
    if (!isGivenList(parsed)) throw new Error(`what job ${id} was given cannot be read`);
    return parsed;
  }

  /** Whether the owner chose the web for this job to read. */
  readsWeb(id: string): boolean {
    const r = this.db.prepare("SELECT reads_web FROM jobs WHERE id = ?").get(id) as Row | undefined;
    if (!r) throw new Error(`no job ${id}`);
    return Number(r.reads_web) === 1;
  }

  /** Keeps what a job wrote that did not pass its check, once. It never becomes an item of the record. */
  keepUnpassed(id: string, text: string): void {
    this.require(id);
    this.db.prepare("UPDATE jobs SET unpassed = ? WHERE id = ? AND unpassed IS NULL").run(text, id);
  }

  /** What a failed job wrote, or null. Only ever shown with the reason it did not pass. */
  unpassed(id: string): string | null {
    const r = this.db.prepare("SELECT unpassed FROM jobs WHERE id = ? AND status = 'failed'").get(id) as Row | undefined;
    return typeof r?.unpassed === "string" ? r.unpassed : null;
  }

  start(id: string): Job {
    const job = this.require(id);
    if (job.status === "passed" || job.status === "failed" || job.status === "stopped") {
      throw new Error(`job ${id} has finished and cannot restart`);
    }
    if (job.status !== "queued") throw new Error(`job ${id} is ${job.status}, not queued`);
    this.db.prepare("UPDATE jobs SET status = 'running', started_at = ? WHERE id = ?").run(this.now(), id);
    return this.get(id)!;
  }

  step(id: string, line: string): Job {
    this.require(id);
    this.db.exec("BEGIN IMMEDIATE");
    try {
      this.db.prepare("UPDATE jobs SET last_step = ? WHERE id = ?").run(line, id);
      new StepStore(this.db, this.now).add(id, line);
      this.db.exec("COMMIT");
    } catch (error) {
      if (this.db.isTransaction) this.db.exec("ROLLBACK");
      throw error;
    }
    return this.get(id)!;
  }

  spend(id: string, pence: number): Job {
    if (!Number.isInteger(pence) || pence < 0) throw new Error("spend cannot be negative");
    if (!Number.isSafeInteger(this.require(id).spentPence + pence)) throw new Error("spend is too large");
    this.db.prepare("UPDATE jobs SET spent_pence = spent_pence + ? WHERE id = ?").run(pence, id);
    return this.get(id)!;
  }

  waitFor(id: string, why: string): Job {
    const job = this.require(id);
    if (job.status !== "queued" && job.status !== "running") {
      throw new Error(`job ${id} is ${job.status}, not queued or running`);
    }
    this.db.prepare("UPDATE jobs SET status = 'needs-you', last_step = ? WHERE id = ?").run(
      why.slice(0, 200),
      id,
    );
    return this.get(id)!;
  }

  release(id: string): Job {
    const job = this.require(id);
    if (job.status !== "needs-you") {
      throw new Error(`job ${id} is ${job.status}, not needs-you`);
    }
    this.db.prepare("UPDATE jobs SET status = 'queued' WHERE id = ?").run(id);
    return this.get(id)!;
  }

  stopping(id: string): Job {
    const job = this.require(id);
    if (job.status !== "queued" && job.status !== "running" && job.status !== "needs-you") {
      throw new Error(`job ${id} is ${job.status} and cannot stop`);
    }
    this.db.prepare("UPDATE jobs SET status = 'stopping' WHERE id = ?").run(id);
    return this.get(id)!;
  }

  finish(id: string, status: FinishedStatus, verdict: string | null): Job {
    if (status !== "passed" && status !== "failed" && status !== "stopped") {
      throw new Error(`invalid finished status: ${status}`);
    }
    const job = this.require(id);
    if (job.status === "passed" || job.status === "failed" || job.status === "stopped") {
      throw new Error(`job ${id} has already finished`);
    }
    this.db.prepare("UPDATE jobs SET status = ?, verdict = ?, ended_at = ? WHERE id = ?").run(
      status,
      verdict,
      this.now(),
      id,
    );
    return this.get(id)!;
  }

  get(id: string): Job | null {
    const r = this.db.prepare("SELECT * FROM jobs WHERE id = ?").get(id) as Row | undefined;
    return r ? toJob(r) : null;
  }

  list(filter: JobFilter): Job[] {
    const where =
      filter === "running"
        ? "status IN ('queued', 'running', 'stopping')"
        : filter === "needs-you"
          ? "status = 'needs-you'"
          : "status IN ('passed', 'failed', 'stopped')";
    return (this.db.prepare(`SELECT * FROM jobs WHERE ${where} ORDER BY created_at DESC, rowid DESC`).all() as Row[])
      .map(toJob);
  }

  private require(id: string): Job {
    const job = this.get(id);
    if (!job) throw new Error(`no job ${id}`);
    return job;
  }
}
