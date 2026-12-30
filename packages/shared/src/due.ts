// The day a promise is due, read from its words and the moment it was saved. The first day in the words counts.
// Words that look like a day and cannot be understood give no day: none is better than a wrong one.
import { dayKey } from "./day.ts";

type Ymd = { year: number; month: number; day: number };
/** A day, "unclear" when it looks like one and cannot be trusted, or null when these words are not about a day. */
type Read = Ymd | "unclear" | null;

const ORD = "(?:st|nd|rd|th)";
const MONTH = "(?:jan(?:uary)?|feb(?:r?uary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\b\\.?";
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const WEEKDAY = "(?:mon(?:day)?|tue(?:s(?:day)?)?|wed(?:s|nesday)?|thu(?:rs?|rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)\\b";
const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
/** "2027", "'27" or "next year", as it follows a day and its month. */
const YEAR = "(?:(?:,?\\s+|\\s+(?:in|of)\\s+)(?:(?<year>(?:19|20|21)\\d\\d)(?![\\d:])|['\u2019](?<short>\\d\\d)\\b|(?<yearword>this|next)\\s+year\\b))?";

const re = (pattern: string, flags = "iy"): RegExp => new RegExp(pattern, flags);

/** Where a day may begin. */
const KEY = /\b(?:by|before|on|due|this|next|today|tonight|tomorrow|end)\b/gi;
const WEEKDAY_AT = re(`\\s+(?<which>(?:this|next)\\s+)?(?<name>${WEEKDAY})\\.?(?:\\s+(?:morning|afternoon|evening|night)\\b)?,?`);
const DAY_FIRST = re(`\\s*\\b(?:the\\s+)?(?<day>\\d{1,2})${ORD}?(?:\\s+of)?\\s+(?!may\\s+(?:be|have|need|not|i|we|you|he|she|it|they)\\b)(?<month>${MONTH})${YEAR}`);
const MONTH_FIRST = re(`\\s*\\b(?<month>${MONTH})\\s+(?:the\\s+)?(?<day>\\d{1,2})${ORD}?\\b(?![:.]\\d|\\s*[ap]m\\b)${YEAR}`);
const ISO = re("\\s*\\b(?<year>\\d{4})-(?<monthno>\\d\\d)-(?<day>\\d\\d)\\b");
const FIGURES = re("\\s*\\b(?<day>\\d{1,2})(?<gap>[/.-])(?<monthno>\\d{1,2})(?:\\k<gap>(?<year>\\d{4})|(?<=/\\d{1,2})/(?<short>\\d\\d))\\b");
const DAY_ONLY = re(`\\s*\\b(?<the>the\\s+)?(?<day>\\d{1,2})${ORD}\\b`);
/** After "the 5th": another thing that is counted, a month spelt wrong, or the month by its place. */
const COUNTED = re("\\s+(?:floor|storey|street|avenue|road|row|time|attempt|try|draft|version|edition|page|chapter|step|stage|phase|round|week|day|hour|minute|grade|year|birthday|anniversary|century|item|one)\\b");
const NEAR_A_MONTH = re("\\s+(?:jan|feb|sep|oct|nov|dec)[a-z]*(?:er|ry)\\b");
const PLACE = re("\\s+(?:of\\s+)?(?<which>this|next)\\s+month\\b|\\s+of\\s+(?<the>the)\\s+month\\b");
const OF_SOMETHING = re("\\s+of\\b");
/** After "Friday". */
const WEEK_AFTER = re("\\s*(?:(?:of\\s+)?(?<which>this|next)\\s+week|(?<later>week(?!\\s*\\d)|fortnight)|(?<lost>last|past|gone|after\\s+next|(?:the\\s+)?week\\s+after))\\b");
/** Before "on Friday" and "tomorrow": "a week on Friday", "two weeks tomorrow". */
const WEEKS_BEFORE = /\b(?:(?<one>a|one)\s+week|(?<two>two)\s+weeks|(?<fortnight>a)\s+fortnight)(?:\s+from)?\s+$/i;
const END_OF = re(`\\s+of\\s+(?:(?:(?<which>the|this|next)\\s+)?(?<span>month|year)\\b|(?<month>${MONTH})${YEAR})`);
/** What the date picker adds when the words hold another day already: it counts before anything else. */
const WRITTEN_OUT = re(`\\bdue(?:\\s+(?:by|on))?\\s+(?:the\\s+)?(?<day>\\d{1,2})${ORD}?(?:\\s+of)?\\s+(?<month>${MONTH})\\s+(?<year>\\d{4})[.!]?\\s*$`, "i");

function addDays(d: Ymd, days: number): Ymd {
  const at = new Date(Date.UTC(d.year, d.month - 1, d.day + days));
  return { year: at.getUTCFullYear(), month: at.getUTCMonth() + 1, day: at.getUTCDate() };
}

/** 0 on a Monday, 6 on a Sunday. */
function placeInWeek(d: Ymd): number {
  return (new Date(Date.UTC(d.year, d.month - 1, d.day)).getUTCDay() + 6) % 7;
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function real(d: Ymd): Read {
  return d.month >= 1 && d.month <= 12 && d.day >= 1 && d.day <= daysInMonth(d.year, d.month) ? d : "unclear";
}

function isBefore(d: Ymd, base: Ymd): boolean {
  return d.month < base.month || (d.month === base.month && d.day < base.day);
}

function monthOf(base: Ymd, ahead: number): { year: number; month: number } {
  const at = base.month - 1 + ahead;
  return { year: base.year + Math.floor(at / 12), month: (at % 12) + 1 };
}

/** The few words before a place: enough for "next month, on" and never the whole of a long note. */
function wordsBefore(text: string, at: number): string {
  return text.slice(Math.max(0, at - 40), at);
}

type Groups = Record<string, string | undefined>;

function match(pattern: RegExp, text: string, at: number): { groups: Groups; end: number } | null {
  pattern.lastIndex = at;
  const found = pattern.exec(text);
  return found === null ? null : { groups: found.groups ?? {}, end: at + found[0].length };
}

function yearIn(g: Groups, base: Ymd): number | null {
  if (g.year !== undefined) return Number(g.year);
  if (g.short !== undefined) return 2000 + Number(g.short);
  return g.yearword === undefined ? null : base.year + (g.yearword.toLowerCase() === "next" ? 1 : 0);
}

/** A day that went by so lately is the one that is meant: "by the 27th of December", said on the 29th, is late and not a year away. */
const JUST_GONE_DAYS = 7;

/** A day of a named month: in the year that is given, else the one that has just gone by, else the next time that it comes. */
function dayOfMonth(g: Groups, base: Ymd): Read {
  const month = g.monthno === undefined ? MONTHS.indexOf(g.month!.slice(0, 3).toLowerCase()) + 1 : Number(g.monthno);
  const day = Number(g.day);
  const year = yearIn(g, base);
  if (year !== null) return real({ year, month, day });
  const since = addDays(base, -JUST_GONE_DAYS);
  const first = since.year + (isBefore({ year: 0, month, day }, since) ? 1 : 0);
  // The 29th of February may be some years away.
  for (let ahead = 0; ahead < 8; ahead += 1) {
    const found = real({ year: first + ahead, month, day });
    if (found !== "unclear") return found;
  }
  return "unclear";
}

/** "the 5th", "the 5th of next month". */
function dayAlone(text: string, at: number, base: Ymd, afterWeekday: boolean): Read {
  const found = match(DAY_ONLY, text, at);
  if (found === null || (found.groups.the === undefined && !afterWeekday) || match(COUNTED, text, found.end)) return null;
  const day = Number(found.groups.day);
  const place = match(PLACE, text, found.end)?.groups ?? (/\bnext\s+month,?\s+(?:by|on)$/i.test(wordsBefore(text, at)) ? { which: "next" } : undefined);
  if (place !== undefined) return real({ ...monthOf(base, place.which?.toLowerCase() === "next" ? 1 : 0), day });
  if (match(NEAR_A_MONTH, text, found.end) || match(OF_SOMETHING, text, found.end)) return "unclear";
  return real({ ...monthOf(base, day < base.day ? 1 : 0), day });
}

function date(text: string, at: number, base: Ymd, afterWeekday: boolean): Read {
  const found = match(ISO, text, at) ?? match(FIGURES, text, at) ?? match(DAY_FIRST, text, at) ?? match(MONTH_FIRST, text, at);
  return found === null ? dayAlone(text, at, base, afterWeekday) : dayOfMonth(found.groups, base);
}

/** "Friday", "next Friday", "Friday week", "Friday the 8th". The week starts on a Monday. */
function weekday(text: string, at: number, key: string, base: Ymd): Read {
  const found = match(WEEKDAY_AT, text, at);
  if (found === null) return null;
  const name = found.groups.name!.toLowerCase();
  const place = (WEEKDAYS.indexOf(name.slice(0, 3)) + 6) % 7;
  const dated = date(text, found.end, base, true);
  // A weekday and a date that do not agree: one of them is a slip, and nobody can tell which.
  if (dated !== null) return dated !== "unclear" && placeInWeek(dated) === place ? dated : "unclear";
  if (name === "sat" || name === "sun") return null;
  const after = match(WEEK_AFTER, text, found.end)?.groups ?? {};
  if (after.lost !== undefined) return "unclear";
  const which = (found.groups.which?.trim() ?? after.which ?? (key === "this" || key === "next" ? key : "")).toLowerCase();
  const before = wordsBefore(text, at - key.length);
  const today = placeInWeek(base);
  if (which === "next" || /\bnext\s+week,?\s+$/i.test(before)) return addDays(base, 7 - today + place);
  if (after.which !== undefined && place < today) return "unclear";
  // "By Friday", said on a Friday, is a week away; "this Friday" is today.
  const coming = (place - today + 7) % 7 || (which === "this" ? 0 : 7);
  const later = after.later === undefined ? 0 : after.later.toLowerCase() === "week" ? 7 : 14;
  return addDays(base, coming + later + weeksBefore(before));
}

function weeksBefore(before: string): number {
  const g = WEEKS_BEFORE.exec(before)?.groups;
  return g === undefined ? 0 : g.one !== undefined ? 7 : 14;
}

function relative(text: string, at: number, key: string, base: Ymd): Read {
  const before = wordsBefore(text, at - key.length);
  const days = (key === "tomorrow" ? 1 : 0) + (key === "tomorrow" && /\bday\s+after\s+$/i.test(before) ? 1 : 0);
  const later = match(WEEK_AFTER, text, at)?.groups.later?.toLowerCase();
  return addDays(base, days + weeksBefore(before) + (later === undefined ? 0 : later === "week" ? 7 : 14));
}

/** "by the end of the month", "at the end of April", "before the end of next year". */
function lastDay(text: string, at: number, base: Ymd): Read {
  if (!/\b(?:by|on|at|before|due)\s+(?:the\s+)?end$/i.test(wordsBefore(text, at))) return null;
  const found = match(END_OF, text, at);
  if (found === null) return null;
  const g = found.groups;
  const ahead = g.which?.toLowerCase() === "next" ? 1 : 0;
  if (g.span?.toLowerCase() === "year") return { year: base.year + ahead, month: 12, day: 31 };
  let { year, month } = monthOf(base, ahead);
  if (g.month !== undefined) {
    month = MONTHS.indexOf(g.month.slice(0, 3).toLowerCase()) + 1;
    year = yearIn(g, base) ?? base.year + (month < base.month ? 1 : 0);
  }
  return { year, month, day: daysInMonth(year, month) };
}

function readAt(text: string, at: number, key: string, base: Ymd): Read {
  if (key === "today" || key === "tonight" || key === "tomorrow") return relative(text, at, key, base);
  if (key === "end") return lastDay(text, at, base);
  // "Before the 12th": the 11th is the last day that will do.
  if (key === "before") {
    const day = weekday(text, at, "by", base) ?? date(text, at, base, false);
    if (day === null || day === "unclear") return day;
    const last = addDays(day, -1);
    return last.year < base.year || (last.year === base.year && isBefore(last, base)) ? "unclear" : last;
  }
  const named = weekday(text, at, key, base);
  return named !== null || key === "this" || key === "next" ? named : date(text, at, base, false);
}

/** The day as 2026-12-29, or null. It is worked out on this computer's clock, unless another zone is named. */
export function dueDate(text: string, now: Date, tz?: string): string | null {
  const [year, month, day] = dayKey(now, tz).split("-").map(Number);
  if (day === undefined) return null;
  const base: Ymd = { year: year!, month: month!, day };
  const written = WRITTEN_OUT.exec(text);
  let found: Read = written === null ? null : dayOfMonth(written.groups!, base);
  if (found === null) for (const key of text.matchAll(KEY)) {
    found = readAt(text, key.index + key[0].length, key[0].toLowerCase(), base);
    if (found !== null) break;
  }
  if (found === null || found === "unclear") return null;
  return `${String(found.year).padStart(4, "0")}-${String(found.month).padStart(2, "0")}-${String(found.day).padStart(2, "0")}`;
}
