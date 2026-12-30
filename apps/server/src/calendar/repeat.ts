// The rule of an event that comes again (RRULE), and the times it gives. All in wall time: see zones.ts. A rule with a part
// that is not known here is not read at all, because a rule that is read by half gives meetings that do not exist.
import { DAY } from "./zones.ts";

type Every = "DAILY" | "WEEKLY" | "MONTHLY" | "YEARLY";
/** The end of a rule: a day, a moment, or a time by the event's own clock. */
export type Until = { kind: "day" | "moment" | "wall"; at: number };
interface ByDay { /** 0 is Sunday. */ day: number; /** 2 is the second in the month, -1 the last, 0 every one. */ nth: number }
export interface Rule {
  every: Every; interval: number; count: number | null; until: Until | null;
  byDay: ByDay[]; byMonthDay: number[]; byMonth: number[]; bySetPos: number[]; weekStart: number;
  /** The time of day, when the rule says it over again. */
  hour: number | null; minute: number | null; second: number | null;
}

const DAYS = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];
const MOST_INTERVAL = 10_000;

/** Whole numbers between two others, without nought. Null when one of them is not. */
function numbers(value: string, least: number, most: number): number[] | null {
  const all = value.split(",").map((v) => (/^[+-]?\d{1,4}$/.test(v.trim()) ? Number(v) : Number.NaN));
  return all.length <= 400 && all.every((n) => n >= least && n <= most && n !== 0) ? [...new Set(all)] : null;
}

/** Reads a day or a time as a calendar writes it: 20261229, 20261229T090000 or 20261229T090000Z. */
export function readTime(value: string): { wall: number; day: boolean; utc: boolean } | null {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/i.exec(value.trim());
  if (m === null) return null;
  const [y, mo, d, h, mi, s] = [m[1], m[2], m[3], m[4] ?? "0", m[5] ?? "0", m[6] ?? "0"].map(Number) as [number, number, number, number, number, number];
  const at = Date.UTC(y, mo - 1, d);
  if (y < 1600 || new Date(at).getUTCMonth() !== mo - 1 || new Date(at).getUTCDate() !== d || h > 23 || mi > 59 || s > 60) return null;
  return { wall: at + ((h * 60 + mi) * 60 + Math.min(s, 59)) * 1000, day: m[4] === undefined, utc: m[7] !== undefined };
}

/** The rule, or null when there is something in it that is not known here. */
export function readRule(text: string): Rule | null {
  const rule: Rule = { every: "DAILY", interval: 1, count: null, until: null, byDay: [], byMonthDay: [], byMonth: [], bySetPos: [], weekStart: 1, hour: null, minute: null, second: null };
  const seen = new Set<string>();
  for (const part of text.trim().split(";")) {
    if (part === "") continue;
    const cut = part.indexOf("=");
    const name = part.slice(0, cut).trim().toUpperCase(), value = part.slice(cut + 1).trim().toUpperCase();
    if (cut < 1 || seen.has(name)) return null;
    seen.add(name);
    if (name === "FREQ") {
      if (value !== "DAILY" && value !== "WEEKLY" && value !== "MONTHLY" && value !== "YEARLY") return null;
      rule.every = value;
    } else if (name === "INTERVAL" || name === "COUNT") {
      if (!/^\d{1,9}$/.test(value) || Number(value) < 1) return null;
      if (name === "COUNT") rule.count = Number(value);
      else { if (Number(value) > MOST_INTERVAL) return null; rule.interval = Number(value); }
    } else if (name === "UNTIL") {
      const at = readTime(value);
      if (at === null) return null;
      rule.until = { kind: at.day ? "day" : at.utc ? "moment" : "wall", at: at.wall };
    } else if (name === "BYDAY") {
      const days = value.split(",").map((v) => /^([+-]?\d{1,2})?(SU|MO|TU|WE|TH|FR|SA)$/.exec(v.trim()));
      if (days.length > 400 || days.some((d) => d === null || (d[1] !== undefined && Number(d[1]) === 0))) return null;
      rule.byDay = [...new Map(days.map((d) => [`${Number(d![1] ?? 0)}${d![2]}`, { day: DAYS.indexOf(d![2]!), nth: Number(d![1] ?? 0) }])).values()];
    } else if (name === "WKST") {
      if (!DAYS.includes(value)) return null;
      rule.weekStart = DAYS.indexOf(value);
    } else if (name === "BYMONTHDAY" || name === "BYMONTH" || name === "BYSETPOS") {
      const read = name === "BYMONTHDAY" ? numbers(value, -31, 31) : name === "BYMONTH" ? numbers(value, 1, 12) : numbers(value, -366, 366);
      if (read === null) return null;
      if (name === "BYMONTHDAY") rule.byMonthDay = read; else if (name === "BYMONTH") rule.byMonth = read; else rule.bySetPos = read;
    } else if (name === "BYHOUR" || name === "BYMINUTE" || name === "BYSECOND") {
      if (!/^\d{1,2}$/.test(value)) return null;
      rule[name === "BYHOUR" ? "hour" : name === "BYMINUTE" ? "minute" : "second"] = Number(value);
    } else return null;
  }
  if (!seen.has("FREQ")) return null;
  // "The second Tuesday" of a day or a week means nothing, nor does a day of the month in a rule for weeks.
  if ((rule.every === "DAILY" || rule.every === "WEEKLY") && rule.byDay.some((d) => d.nth !== 0)) return null;
  if (rule.every === "WEEKLY" && rule.byMonthDay.length > 0) return null;
  return rule;
}

/** What may still be done, so that no file can keep the computer busy. It is spent on what is looked at, and not on what comes of it. */
export interface Work { left: number }

/** What it takes to work out one day, week, month or year of a rule: every day it names, in every month, held against every other part. */
function costOf(rule: Rule): number {
  const dates = Math.max(1, rule.byMonthDay.length), positions = Math.max(1, rule.bySetPos.length);
  if (rule.every === "DAILY" || rule.every === "WEEKLY") return 1 + rule.byDay.length + dates + rule.byMonth.length + positions;
  const year = rule.every === "YEARLY", months = !year ? 1 : rule.byMonth.length > 0 ? rule.byMonth.length : rule.byDay.length === 0 && rule.byMonthDay.length > 0 ? 12 : 1;
  const every = year && rule.byMonth.length === 0 ? 53 : 5;
  const days = rule.byDay.reduce((n, d) => n + (d.nth === 0 ? every : 1), 0);
  return 1 + rule.byDay.length * months + Math.max(1, days) * months * dates + Math.max(1, days, dates) * months * positions;
}

const dayNumber = (wall: number): number => Math.floor(wall / DAY);
const weekday = (day: number): number => (((day + 4) % 7) + 7) % 7;
const lastOf = (year: number, month: number): number => new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
const dayOf = (year: number, month: number, date: number): number => dayNumber(Date.UTC(year, month, date));

/** The days of a month or a year that BYDAY names. */
function namedDays(byDay: ByDay[], first: number, last: number): number[] {
  return byDay.flatMap(({ day, nth }) => {
    const start = first + ((day - weekday(first) + 7) % 7), end = last - ((weekday(last) - day + 7) % 7);
    if (nth === 0) return Array.from({ length: Math.floor((end - start) / 7) + 1 }, (_, i) => start + i * 7);
    const one = nth > 0 ? start + (nth - 1) * 7 : end + (nth + 1) * 7;
    return one >= first && one <= last ? [one] : [];
  });
}

/** Whether BYMONTHDAY, where there is one, names this day. -1 is the last of its month. */
function dateFits(rule: Rule, day: number): boolean {
  if (rule.byMonthDay.length === 0) return true;
  const d = new Date(day * DAY), last = lastOf(d.getUTCFullYear(), d.getUTCMonth());
  return rule.byMonthDay.some((m) => (m > 0 ? m : last + 1 + m) === d.getUTCDate());
}

/** The days a rule names in one month. */
function inMonth(rule: Rule, year: number, month: number, date: number): number[] {
  const last = lastOf(year, month), first = dayOf(year, month, 1);
  if (rule.byDay.length > 0) return namedDays(rule.byDay, first, first + last - 1).filter((d) => dateFits(rule, d));
  const dates = rule.byMonthDay.length > 0 ? rule.byMonthDay.map((d) => (d > 0 ? d : last + 1 + d)) : [date];
  return dates.filter((d) => d >= 1 && d <= last).map((d) => first + d - 1);
}

/** The days a rule names in its `n`th day, week, month or year, and the first day of that. */
function period(rule: Rule, start: number, n: number): { from: number; days: number[] } {
  const at = new Date(start * DAY);
  const year = at.getUTCFullYear(), month = at.getUTCMonth(), date = at.getUTCDate();
  const monthFits = (day: number): boolean => rule.byMonth.length === 0 || rule.byMonth.includes(new Date(day * DAY).getUTCMonth() + 1);
  if (rule.every === "DAILY") {
    const day = start + n * rule.interval;
    const fits = monthFits(day) && dateFits(rule, day) && (rule.byDay.length === 0 || rule.byDay.some((b) => b.day === weekday(day)));
    return { from: day, days: fits ? [day] : [] };
  }
  if (rule.every === "WEEKLY") {
    const first = start - ((weekday(start) - rule.weekStart + 7) % 7) + n * rule.interval * 7;
    const days = rule.byDay.length === 0 ? [weekday(start)] : rule.byDay.map((b) => b.day);
    return { from: first, days: days.map((d) => first + ((d - rule.weekStart + 7) % 7)).filter(monthFits) };
  }
  if (rule.every === "MONTHLY") {
    const all = year * 12 + month + n * rule.interval, y = Math.floor(all / 12), m = all - y * 12;
    return { from: dayOf(y, m, 1), days: rule.byMonth.length === 0 || rule.byMonth.includes(m + 1) ? inMonth(rule, y, m, date) : [] };
  }
  const y = year + n * rule.interval, from = dayOf(y, 0, 1);
  // Without a month, "the 20th Monday" is one of the whole year, and a day of the month is one in every month.
  if (rule.byMonth.length === 0 && rule.byDay.length > 0) return { from, days: namedDays(rule.byDay, from, dayOf(y, 11, 31)).filter((d) => dateFits(rule, d)) };
  if (rule.byMonth.length === 0 && rule.byMonthDay.length === 0) return { from, days: inMonth(rule, y, month, date) };
  const months = rule.byMonth.length > 0 ? rule.byMonth.map((m) => m - 1) : Array.from({ length: 12 }, (_, i) => i);
  return { from, days: months.flatMap((m) => inMonth(rule, y, m, date)) };
}

/** How many days, weeks, months or years can be passed over before `from`, counted from the start of the event. */
function passed(rule: Rule, start: number, from: number): number {
  if (from <= start) return 0;
  const a = new Date(start * DAY), b = new Date(from * DAY);
  const years = b.getUTCFullYear() - a.getUTCFullYear();
  const gone = rule.every === "DAILY" ? from - start : rule.every === "WEEKLY" ? Math.floor((from - start) / 7) : rule.every === "MONTHLY" ? years * 12 + b.getUTCMonth() - a.getUTCMonth() : years;
  return Math.max(0, Math.floor(gone / rule.interval) - 1);
}

/**
 * The times a rule gives between two others, in order, the event's own first time among them. Null when that would take more
 * work than there is left, or when the rule asks for another time of day than the event has.
 */
export function timesOf(rule: Rule, first: number, from: number, to: number, work: Work): number[] | null {
  const start = dayNumber(first), clock = first - start * DAY;
  const at = new Date(first);
  if ((rule.hour ?? at.getUTCHours()) !== at.getUTCHours() || (rule.minute ?? at.getUTCMinutes()) !== at.getUTCMinutes() || (rule.second ?? at.getUTCSeconds()) !== at.getUTCSeconds()) return null;
  // A day is added, because what the end means by the clock of another zone is looked at by whoever asks.
  const last = Math.min(to, rule.until === null ? Infinity : rule.until.at + 2 * DAY);
  const out: number[] = [];
  if (first >= from && first <= last) out.push(first);
  let n = rule.count === null ? passed(rule, start, dayNumber(from)) : 0;
  let left = rule.count === null ? Infinity : rule.count - 1;
  const cost = costOf(rule);
  for (; left > 0; n++) {
    if ((work.left -= cost) < 0) return null;
    const p = period(rule, start, n);
    if (p.from * DAY > last) break;
    let days = [...new Set(p.days)].sort((a, b) => a - b);
    if (rule.bySetPos.length > 0) days = days.filter((_, i) => rule.bySetPos.includes(i + 1) || rule.bySetPos.includes(i - days.length));
    for (const day of days) {
      const time = day * DAY + clock;
      if (time <= first) continue;
      if (left-- <= 0 || time > last) break;
      if (time >= from) out.push(time);
    }
  }
  return out;
}
