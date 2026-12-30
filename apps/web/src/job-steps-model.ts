// The lines shown for a job's steps: newest first, with the times on this device's clock.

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

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function readable(date: Date): boolean {
  return date instanceof Date && Number.isFinite(date.getTime());
}

export function stepLines(steps: Step[], now: Date): StepLine[] {
  if (!Array.isArray(steps)) throw new TypeError("steps must be an array");
  const today = readable(now) ? now.toDateString() : "";
  const parsed = Array.from(steps, (step, index) => {
    const fields = step as unknown as { at?: unknown; line?: unknown } | null | undefined;
    const rawAt = fields?.at;
    const at = typeof rawAt === "string" ? new Date(rawAt) : new Date(NaN);
    return { fields, rawAt, index, at, known: readable(at) };
  });

  parsed.sort((a, b) => {
    if (a.known && b.known) return b.at.getTime() - a.at.getTime();
    if (a.known) return -1;
    if (b.known) return 1;
    return a.index - b.index;
  });

  const shown = parsed.slice(0, MAX_LINES).map(({ fields, rawAt, at, known, index }) => {
    const key = `${String(rawAt)}#${index}`;
    const line = fields?.line as string;
    if (!known) return { key, time: "—", line };
    const time = at.toDateString() === today
      ? clock(at)
      : `${WEEKDAYS[at.getDay()]} ${ordinal(at.getDate())}, ${clock(at)}`;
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
