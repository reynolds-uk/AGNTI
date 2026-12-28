// Every date the app shows goes through here, written as people say it: "the 5th", "5th November".

const MONTHS = ["January", "February", "March", "April", "May", "June", "July",
  "August", "September", "October", "November", "December"];
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export function ordinal(n: number): string {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  return `${n}${["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
}

const two = (n: number) => String(n).padStart(2, "0");

/** "14:32" */
export function clock(d: Date): string {
  return `${two(d.getHours())}:${two(d.getMinutes())}`;
}

/** "15th December" */
export function dayMonth(d: Date): string {
  return `${ordinal(d.getDate())} ${MONTHS[d.getMonth()]}`;
}

/** "Tuesday 15th December": the date line under Today's title. */
export function longDay(d: Date): string {
  return `${DAYS[d.getDay()]} ${dayMonth(d)}`;
}

/** "15th December, 14:32": when something was said or saved. */
export function when(d: Date): string {
  return `${dayMonth(d)}, ${clock(d)}`;
}

/** "the 12th" in this month, else "12th November". */
export function shortDay(d: Date, now = new Date()): string {
  return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear()
    ? `the ${ordinal(d.getDate())}` : dayMonth(d);
}

function sameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear()
    && a.getMonth() === b.getMonth()
    && a.getDate() === b.getDate();
}

/** A result's date in words: "today", "yesterday", "the 5th", "5th November" or "5th November 2025". */
export function recentDay(d: Date, now = new Date()): string {
  if (Number.isNaN(d.getTime())) return "";
  if (sameDay(d, now)) return "today";
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (sameDay(d, yesterday)) return "yesterday";
  if (d.getFullYear() !== now.getFullYear()) return `${dayMonth(d)} ${d.getFullYear()}`;
  if (d.getMonth() !== now.getMonth()) return dayMonth(d);
  return `the ${ordinal(d.getDate())}`;
}

/** "4m 12s", "1h 03m", "12s". */
export function duration(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h > 0) return `${h}h ${two(m)}m`;
  if (m > 0) return `${m}m ${two(s % 60)}s`;
  return `${s}s`;
}

/** Whole pence to "£1.24". */
export function money(pence: number): string {
  return `£${(pence / 100).toFixed(2)}`;
}
