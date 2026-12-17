// The lines shown for a job's steps: newest first, with UK times.

import { clock, ordinal } from "./dates.ts";

type Step = { at: string; line: string };
type StepLine = { key: string; time: string; line: string };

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
  if (Number.isNaN(date.getTime())) return null;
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
  const nowParts = ukParts(now);
  const parsed = steps.map((step, index) => {
    const at = new Date(step.at);
    const parts = ukParts(at);
    return { step, index, at, parts };
  });

  parsed.sort((a, b) => {
    if (a.parts && b.parts) return b.at.getTime() - a.at.getTime();
    if (a.parts) return -1;
    if (b.parts) return 1;
    return a.index - b.index;
  });

  const shown = parsed.slice(0, MAX_LINES).map(({ step, parts, index }) => {
    const key = `${step.at}#${index}`;
    if (!parts) return { key, time: "—", line: step.line };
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
    return { key, time, line: step.line };
  });

  const earlier = parsed.length - MAX_LINES;
  if (earlier > 0) {
    shown.push({
      key: "earlier",
      time: "",
      line: `and ${earlier} earlier steps`,
    });
  }

  return shown;
}
