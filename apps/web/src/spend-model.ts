// What today and the month have cost so far, from the record's /api/spend answer.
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
  /** What each AI that is paid by use has cost. */
  ais: { name: string; pence: number }[];
}

export type SpendTone = "ordinary" | "warning" | "danger";

export interface SpendSummary extends SpendMonth {
  todayPence: number;
  line: string;
  tone: SpendTone;
}

export interface SpendLinePart {
  text: string;
  figure: boolean;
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
  const ais = Array.isArray(value.ais) ? value.ais.filter((a): a is { name: string; pence: number } => isRecord(a) && typeof a.name === "string" && isWholePence(a.pence)).map(({ name, pence }) => ({ name, pence })) : [];
  return { monthPence, jobs, from, top, ceilingPence, ais };
}

function spendLinePartsFor(
  todayPence: number,
  monthPence: number,
  ceilingPence: number | null,
): SpendLinePart[] {
  if (monthPence === 0) return [{ text: "Nothing spent this month", figure: false }];
  const parts: SpendLinePart[] = [];
  if (todayPence === 0) {
    parts.push({ text: "Nothing spent today, ", figure: false });
  } else {
    parts.push({ text: "Spent ", figure: false });
    parts.push({ text: money(todayPence), figure: true });
    parts.push({ text: " today, ", figure: false });
  }
  parts.push({ text: money(monthPence), figure: true });
  parts.push({ text: " this month", figure: false });
  if (ceilingPence !== null) {
    parts.push({ text: ", of ", figure: false });
    parts.push({ text: money(ceilingPence), figure: true });
  }
  return parts;
}

/** The line as parts, so each amount can be drawn as a design system figure. */
export function spendLineParts(summary: SpendSummary): SpendLinePart[] {
  return spendLinePartsFor(summary.todayPence, summary.monthPence, summary.ceilingPence);
}

/** One line and a tone for today's and the month's spending, or null when the answer is not trusted. */
export function spendSummary(value: unknown, todayPence: unknown = 0): SpendSummary | null {
  const spend = parseSpend(value);
  if (spend === null) return null;
  const { monthPence, ceilingPence } = spend;
  const today = isWholePence(todayPence) ? todayPence : 0;
  let tone: SpendTone = "ordinary";
  if (ceilingPence !== null && monthPence > 0) {
    if (monthPence >= ceilingPence) tone = "danger";
    else if (monthPence * 5 >= ceilingPence * 4) tone = "warning";
  }
  const line = spendLinePartsFor(today, monthPence, ceilingPence)
    .map((part) => part.text)
    .join("");
  return { ...spend, todayPence: today, line, tone };
}

export const SPEND_LIMIT_LABEL = "Monthly limit, in pounds";
export const SPEND_LIMIT_LINE = "AGNTI stops asking anything that is paid by use before this is passed. Plans you pay for and the AI on your own computer don't count towards it.";
export const SPEND_DOLLAR_LINE = "Companies charge in dollars. AGNTI counts a dollar as a pound, so it stops a little early and never late.";
export const SPEND_LIMIT_WRONG = "Write an amount from £0 to £1,000, such as 20.";
/** Whole pence from what was typed, or null. */
export function readLimit(typed: string): number | null {
  const t = typed.replace(/[£,\s]/g, "");
  if (!/^\d{1,4}(\.\d{1,2})?$/.test(t)) return null;
  const pence = Math.round(Number(t) * 100);
  return pence <= 100_000 ? pence : null;
}

/** How many jobs spent anything this month, as a plain sentence. */
export function spentJobsLine(jobs: number): string {
  if (!Number.isSafeInteger(jobs) || jobs < 0) return "";
  if (jobs === 0) return "No jobs spent anything this month";
  if (jobs === 1) return "1 job spent something this month";
  return `${jobs} jobs spent something this month`;
}
