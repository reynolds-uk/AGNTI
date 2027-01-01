// Starting a job from a request: make the row, and ask for a yes when it may spend money.
import type { DatabaseSync } from "node:sqlite";
import { ApprovalStore } from "./approvals.ts";
import { newJobId } from "./ids.ts";
import { JobStore, MAX_GIVEN_ITEMS } from "./jobs.ts";
import type { Job } from "./jobs.ts";
import { available, canReserve, monthKey } from "./money.ts";

export interface StartInput {
  title: string;
  lane: "research" | "build";
  ask: string;
  budgetPence: number;
  model?: string;
  /** Numbers of the record items the job is given to read; only a research job, only at £0. */
  items?: number[];
  /** The job reads the web; only a research job, only at £0, and never with items. */
  web?: true;
}

const ALLOWED_KEYS = new Set(["title", "lane", "ask", "budgetPence", "items", "itemsPublic", "web"]);

/** The Workshop's runner reads the question's first line, up to this many characters. */
export const MAX_QUESTION = 500;

export const ITEMS_RESEARCH_ONLY = "items can only be given to a research job";
export const ITEMS_COUNT = `choose 1 to ${MAX_GIVEN_ITEMS} items by their numbers`;
export const ITEMS_TWICE = "an item is listed twice";
export const ITEMS_PUBLIC =
  "say that these items are public before they are sent: a job may be given public items only";
export const ITEMS_PUBLIC_ALONE = "itemsPublic is only for a job that is given items";
export const ITEMS_NO_SPEND = "a job that reads your items spends nothing: set the most it may spend to £0";
export const WEB_TRUE = "web is true, or left out";
export const WEB_RESEARCH_ONLY = "only a research job can read the web";
export const WEB_NOT_ITEMS = "a job reads your items or the web, never both";
export const WEB_NO_SPEND = "a job that reads the web spends nothing: set the most it may spend to £0";
export const WEB_QUESTION = `for a job that reads the web, the question must be one line of 1 to ${MAX_QUESTION} characters`;
export const ITEMS_QUESTION = `for a job that reads your items, the question must be one line of 1 to ${MAX_QUESTION} characters`;

/**
 * A job that is given items from the record: which items, and the rules that go with them.
 * It is a research job, it may spend nothing, its question is one line, and the owner has
 * said the items are public. Whether each item may leave the record is checked elsewhere
 * (job-files.ts), against the record itself.
 */
function checkItems(x: Record<string, unknown>): { ok: true; items?: number[] } | { ok: false; error: string } {
  const { items, itemsPublic, lane, ask, budgetPence } = x;
  if (items === undefined) {
    if (itemsPublic !== undefined) return { ok: false, error: ITEMS_PUBLIC_ALONE };
    return { ok: true };
  }
  if (lane !== "research") return { ok: false, error: ITEMS_RESEARCH_ONLY };
  if (!Array.isArray(items) || items.length < 1 || items.length > MAX_GIVEN_ITEMS) {
    return { ok: false, error: ITEMS_COUNT };
  }
  for (const n of items) {
    if (typeof n !== "number" || !Number.isSafeInteger(n) || n < 1) return { ok: false, error: ITEMS_COUNT };
  }
  if (new Set(items).size !== items.length) return { ok: false, error: ITEMS_TWICE };
  if (itemsPublic !== true) return { ok: false, error: ITEMS_PUBLIC };
  if (budgetPence !== 0) return { ok: false, error: ITEMS_NO_SPEND };
  const question = typeof ask === "string" ? ask.trim() : "";
  if (/[\r\n]/.test(question) || question.length < 1 || question.length > MAX_QUESTION) {
    return { ok: false, error: ITEMS_QUESTION };
  }
  return { ok: true, items: [...(items as number[])] };
}

/**
 * A job that reads the web. Words from its question go to public search sites, so the owner asks for it by name;
 * and it is never given items, so nothing from the record is beside a page that a stranger wrote.
 */
function checkWeb(x: Record<string, unknown>): { ok: true; web: boolean } | { ok: false; error: string } {
  if (x.web === undefined) return { ok: true, web: false };
  if (x.web !== true) return { ok: false, error: WEB_TRUE };
  if (x.lane !== "research") return { ok: false, error: WEB_RESEARCH_ONLY };
  if (x.items !== undefined || x.itemsPublic !== undefined) return { ok: false, error: WEB_NOT_ITEMS };
  if (x.budgetPence !== 0) return { ok: false, error: WEB_NO_SPEND };
  const question = typeof x.ask === "string" ? x.ask.trim() : "";
  if (/[\r\n]/.test(question) || question.length < 1 || question.length > MAX_QUESTION) return { ok: false, error: WEB_QUESTION };
  return { ok: true, web: true };
}

export const MAX_WAITING = 20;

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
  if (title.trim() === "") return { ok: false, error: "title must have words in it" };
  if (lane !== "research" && lane !== "build") {
    return { ok: false, error: "lane must be research or build" };
  }
  if (typeof ask !== "string") return { ok: false, error: "ask must be text" };
  if (ask.length < 1 || ask.length > 4000) {
    return { ok: false, error: "ask must be between 1 and 4000 characters" };
  }
  if (ask.trim() === "") return { ok: false, error: "ask must have words in it" };
  if (typeof budgetPence !== "number" || !Number.isInteger(budgetPence)) {
    return { ok: false, error: "budget must be a whole number of pence" };
  }
  if (budgetPence < 0 || budgetPence > 5000) {
    return { ok: false, error: "budget must be between 0 and 5000 pence" };
  }

  const web = checkWeb(x);
  if (!web.ok) return { ok: false, error: web.error };
  if (web.web) return { ok: true, input: { title, lane, ask: ask.trim(), budgetPence, web: true } };
  const given = checkItems(x);
  if (!given.ok) return { ok: false, error: given.error };
  if (given.items === undefined) return { ok: true, input: { title, lane, ask, budgetPence } };
  return { ok: true, input: { title, lane, ask: ask.trim(), budgetPence, items: given.items } };
}

/** What the jobs made this month may spend, whether or not they have. */
export function reservedThisMonth(db: DatabaseSync, month: string): number {
  const rows = db
    .prepare("SELECT created_at, budget_pence, status, verdict FROM jobs")
    .all() as Record<string, unknown>[];
  let reserved = 0;
  for (const row of rows) {
    const created = new Date(String(row.created_at));
    if (Number.isNaN(created.getTime())) continue;
    if (monthKey(created) !== month) continue;
    const status = String(row.status);
    const verdict = row.verdict == null ? null : String(row.verdict);
    if (status === "stopped" && (verdict === "Not approved" || verdict === "Not approved in time")) {
      continue;
    }
    reserved += Number(row.budget_pence);
  }
  return reserved;
}

export function startJob(
  jobs: JobStore,
  approvals: ApprovalStore,
  input: StartInput,
  now: Date,
  ceilingPence?: number,
  db?: DatabaseSync,
): { job: Job; approvalId: string | null };
export function startJob(
  jobs: JobStore,
  approvals: ApprovalStore,
  input: StartInput,
  now: Date,
  db?: DatabaseSync,
  ceilingPence?: number,
): { job: Job; approvalId: string | null };
export function startJob(
  jobs: JobStore,
  approvals: ApprovalStore,
  input: StartInput,
  now: Date,
  first?: number | DatabaseSync,
  second?: number | DatabaseSync,
): { job: Job; approvalId: string | null } {
  const ceilingPence = typeof first === "number" ? first : typeof second === "number" ? second : undefined;
  const db =
    typeof first === "object" && first !== null
      ? (first as DatabaseSync)
      : typeof second === "object" && second !== null
        ? (second as DatabaseSync)
        : undefined;

  const waiting =
    jobs.list("running").filter((job) => job.status === "queued").length +
    jobs.list("needs-you").length;
  if (waiting >= MAX_WAITING) {
    throw new Error("20 jobs are already waiting. Let some finish or stop them first.");
  }

  if (ceilingPence !== undefined) {
    if (!db) throw new Error("the database is needed to check the monthly limit");
    const reserved = reservedThisMonth(db, monthKey(now));
    const check = canReserve(ceilingPence, reserved, 0, input.budgetPence);
    if (!check.ok) {
      const left = available(ceilingPence, reserved, 0);
      throw new Error(
        `This would pass the monthly limit: £${(left / 100).toFixed(2)} is left of it for jobs.`,
      );
    }
  }

  // Checked again here, whoever calls: a job that is given items never carries a budget.
  if (input.items !== undefined && (input.lane !== "research" || input.budgetPence !== 0)) {
    throw new Error(input.lane !== "research" ? ITEMS_RESEARCH_ONLY : ITEMS_NO_SPEND);
  }

  if (input.web === true && (input.lane !== "research" || input.budgetPence !== 0 || input.items !== undefined)) {
    throw new Error(input.lane !== "research" ? WEB_RESEARCH_ONLY : input.items !== undefined ? WEB_NOT_ITEMS : WEB_NO_SPEND);
  }

  const id = newJobId(now);
  let job = jobs.create({
    id,
    title: input.title,
    lane: input.lane,
    model: input.model,
    ask: input.ask,
    budgetPence: input.budgetPence,
    givenItems: input.items,
    readsWeb: input.web,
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
