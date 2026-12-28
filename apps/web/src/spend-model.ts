// What the month has cost so far, from the record's /api/spend answer.
// The answer is checked before it is trusted; a wrong shape gives no line at all.
import { money } from "./dates.ts";

export interface SpendJob {
  id: string;
  title: string;
  spentPence: number;
}

export interface SpendMonth {
  monthPence: number;
  jobs: number;
  from: string;
  top: SpendJob[];
  ceilingPence: number | null;
}

export type SpendTone = "ordinary" | "warning" | "danger";

export interface SpendSummary extends SpendMonth {
  line: string;
  tone: SpendTone;
}

export const SPEND_SHEET_TITLE = "This month";
export const SPEND_TOP_LABEL = "Jobs that spent most";

type AnyRecord = Record<string, unknown>;

function isRecord(value: unknown): value is AnyRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function own(record: AnyRecord, key: string): boolean {
  return Object.hasOwn(record, key);
}

function isWholePence(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function readTopJob(value: unknown): SpendJob | null {
  if (!isRecord(value)) return null;
  if (!own(value, "id") || !own(value, "title") || !own(value, "spentPence")) return null;
  const id = value.id;
  const title = value.title;
  const spentPence = value.spentPence;
  if (typeof id !== "string" || id.length === 0) return null;
  if (typeof title !== "string") return null;
  if (!isWholePence(spentPence)) return null;
  return { id, title, spentPence };
}

function readTop(value: unknown): SpendJob[] | null {
  if (!Array.isArray(value) || value.length > 3) return null;
  const jobs: SpendJob[] = [];
  for (const entry of value) {
    const job = readTopJob(entry);
    if (job === null) return null;
    jobs.push(job);
  }
  return jobs;
}

/** The answer from GET /api/spend, or null when its shape is wrong. */
export function parseSpend(value: unknown): SpendMonth | null {
  if (!isRecord(value)) return null;
  for (const key of ["monthPence", "jobs", "from", "top", "ceilingPence"]) {
    if (!own(value, key)) return null;
  }
  const monthPence = value.monthPence;
  const jobs = value.jobs;
  const from = value.from;
  const top = readTop(value.top);
  const ceilingPence = value.ceilingPence;
  if (!isWholePence(monthPence)) return null;
  if (!isWholePence(jobs)) return null;
  if (typeof from !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(from)) return null;
  if (top === null) return null;
  if (ceilingPence !== null && !isWholePence(ceilingPence)) return null;
  return { monthPence, jobs, from, top, ceilingPence };
}

/** One line and a tone for the month's spending, or null when the answer is not trusted. */
export function spendSummary(value: unknown): SpendSummary | null {
  const spend = parseSpend(value);
  if (spend === null) return null;
  const { monthPence, ceilingPence } = spend;
  let tone: SpendTone = "ordinary";
  if (ceilingPence !== null) {
    if (monthPence >= ceilingPence) tone = "danger";
    else if (monthPence * 5 >= ceilingPence * 4) tone = "warning";
  }
  const line = monthPence === 0
    ? "Nothing spent this month"
    : ceilingPence === null
      ? `Spent ${money(monthPence)} this month`
      : `Spent ${money(monthPence)} of ${money(ceilingPence)} this month`;
  return { ...spend, line, tone };
}

/** How many jobs spent anything this month, as a plain sentence. */
export function spentJobsLine(jobs: number): string {
  if (!Number.isSafeInteger(jobs) || jobs < 0) return "";
  if (jobs === 0) return "No jobs spent anything this month";
  if (jobs === 1) return "1 job spent something this month";
  return `${jobs} jobs spent something this month`;
}
