// The lines shown for a job's steps: newest first, with UK times.

import { clock, ordinal } from "./dates.ts";

export type Step = { at: string; line: string };
export type StepLine = { key: string; time: string; line: string };

export const STEPS_EMPTY_TITLE = "No steps yet";
export const STEPS_EMPTY_BODY = "Steps show here as the job works.";
export const STEPS_EMPTY_ACTION = "Check again";

export interface StepsSurfaceInput {
  steps: Step[];
  now: Date;
}

export type StepsSurfaceState =
  | { kind: "empty"; title: string; body: string; action: string }
  | { kind: "one"; lines: StepLine[]; count: number }
  | { kind: "many"; lines: StepLine[]; count: number };

/** Which designed state the steps list is in for any steps and current time. */
export function stepsSurface(input: StepsSurfaceInput): StepsSurfaceState {
  const lines = stepLines(input.steps, input.now);
  if (lines.length === 0) {
    return {
      kind: "empty",
      title: STEPS_EMPTY_TITLE,
      body: STEPS_EMPTY_BODY,
      action: STEPS_EMPTY_ACTION,
    };
  }
  return lines.length === 1
    ? { kind: "one", lines, count: lines.length }
    : { kind: "many", lines, count: lines.length };
}

const MAX_LINES = 50;

const ukFormat = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/London",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
  weekday: "short",
});

type Parts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  weekday: string;
};

function ukParts(date: Date): Parts | null {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return null;
  const parts = ukFormat.formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  const year = Number(get("year"));
  const month = Number(get("month"));
  const day = Number(get("day"));
  const hour = Number(get("hour"));
  const minute = Number(get("minute"));
  if (![year, month, day, hour, minute].every(Number.isFinite)) return null;
  return { year, month, day, hour, minute, weekday: get("weekday") };
}

function sameDay(a: Parts, b: Parts): boolean {
  return a.year === b.year && a.month === b.month && a.day === b.day;
}

export function stepLines(steps: Step[], now: Date): StepLine[] {
  if (!Array.isArray(steps)) throw new TypeError("steps must be an array");
  const nowParts = ukParts(now);
  const parsed = Array.from(steps, (step, index) => {
    const fields = step as unknown as { at?: unknown; line?: unknown } | null | undefined;
    const rawAt = fields?.at;
    const at = typeof rawAt === "string" ? new Date(rawAt) : new Date(NaN);
    const parts = ukParts(at);
    return { fields, rawAt, index, at, parts };
  });

  parsed.sort((a, b) => {
    if (a.parts && b.parts) return b.at.getTime() - a.at.getTime();
    if (a.parts) return -1;
    if (b.parts) return 1;
    return a.index - b.index;
  });

  const shown = parsed.slice(0, MAX_LINES).map(({ fields, rawAt, parts, index }) => {
    const key = `${String(rawAt)}#${index}`;
    const line = fields?.line as string;
    if (!parts) return { key, time: "—", line };
    const local = new Date(
      parts.year,
      parts.month - 1,
      parts.day,
      parts.hour,
      parts.minute,
    );
    const time = nowParts && sameDay(parts, nowParts)
      ? clock(local)
      : `${parts.weekday} ${ordinal(parts.day)}, ${clock(local)}`;
    return { key, time, line };
  });

  const earlier = parsed.length - MAX_LINES;
  if (earlier > 0) {
    shown.push({
      key: "earlier",
      time: "",
      line: `and ${earlier} earlier ${earlier === 1 ? "step" : "steps"}`,
    });
  }

  return shown;
}
