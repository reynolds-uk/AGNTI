// The owner's calendars: what the server says of them, and the words on the screen. Pure functions.
import { clock, longDay, recentDay, timeWords } from "./dates.ts";
import { readProject } from "./read-project.ts";

export interface CalendarRow {
  id: string; name: string; host: string; /** The mailbox whose account it came with, and whose password it is read with. */ box: string | null; shared: boolean; reading: boolean; readAt: string | null; problem: string | null;
  unread: { repeating: number; single: number }; cut: boolean;
}
export interface CalendarsView { calendars: CalendarRow[]; damaged: boolean; most: number; where: { name: string; line: string }[]; /** The AIs of companies that may read notes. */ allowed: string[]; made: string | null }

export interface DayEvent {
  /** What AGNTI knows it by. Empty in days that an earlier version of the app kept on this device. */ id: string;
  title: string; place: string; allDay: boolean; /** Null when it began on an earlier day. */ from: string | null; /** Null when it goes on after this one. */ to: string | null;
  start: number | null; end: number | null; free: boolean; /** `join` is for a meeting service that AGNTI knows. Any other address is shown whole. */ link: { url: string; host: string; join: boolean } | null; calendars: string[];
}
export interface CalendarDay { date: string; events: DayEvent[]; /** How many there are beside these. */ more: { allDay: number; timed: number } }
export interface DaysView { today: string; /** Minutes the computer AGNTI runs on is ahead of UTC. */ offset: number; days: CalendarDay[]; calendars: Pick<CalendarRow, "id" | "name" | "readAt" | "problem" | "unread" | "cut">[] }

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);
const count = (v: unknown): number => (typeof v === "number" && Number.isSafeInteger(v) && v > 0 ? v : 0);
/** A moment as the server writes it, or as this device kept it. */
const moment = (v: unknown): number | null => { const ms = typeof v === "string" ? Date.parse(v) : typeof v === "number" ? v : Number.NaN; return Number.isFinite(ms) ? ms : null; };
const clocked = (v: unknown): string | null => (typeof v === "string" && /^\d\d:\d\d$/.test(v) ? v : null);

/** A link out of an event, looked at once more before it is drawn. The host is read from the address itself, never from what stands beside it. */
export function eventLink(v: unknown): DayEvent["link"] {
  if (!isObj(v) || typeof v.url !== "string" || v.url.length > (v.join === true ? 1_000 : 300)) return null;
  try {
    const url = new URL(v.url);
    return url.protocol === "https:" && url.username === "" && url.password === "" ? { url: url.href, host: url.host, join: v.join === true } : null;
  } catch { return null; }
}

function how(v: Record<string, unknown>): Pick<CalendarRow, "readAt" | "problem" | "unread" | "cut"> {
  const u = isObj(v.unread) ? v.unread : {};
  return { readAt: text(v.readAt), problem: text(v.problem), unread: { repeating: count(u.repeating), single: count(u.single) }, cut: v.cut === true };
}

export function parseCalendars(v: unknown): CalendarsView | null {
  if (!isObj(v) || !Array.isArray(v.calendars)) return null;
  const calendars = v.calendars.flatMap((c: unknown) => (isObj(c) && text(c.id) && text(c.name) ? [{ id: String(c.id), name: String(c.name), host: text(c.host) ?? "", box: text(c.box), shared: c.shared === true, reading: c.reading === true, ...how(c) }] : []));
  const where = (Array.isArray(v.where) ? v.where : []).flatMap((w: unknown) => (isObj(w) && text(w.name) && text(w.line) ? [{ name: String(w.name), line: String(w.line) }] : []));
  return { calendars, where, damaged: v.damaged === true, most: count(v.most) || 10, allowed: Array.isArray(v.allowed) ? v.allowed.filter((n): n is string => text(n) !== null) : [], made: text(v.made) };
}

export function parseDays(v: unknown): DaysView | null {
  if (!isObj(v) || !Array.isArray(v.days) || !Array.isArray(v.calendars) || typeof v.today !== "string") return null;
  const days: CalendarDay[] = [];
  for (const d of v.days as unknown[]) {
    if (!isObj(d) || typeof d.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(d.date) || !Array.isArray(d.events)) return null;
    const more = isObj(d.more) ? d.more : {};
    days.push({ date: d.date, more: { allDay: count(more.allDay), timed: count(more.timed) }, events: d.events.flatMap((e: unknown) => (isObj(e) ? [{
      id: text(e.id) ?? "", title: text(e.title) ?? UNTITLED, place: text(e.place) ?? "", allDay: e.allDay === true, from: clocked(e.from), to: clocked(e.to), start: moment(e.start), end: moment(e.end),
      free: e.free === true, link: eventLink(e.link), calendars: Array.isArray(e.calendars) ? e.calendars.filter((c): c is string => typeof c === "string") : [],
    }] : [])) });
  }
  return {
    today: v.today, offset: typeof v.offset === "number" && Number.isFinite(v.offset) ? v.offset : 0, days,
    calendars: v.calendars.flatMap((c: unknown) => (isObj(c) && text(c.id) && text(c.name) ? [{ id: String(c.id), name: String(c.name), ...how(c) }] : [])),
  };
}

/** What stands in one event beside its time and place. */
export interface OneEvent { id: string; notes: string; who: string[]; cut: boolean; project: { id: number; name: string } | null }
export function parseEvent(v: unknown): OneEvent | null {
  const e = isObj(v) ? v.event : null;
  if (!isObj(e) || !text(e.id)) return null;
  return { id: String(e.id), notes: typeof e.notes === "string" ? e.notes : "", who: Array.isArray(e.who) ? e.who.filter((w): w is string => text(w) !== null) : [], cut: e.cut === true, project: readProject(e.project) };
}

export const UNTITLED = "No title";
export const CALENDARS_ADD = "Connect an account";
export const BY_ADDRESS = "Add a calendar by its address";
export const CALENDARS_OFFER_FIRST = "Connect an account, and Today shows your day.";
export const CALENDARS_OFFER_REST = "AGNTI can only read. It never changes an event or answers an invitation.";
export const CALENDARS_OFFER = `${CALENDARS_OFFER_FIRST} ${CALENDARS_OFFER_REST}`;
export const CALENDARS_DAMAGED = "The list of your calendars can't be read, so nothing here can be changed. The guide says how to mend it.";
export const ADDRESS_HINT = "It often ends in .ics. Whoever has it can read your calendar, so AGNTI keeps it in a file only you can read and never shows it again.";
export const DAY_TITLE = "Your day";
export const TWO_WEEKS = "The next two weeks";
export const CALENDAR_PATH = "/calendar";

export const SEE_HERE = "Only an AI on this computer";
export const SEE_ALLOWED = "AIs you allowed may see it";
const and = (names: readonly string[]): string => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);
/** Who sees a calendar as it is now. */
export function seenWords(shared: boolean, allowed: readonly string[]): string {
  if (!shared) return "No company is sent anything from it.";
  return allowed.length === 0 ? "No AI of a company may read your notes, so none is told of it. You allow one under Your AIs." : `${and(allowed)} ${allowed.length === 1 ? "is" : "are"} told of it with your questions.`;
}
export const shareBody = (allowed: readonly string[]): string =>
  `Every AI you allowed to read your notes is then told what is on from yesterday to a week ahead, with each question: the title, the time and the place${allowed.length === 0 ? "" : `. For now that is ${and(allowed)}`}. Events that one of your calendars marks as private are left out. With Prepare me it is also sent who is asked to that one event and what is written in it. You can turn this off, but not take back what was sent.`;

const start = (words: string): string => words.replace(/^./, (c) => c.toUpperCase());
/** "today at 09:35", "yesterday at 18:00", "on the 5th at 18:00" */
export function readTime(iso: string, now: Date): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "";
  const day = recentDay(at, now);
  return `${day === "today" || day === "yesterday" ? day : `on ${day}`} at ${clock(at)}`;
}

/** How it was read, in a line, and whether that is bad news. */
export function readWords(c: Pick<CalendarRow, "readAt" | "problem">, now: Date): { words: string; bad: boolean } {
  if (c.problem === null) return { words: c.readAt === null ? "Not read yet." : `Read ${readTime(c.readAt, now)}.`, bad: false };
  return { words: `${c.problem}${c.readAt === null ? "" : ` What you see is from ${readTime(c.readAt, now).replace(/^on /, "")}.`}`, bad: true };
}

const many = (n: number, one: string, more: string): string => `${n} ${n === 1 ? one : more}`;
/** What of it is not shown, or null. */
export function unreadWords(c: Pick<CalendarRow, "unread" | "cut">): string | null {
  const { repeating, single } = c.unread;
  const parts = [repeating > 0 ? many(repeating, "repeating event", "repeating events") : "", single > 0 ? many(single, "single event", "single events") : ""].filter((w) => w !== "");
  const lost = parts.length === 0 ? "" : `${parts.join(" and ")} could not be read.`;
  const words = `${lost}${c.cut ? `${lost === "" ? "" : " "}There is more in it than AGNTI can show.` : ""}`;
  return words === "" ? null : words;
}

const OLD_MS = 60 * 60_000;
/** Under the days: calendars that could not be read for a while, or null. */
export function oldWords(view: Pick<DaysView, "calendars">, now: Date): string | null {
  const old = view.calendars.filter((c) => c.problem !== null && (c.readAt === null || now.getTime() - Date.parse(c.readAt) > OLD_MS));
  if (old.length === 0) return null;
  const last = old.map((c) => c.readAt).filter((at) => at !== null).sort()[0];
  const names = old.length === view.calendars.length && old.length > 1 ? "Your calendars" : and(old.map((c) => c.name));
  return `${names} can't be read now.${last === undefined ? "" : ` What you see is from ${readTime(last, now).replace(/^on /, "")}.`}`;
}

/** Said when this device keeps another time than the computer AGNTI runs on, or null. */
export function clockWords(offset: number, now: Date): string | null {
  const apart = offset + now.getTimezoneOffset();
  if (apart === 0) return null;
  return `Times are by the clock of the computer AGNTI runs on. It is ${timeWords(Math.abs(apart) * 60_000)} ${apart > 0 ? "ahead of" : "behind"} this device.`;
}

/** From this hour on, Today shows tomorrow as well. */
const EVENING = 18;
/**
 * The days that are not over, by the clock of the computer AGNTI runs on. What was read can be older than today: kept on a phone
 * that was out of reach, or left open past midnight.
 */
export function daysFrom(view: DaysView, now: Date): { today: string; evening: boolean; days: CalendarDay[] } {
  const there = new Date(now.getTime() + view.offset * 60_000), today = there.toISOString().slice(0, 10);
  return { today, evening: there.getUTCHours() >= EVENING, days: view.days.filter((d) => d.date >= today) };
}

export type Place = "over" | "on" | "next" | "later";
/** Where each event of today stands. One that takes none of the owner's time is never what is on or next. */
export function placesOf(events: readonly DayEvent[], now: number): Place[] {
  let next = false;
  return events.map((e) => {
    if (e.allDay || e.start === null || e.end === null) return "later";
    if (e.end <= now && !(e.end === e.start && now - e.end < 60_000)) return "over";
    if (e.free) return "later";
    if (e.start <= now) return "on";
    if (next) return "later";
    next = true;
    return "next";
  });
}

/** "in 5 minutes", "in 1 hour 20 minutes", "in 5 hours" */
export function untilWords(ms: number): string {
  const minutes = Math.max(1, Math.ceil(ms / 60_000));
  return `in ${timeWords((minutes < 180 ? minutes : Math.round(minutes / 60) * 60) * 60_000)}`;
}

/** Under a title: how long, until when, or how long till then. The place has a line of its own. */
export function eventWords(e: DayEvent, place: Place, now: number): string {
  const length = e.start !== null && e.end !== null && e.end > e.start ? timeWords(e.end - e.start) : "";
  const time = place === "on" && e.end !== null && e.end > now ? `Now${e.to === null ? "" : `, until ${e.to}`}`
    : place === "next" && e.start !== null ? `Next, ${untilWords(e.start - now)}${length === "" ? "" : `, for ${length}`}`
      : e.from === null && e.to !== null ? `From the day before, until ${e.to}` : length;
  return start([time, e.free ? "marked as free" : ""].filter((w) => w !== "").join(", "));
}

export const shortTitle = (title: string): string => ([...title].length > 60 ? `${[...title].slice(0, 60).join("").trimEnd()}…` : title);
/** The things that take the whole day, one after another, each cut where it is long so that "and 40 more" is never lost. */
export const allDayWords = (day: Pick<CalendarDay, "events" | "more">): string =>
  `${day.events.filter((e) => e.allDay).map((e) => shortTitle(e.title)).join(", ")}${day.more.allDay > 0 ? `, and ${day.more.allDay} more` : ""}`;

/** "Today at 14:00", "Tuesday 5th January", for an event that stands apart from its day. */
export function whenWords(date: string, today: string, e: Pick<DayEvent, "from">): string {
  return `${dayHeading(date, today).name}${e.from === null ? "" : ` at ${e.from}`}`;
}

/** "Today", "Tomorrow" or the day itself, with its date beside the first two. */
export function dayHeading(date: string, today: string): { name: string; more: string } {
  const day = new Date(`${date}T12:00:00`), away = Math.round((day.getTime() - new Date(`${today}T12:00:00`).getTime()) / 86_400_000);
  return away === 0 ? { name: "Today", more: longDay(day) } : away === 1 ? { name: "Tomorrow", more: longDay(day) } : { name: longDay(day), more: "" };
}
