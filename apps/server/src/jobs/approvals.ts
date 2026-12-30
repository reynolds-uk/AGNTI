// Approvals in the record: one row per spend that needs the owner's yes.
import type { DatabaseSync } from "node:sqlite";
import { decide } from "../../../../packages/shared/src/approval.ts";
import type { ApprovalRequest, ApprovalState } from "../../../../packages/shared/src/approval.ts";

export type ApprovalAnswer = "approve" | "decline";
export type ApprovalHow = "passkey" | "session";

export interface ApprovalInput {
  id: string;
  jobId: string;
  amountPence: number;
  reason: string;
  expiresAt: string;
}

export interface Approval {
  id: string;
  jobId: string;
  kind: "spend";
  amountPence: number;
  reason: string;
  state: ApprovalState;
  createdAt: string;
  expiresAt: string;
  answeredAt: string | null;
  answeredHow: ApprovalHow | null;
}

type Row = Record<string, unknown>;

function toApproval(r: Row): Approval {
  return {
    id: String(r.id),
    jobId: String(r.job_id),
    kind: r.kind as "spend",
    amountPence: Number(r.amount_pence),
    reason: String(r.reason),
    state: r.state as ApprovalState,
    createdAt: String(r.created_at),
    expiresAt: String(r.expires_at),
    answeredAt: (r.answered_at as string | null) ?? null,
    answeredHow: (r.answered_how as ApprovalHow | null) ?? null,
  };
}

function toRequest(a: Approval): ApprovalRequest {
  return {
    id: a.id,
    jobId: a.jobId,
    kind: a.kind,
    amountMinor: a.amountPence,
    currency: "GBP",
    reason: a.reason,
    createdAt: a.createdAt,
    expiresAt: a.expiresAt,
  };
}

export class ApprovalStore {
  private readonly db: DatabaseSync;
  private readonly now: () => string;

  constructor(db: DatabaseSync, now?: () => string) {
    this.db = db;
    this.now = now ?? (() => new Date().toISOString());
  }

  create(input: ApprovalInput): Approval {
    this.db.prepare(`
      INSERT INTO approvals (id, job_id, kind, amount_pence, reason, state, created_at, expires_at)
      VALUES (?, ?, 'spend', ?, ?, 'waiting', ?, ?)
    `).run(
      input.id,
      input.jobId,
      input.amountPence,
      input.reason,
      this.now(),
      input.expiresAt,
    );
    return this.get(input.id)!;
  }

  get(id: string): Approval | null {
    const r = this.db.prepare("SELECT * FROM approvals WHERE id = ?").get(id) as Row | undefined;
    return r ? toApproval(r) : null;
  }

  /** Those that can still be answered. When the job was stopped there is nothing left to say yes to. */
  waiting(nowIso: string): Approval[] {
    const rows = this.db
      .prepare("SELECT * FROM approvals WHERE state = 'waiting' AND job_id NOT IN (SELECT id FROM jobs WHERE status IN ('stopping', 'stopped', 'passed', 'failed')) ORDER BY created_at ASC, rowid ASC")
      .all() as Row[];
    const now = Date.parse(nowIso);
    return rows.map(toApproval).filter((a) => Date.parse(a.expiresAt) > now);
  }

  forJob(jobId: string): Approval[] {
    return (this.db
      .prepare("SELECT * FROM approvals WHERE job_id = ? ORDER BY created_at ASC, rowid ASC")
      .all(jobId) as Row[])
      .map(toApproval);
  }

  answer(id: string, answer: ApprovalAnswer, how: ApprovalHow): Approval {
    const approval = this.get(id);
    if (!approval) throw new Error(`no approval ${id}`);
    if (approval.state !== "waiting") throw new Error("this was already answered");
    const now = this.now();
    const state = decide(approval.state, answer, now, toRequest(approval));
    this.db
      .prepare("UPDATE approvals SET state = ?, answered_at = ?, answered_how = ? WHERE id = ?")
      .run(state, now, how, id);
    return this.get(id)!;
  }
}
