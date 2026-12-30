// The events of the calendars, day by day. A day is a day of the computer AGNTI runs on, and so is each time that is written out.
import { createHash } from "node:crypto";
import type { CalendarEvent, Secret } from "./ical.ts";
import type { EventLink } from "./link.ts";

/** An event, and the calendars it stands in. */
export type SharedEvent = CalendarEvent & { calendars: string[] };
/** An event as it falls on one day. `from` is null when it began before the day, and `to` when it goes on after it. */
export interface DayEvent {
  /** What it is asked for by. */ id: string;
  title: string; place: string; allDay: boolean; from: string | null; to: string | null;
  start: string | null; end: string | null; free: boolean; private: boolean; link: EventLink | null; calendars: string[];
}
/** `more` is how many there are beside the ones that are given. */
export interface Day { date: string; events: DayEvent[]; more: { allDay: number; timed: number } }
/** The most of each kind that a day gives. A calendar can hold thousands. */
export interface Most { allDay: number; timed: number }
export const MOST_A_DAY: Most = { allDay: 8, timed: 60 };

const two = (n: number): string => String(n).padStart(2, "0");
export const dateOf = (d: Date): string => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
const clock = (moment: number): string => { const d = new Date(moment); return `${two(d.getHours())}:${two(d.getMinutes())}`; };

export const timeOf = (e: CalendarEvent): string => (e.allDay ? `${e.first} ${e.last}` : `${e.start} ${e.end}`);
const startOf = (e: CalendarEvent): string => (e.allDay ? e.first : String(e.start));
/** A title as it is held against another: without its capitals, signs and spaces. */
export const nameOf = (e: { title: string }): string => e.title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** The same, short and unreadable. Null for one that has no words. */
export const titleMark = (title: string): string | null => { const name = nameOf({ title }); return name === "" ? null : createHash("sha256").update(name).digest("base64url").slice(0, 22); };

/**
 * The events of several calendars, each once. One that two calendars hold is told by the name it goes by in both, or, where a
 * copy was made, by its title and its time. Both must have the same link, or none: whoever writes a calendar could else put a
 * link on a meeting in another. What is shown is what the first of them says. Two that look alike in one calendar are left as they are.
 */
export function together(calendars: { id: string; events: readonly CalendarEvent[] }[]): SharedEvent[] {
  const out: SharedEvent[] = [];
  const known = new Map<string, SharedEvent>();
  const keysOf = (e: CalendarEvent): string[] => [`id ${e.id}`, ...(nameOf(e) === "" ? [] : [`as ${nameOf(e)}`])].map((k) => `${k} ${timeOf(e)} ${e.link?.url ?? ""}`);
  for (const { id, events } of calendars) {
    const mine: SharedEvent[] = [];
    for (const e of events) {
      const same = keysOf(e).map((k) => known.get(k)).find((k) => k !== undefined);
      if (same === undefined) { mine.push({ ...e, calendars: [id] }); continue; }
      if (!same.calendars.includes(id)) same.calendars.push(id);
      same.free &&= e.free;
      same.private ||= e.private;
    }
    for (const e of mine) { out.push(e); for (const key of keysOf(e)) known.set(key, e); }
  }
  return out;
}

/**
 * Whether an event is private in any of these calendars: by the name its series goes by, or, where a copy was made, by its title
 * and when it starts. One calendar can have a mark that the other lost. Where a private one could not be read, its title alone is
 * enough. When one calendar does not know all that is private in it, everything is taken for private.
 */
export function privateIn(calendars: readonly { events: readonly CalendarEvent[]; secret: Secret }[]): (e: CalendarEvent) => boolean {
  if (calendars.some((c) => c.secret.full)) return () => true;
  const series = new Set(calendars.flatMap((c) => c.secret.series)), titles = new Set(calendars.flatMap((c) => c.secret.titles)), alike = new Set<string>();
  for (const { events } of calendars) for (const e of events) if (e.private) { series.add(e.series); alike.add(`${nameOf(e)} ${startOf(e)}`); }
  return (e) => e.private || series.has(e.series) || alike.has(`${nameOf(e)} ${startOf(e)}`) || (titles.size > 0 && titles.has(titleMark(e.title) ?? ""));
}

/** The events that touch these days, in the order a day has them. */
function between<E extends CalendarEvent>(events: readonly E[], begins: number, ends: number): E[] {
  const first = dateOf(new Date(begins)), after = dateOf(new Date(ends));
  return events.filter((e) => (e.allDay ? e.first < after && e.last >= first : e.start < ends && (e.end > begins || e.start >= begins)));
}
const dayFrom = (now: Date, n: number): number => new Date(now.getFullYear(), now.getMonth(), now.getDate() + n).getTime();
/** The same, for `count` days from `skip` days after today. */
export const near = <E extends CalendarEvent>(events: readonly E[], now: Date, skip: number, count: number): E[] => between(events, dayFrom(now, skip), dayFrom(now, skip + count));

const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** `count` days, the first of them `skip` days from today, each with at most so many events. */
export function daysOf(all: readonly SharedEvent[], now: Date, skip: number, count: number, most: Most = MOST_A_DAY): Day[] {
  // Sorted once for all the days: by title among those that take whole days, and by time among the others.
  const events = near(all, now, skip, count).sort((a, b) => (a.allDay || b.allDay ? Number(b.allDay) - Number(a.allDay) || compare(a.title, b.title) : a.start - b.start || a.end - b.end || compare(a.title, b.title)));
  return Array.from({ length: count }, (_, i) => {
    const begins = dayFrom(now, skip + i), ends = dayFrom(now, skip + i + 1);
    const days: DayEvent[] = [], timed: DayEvent[] = [], more = { allDay: 0, timed: 0 };
    for (const e of between(events, begins, ends)) {
      // One that takes the whole of this day is like a thing of the day.
      const allDay = e.allDay || (e.start <= begins && e.end >= ends);
      const list = allDay ? days : timed, kind = allDay ? "allDay" : "timed";
      if (list.length >= most[kind]) { more[kind]++; continue; }
      list.push({
        id: e.id, title: e.title, place: e.place, free: e.free, private: e.private, link: e.link, calendars: e.calendars, allDay,
        ...(e.allDay ? { start: null, end: null } : { start: new Date(e.start).toISOString(), end: new Date(e.end).toISOString() }),
        from: e.allDay || allDay || e.start < begins ? null : clock(e.start), to: e.allDay || allDay || e.end > ends ? null : clock(e.end),
      });
    }
    return { date: dateOf(new Date(begins)), events: [...days, ...timed], more };
  });
}
