// When a plan opens again, in its company's own words: "try again at 7:11 PM", "resets 3pm (Europe/London)", "try again at Jan 3rd, 2027 7:11 PM".
// A company's own program runs on this computer and names a time by this computer's clock. One it names for somewhere else is left alone.
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const TIME = /\b(?:again|resets?|available|opens?)\b(?:\s+(?:at|on|after|again))*\s+(?:(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?(?:\s+(\d{4}),?)?(?:\s+at)?\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b(?!\s*(?:d|days?|h|hrs?|hours?|m|mins?|minutes?|s|secs?|seconds?)\b)(?:\s*\(([^)]{1,60})\))?/i;
const EXACT = /\(again at (\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z)\)/;
const MINUTE = 60_000, DAY = 24 * 60 * MINUTE;

/** The moment, or null where none is named that can be trusted. */
export function opensAt(words: string, now: Date): Date | null {
  // The moment itself, where the company told its program.
  const told = EXACT.exec(words);
  if (told !== null) { const at = new Date(told[1]!), wait = at.getTime() - now.getTime(); return !(wait >= -5 * MINUTE && wait <= 32 * DAY) ? null : wait < MINUTE ? new Date(now.getTime() + MINUTE) : at; }
  const m = TIME.exec(words);
  if (m === null) return null;
  const [, month, day, year, hour, minutes, half, zone] = m;
  // A bare number is no time of day.
  if (half === undefined && minutes === undefined) return null;
  if (zone !== undefined && zone !== Intl.DateTimeFormat().resolvedOptions().timeZone) return null;
  let h = Number(hour);
  const min = Number(minutes ?? 0);
  if (min > 59 || h > (half === undefined ? 23 : 12) || (half !== undefined && h < 1)) return null;
  if (half !== undefined) h = (h % 12) + (half.toLowerCase() === "pm" ? 12 : 0);
  const at = new Date(now);
  at.setHours(h, min, 0, 0);
  if (month !== undefined) {
    at.setFullYear(year === undefined ? now.getFullYear() : Number(year), MONTHS.indexOf(month.toLowerCase()), Number(day));
    if (at.getDate() !== Number(day)) return null;
    // Said at the end of December of a day in January.
    if (year === undefined && at.getTime() < now.getTime() - 180 * DAY) at.setFullYear(at.getFullYear() + 1);
  } else if (at.getTime() < now.getTime() - 5 * MINUTE) at.setDate(at.getDate() + 1);
  const wait = at.getTime() - now.getTime();
  // Just gone by: it opens now. Long gone, or further off than any plan's window: not to be trusted.
  return wait < -5 * MINUTE || wait > 32 * DAY ? null : wait < MINUTE ? new Date(now.getTime() + MINUTE) : at;
}
