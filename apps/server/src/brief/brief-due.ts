interface ZonedParts {
  date: string;
  hour: number;
}

function zonedParts(value: Date | string, tz: string): ZonedParts {
  const when = typeof value === "string" ? new Date(value) : value;
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hourCycle: "h23",
  }).formatToParts(when);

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

export function briefDue(
  lastSentIso: string | null,
  now: Date,
  atHour = 7,
  tz = "Europe/London",
): boolean {
  const current = zonedParts(now, tz);
  if (current.hour < atHour) return false;
  if (lastSentIso === null) return true;
  const last = zonedParts(lastSentIso, tz);
  return last.date < current.date;
}
