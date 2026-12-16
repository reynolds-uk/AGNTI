// Starting a job from a request: make the row, and ask for a yes when it may spend money.
import { ApprovalStore } from "./approvals.ts";
import { newJobId } from "./ids.ts";
import { JobStore } from "./jobs.ts";
import type { Job } from "./jobs.ts";

export interface StartInput {
  title: string;
  lane: "research" | "build";
  ask: string;
  budgetPence: number;
}

const ALLOWED_KEYS = new Set(["title", "lane", "ask", "budgetPence"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function checkStart(x: unknown): { ok: true; input: StartInput } | { ok: false; error: string } {
  if (!isRecord(x)) return { ok: false, error: "the request must be an object" };
  for (const key of Object.keys(x)) {
    if (!ALLOWED_KEYS.has(key)) return { ok: false, error: `unexpected field: ${key}` };
  }

  const { title, lane, ask, budgetPence } = x;
  if (typeof title !== "string") return { ok: false, error: "title must be text" };
  if (title.length < 1 || title.length > 120) {
    return { ok: false, error: "title must be between 1 and 120 characters" };
  }
  if (/[\r\n]/.test(title)) return { ok: false, error: "title must be one line" };
  if (lane !== "research" && lane !== "build") {
    return { ok: false, error: "lane must be research or build" };
  }
  if (typeof ask !== "string") return { ok: false, error: "ask must be text" };
  if (ask.length < 1 || ask.length > 4000) {
    return { ok: false, error: "ask must be between 1 and 4000 characters" };
  }
  if (typeof budgetPence !== "number" || !Number.isInteger(budgetPence)) {
    return { ok: false, error: "budget must be a whole number of pence" };
  }
  if (budgetPence < 0 || budgetPence > 5000) {
    return { ok: false, error: "budget must be between 0 and 5000 pence" };
  }

  return { ok: true, input: { title, lane, ask, budgetPence } };
}

export function startJob(
  jobs: JobStore,
  approvals: ApprovalStore,
  input: StartInput,
  now: Date,
): { job: Job; approvalId: string | null } {
  const id = newJobId(now);
  let job = jobs.create({
    id,
    title: input.title,
    lane: input.lane,
    ask: input.ask,
    budgetPence: input.budgetPence,
  });

  if (input.budgetPence <= 0) return { job, approvalId: null };

  const approvalId = `${id}-spend`;
  const pounds = (input.budgetPence / 100).toFixed(2);
  const expiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString();
  approvals.create({
    id: approvalId,
    jobId: id,
    amountPence: input.budgetPence,
    reason: `Spend up to £${pounds} on: ${input.title}`,
    expiresAt,
  });
  job = jobs.waitFor(id, "Waiting for your yes to spend");
  return { job, approvalId };
}
