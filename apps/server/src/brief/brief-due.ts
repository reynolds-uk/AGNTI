interface ZonedParts {
  date: string;
  hour: number;
}

function zonedParts(value: Date | string, tz?: string): ZonedParts | null {
  const ms =
    typeof value === "string"
      ? value.trim() === ""
        ? Number.NaN
        : Date.parse(value)
      : value instanceof Date
        ? value.getTime()
        : Number.NaN;
  if (!Number.isFinite(ms)) return null;
  const when = new Date(ms);
  if (Number.isNaN(when.getTime())) return null;
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      hourCycle: "h23",
    }).formatToParts(when);
  } catch {
    return null;
  }

  let year = "";
  let month = "";
  let day = "";
  let hour = "0";

  for (const part of parts) {
    if (part.type === "year") year = part.value;
    else if (part.type === "month") month = part.value;
    else if (part.type === "day") day = part.value;
    else if (part.type === "hour") hour = part.value;
  }

  return { date: `${year}-${month}-${day}`, hour: Number(hour) };
}

/** The calendar date of an instant on this computer's clock, or in the zone that is named; null when it cannot be read. */
export function briefDay(value: Date | string, tz?: string): string | null {
  return zonedParts(value, tz)?.date ?? null;
}

export function briefDue(
  lastSentIso: string | null,
  now: Date,
  atHour = 7,
  tz?: string,
): boolean {
  const current = zonedParts(now, tz);
  if (current === null || current.hour < atHour) return false;
  if (typeof lastSentIso !== "string" || lastSentIso.trim() === "") return true;
  const last = zonedParts(lastSentIso, tz);
  if (last === null) return true;
  return last.date < current.date;
}
