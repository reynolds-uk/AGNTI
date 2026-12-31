// Every date the app shows goes through here, written as people say it: "the 5th", "5th November".

const MONTHS = ["January", "February", "March", "April", "May", "June", "July",
  "August", "September", "October", "November", "December"];
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function safeDate(value: unknown): Date | null {
  if (value === null || typeof value !== "object") return null;
  try {
    const ms = Date.prototype.getTime.call(value) as number;
    return Number.isFinite(ms) ? new Date(ms) : null;
  } catch {
    return null;
  }
}

export function ordinal(n: number): string {
  if (typeof n !== "number" || !Number.isSafeInteger(n) || n < 0) return "";
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  return `${n}${["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
}

const two = (n: number) => String(n).padStart(2, "0");

/** "14:32" */
export function clock(d: Date): string {
  const date = safeDate(d);
  if (!date) return "";
  return `${two(date.getHours())}:${two(date.getMinutes())}`;
}

/** "15th December" */
export function dayMonth(d: Date): string {
  const date = safeDate(d);
  if (!date) return "";
  return `${ordinal(date.getDate())} ${MONTHS[date.getMonth()]}`;
}

/** "the 5th of January", as it is said in a sentence */
export function theDay(d: Date): string {
  const date = safeDate(d);
  if (!date) return "";
  return `the ${ordinal(date.getDate())} of ${MONTHS[date.getMonth()]}`;
}

/** "Tuesday 15th December": the date line under Today's title. */
export function longDay(d: Date): string {
  const date = safeDate(d);
  if (!date) return "";
  return `${DAYS[date.getDay()]} ${dayMonth(date)}`;
}

/** "15th December, 14:32": when something was said or saved. */
export function when(d: Date): string {
  const date = safeDate(d);
  if (!date) return "";
  return `${dayMonth(date)}, ${clock(date)}`;
}

/** Half a year away, "5th December" is as likely to be read as the nearer one. */
const FAR_DAYS = 183;

/** "the 12th" in this month, else "12th November", and "12th November 2028" when that is far away in another year. */
export function shortDay(d: Date, now = new Date()): string {
  const date = safeDate(d);
  if (!date) return "";
  const anchor = safeDate(now);
  if (!anchor) return dayMonth(date);
  if (date.getFullYear() === anchor.getFullYear()) {
    return date.getMonth() === anchor.getMonth() ? `the ${ordinal(date.getDate())}` : dayMonth(date);
  }
  const far = Math.abs(date.getTime() - anchor.getTime()) > FAR_DAYS * 86_400_000;
  return far ? `${dayMonth(date)} ${date.getFullYear()}` : dayMonth(date);
}

function sameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear()
    && a.getMonth() === b.getMonth()
    && a.getDate() === b.getDate();
}

/** A result's date in words: "today", "yesterday", "the 5th", "5th November" or "5th November 2025". */
export function recentDay(d: Date, now = new Date()): string {
  if (!(d instanceof Date)) throw new TypeError("recentDay needs a Date");
  const date = safeDate(d);
  if (!date) return "";
  const anchor = safeDate(now);
  if (!anchor) return `${dayMonth(date)} ${date.getFullYear()}`;
  if (sameDay(date, anchor)) return "today";
  const yesterday = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate() - 1);
  if (sameDay(date, yesterday)) return "yesterday";
  if (date.getFullYear() !== anchor.getFullYear()) return `${dayMonth(date)} ${date.getFullYear()}`;
  if (date.getMonth() !== anchor.getMonth()) return dayMonth(date);
  return `the ${ordinal(date.getDate())}`;
}

/** "4m 12s", "1h 03m", "12s". */
export function duration(ms: number): string {
  if (typeof ms !== "number" || !Number.isFinite(ms)) return "";
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h > 0) return `${h}h ${two(m)}m`;
  if (m > 0) return `${m}m ${two(s % 60)}s`;
  return `${s}s`;
}

function timeCount(value: number, one: string, many: string): string {
  return `${value} ${value === 1 ? one : many}`;
}

/** A span in plain words: "1 minute 30 seconds", "1 hour 15 minutes", or "" under one second. */
export function timeWords(ms: number): string {
  if (typeof ms !== "number" || !Number.isFinite(ms) || ms < 1000) return "";
  const total = Math.floor(ms / 1000);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const parts: string[] = [];
  if (hours > 0) parts.push(timeCount(hours, "hour", "hours"));
  if (minutes > 0) parts.push(timeCount(minutes, "minute", "minutes"));
  if (seconds > 0) parts.push(timeCount(seconds, "second", "seconds"));
  return parts.join(" ");
}

/** Whole pence to "£1.24". */
export function money(pence: number): string {
  if (typeof pence !== "number" || !Number.isFinite(pence)) return "";
  return `£${(pence / 100).toFixed(2)}`;
}

/** "at 15:00", "tomorrow at 09:00", "on the 4th of January at 09:00" */
export function whenWords(iso: string, now: Date): string {
  const d = new Date(iso), next = new Date(now);
  next.setDate(next.getDate() + 1);
  return d.toDateString() === now.toDateString() ? `at ${clock(d)}` : d.toDateString() === next.toDateString() ? `tomorrow at ${clock(d)}` : `on ${theDay(d)} at ${clock(d)}`;
}
