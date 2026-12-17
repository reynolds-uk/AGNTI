import { nextRun } from "./schedule.ts";
import type { Schedule } from "./schedule.ts";

const minuteMs = 60_000;

function startOfMonth(year: number, month: number, tz: string): Date {
  const formatter = new Intl.DateTimeFormat("en-GB", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  const desired = Date.UTC(year, month - 1, 1);
  let time = desired;

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const parts = formatter.formatToParts(new Date(time));
    let localYear = 1970;
    let localMonth = 1;
    let localDay = 1;
    let hour = 0;
    let minute = 0;
    let second = 0;

    for (const part of parts) {
      if (part.type === "year") localYear = Number(part.value);
      else if (part.type === "month") localMonth = Number(part.value);
      else if (part.type === "day") localDay = Number(part.value);
      else if (part.type === "hour") hour = Number(part.value);
      else if (part.type === "minute") minute = Number(part.value);
      else if (part.type === "second") second = Number(part.value);
    }

    const represented = Date.UTC(
      localYear,
      localMonth - 1,
      localDay,
      hour,
      minute,
      second,
    );
    const adjustment = desired - represented;
    time += adjustment;
    if (adjustment === 0) break;
  }

  return new Date(time);
}

export function runsInMonth(
  s: Schedule,
  year: number,
  month: number,
  tz: string = "Europe/London",
): number {
  if (!Number.isInteger(month) || month < 1 || month > 12) {
    throw new RangeError("month must be between 1 and 12");
  }

  const start = startOfMonth(year, month, tz);
  const end =
    month === 12
      ? startOfMonth(year + 1, 1, tz)
      : startOfMonth(year, month + 1, tz);
  let after = new Date(start.getTime() - minuteMs);
  let runs = 0;

  for (let steps = 0; steps < 800; steps += 1) {
    const run = nextRun(s, after, tz);
    if (run >= end) return runs;
    runs += 1;
    after = run;
  }

  throw new Error("Too many runs in month");
}

export function monthlyCostPence(
  s: Schedule,
  budgetPence: number,
  year: number,
  month: number,
  tz: string = "Europe/London",
): number {
  return runsInMonth(s, year, month, tz) * budgetPence;
}
