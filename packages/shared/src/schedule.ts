export type Schedule =
  | { kind: "daily" | "weekdays"; hour: number; minute: number }
  | { kind: "every"; hours: number };

const errorMessage =
  'Write a schedule as "daily 06:30", "weekdays 07:00" or "every 2h".';

type ParseResult =
  | { ok: true; schedule: Schedule }
  | { ok: false; error: string };

export function parseSchedule(text: string): ParseResult {
  if (typeof text !== "string") {
    return { ok: false, error: errorMessage };
  }

  const daily = /^\s*daily\s+(\d{2}):(\d{2})\s*$/i.exec(text);
  if (daily) {
    const hour = Number(daily[1]);
    const minute = Number(daily[2]);
    if (hour <= 23 && minute <= 59) {
      return { ok: true, schedule: { kind: "daily", hour, minute } };
    }
    return { ok: false, error: errorMessage };
  }

  const weekdays = /^\s*weekdays\s+(\d{2}):(\d{2})\s*$/i.exec(text);
  if (weekdays) {
    const hour = Number(weekdays[1]);
    const minute = Number(weekdays[2]);
    if (hour <= 23 && minute <= 59) {
      return { ok: true, schedule: { kind: "weekdays", hour, minute } };
    }
    return { ok: false, error: errorMessage };
  }

  const every = /^\s*every\s+(\d{1,2})\s*h\s*$/i.exec(text);
  if (every) {
    const hours = Number(every[1]);
    if (hours >= 1 && hours <= 24) {
      return { ok: true, schedule: { kind: "every", hours } };
    }
    return { ok: false, error: errorMessage };
  }

  return { ok: false, error: errorMessage };
}

/** The next time a schedule runs, on this computer's clock or in the zone that is named. */
export function nextRun(
  s: Schedule,
  after: Date,
  tz?: string,
): Date {
  if (s.kind === "every" && (!Number.isInteger(s.hours) || s.hours < 1)) {
    throw new RangeError("every hours must be at least 1");
  }

  const formatter = new Intl.DateTimeFormat("en-GB", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });

  let time = (Math.floor(after.getTime() / 60000) + 1) * 60000;

  for (let minutes = 0; minutes < 8 * 24 * 60; minutes += 1) {
    const parts = formatter.formatToParts(new Date(time));
    let hour = 0;
    let minute = 0;
    let year = 1970;
    let month = 1;
    let day = 1;

    for (const part of parts) {
      if (part.type === "hour") hour = Number(part.value);
      else if (part.type === "minute") minute = Number(part.value);
      else if (part.type === "year") year = Number(part.value);
      else if (part.type === "month") month = Number(part.value);
      else if (part.type === "day") day = Number(part.value);
    }

    let matches = false;
    if (s.kind === "daily") {
      matches = hour === s.hour && minute === s.minute;
    } else if (s.kind === "weekdays") {
      const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
      matches =
        weekday !== 0 &&
        weekday !== 6 &&
        hour === s.hour &&
        minute === s.minute;
    } else if (s.kind === "every") {
      // Real hours: whole UTC hours, so the clock changes never shorten or stretch the gap.
      const at = new Date(time);
      matches = at.getUTCMinutes() === 0 && at.getUTCHours() % s.hours === 0;
    }

    // When the clocks go back, one wall-clock time happens twice: run at the first only.
    if (matches && s.kind !== "every") {
      const earlier = formatter.formatToParts(new Date(time - 3600000));
      const value = (type: string) => Number(earlier.find((p) => p.type === type)?.value);
      if (value("hour") === hour && value("minute") === minute && value("day") === day) matches = false;
    }

    if (matches) {
      return new Date(time);
    }

    time += 60000;
  }

  throw new Error("No matching run found");
}
