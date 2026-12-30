// What an AI is told of the calendars: yesterday, today and the seven days after it, with the title, the time and the place of
// each event. Never a link, who is invited or what is written in it. An AI of a company is told of the calendars the owner
// switched on for that, and of nothing in them that is marked private in any of the calendars.
import { dateOf, daysOf, near, privateIn, together } from "./days.ts";
import type { DayEvent, SharedEvent } from "./days.ts";
import type { CalendarStore } from "./store.ts";

const DAYS_ON = 7;
const MOST = { allDay: 10, timed: 30 };
const OLD_MS = 3 * 60 * 60_000;

export interface Told {
  /** The calendars it may be told of. */
  ids: string[];
  events: SharedEvent[];
  /** There is something in the calendars that it is not told of. */
  partial: boolean;
  /** When the one that was read longest ago was read, if that is worth a word. */
  old: string | null;
}

/** What this AI may be told, or null when that is nothing. `outside` is an AI that is not on this computer. */
export function toldTo(store: CalendarStore, outside: boolean, now: Date): Told | null {
  if (store.damaged) return null;
  const all = store.list();
  const may = all.filter((c) => (!outside || c.shared) && store.state(c.id).readAt !== null);
  if (may.length === 0) return null;
  let kept = 0;
  // A calendar that is not switched on can still know that something is private.
  const isPrivate = outside ? privateIn(all.map((c) => store.state(c.id).events)) : () => false;
  const open = may.map(({ id }) => {
    const events = near(store.state(id).events, now, -1, DAYS_ON + 2);
    const shown = events.filter((e) => !isPrivate(e));
    kept += events.length - shown.length;
    return { id, events: shown };
  });
  const oldest = may.map((c) => store.state(c.id).readAt!).sort()[0]!;
  const missing = may.some((c) => { const { unread, cut } = store.state(c.id); return unread.repeating + unread.single > 0 || cut; });
  return { ids: may.map((c) => c.id), events: together(open), partial: may.length < all.length || kept > 0 || missing, old: now.getTime() - Date.parse(oldest) > OLD_MS ? oldest : null };
}

const end = (d: number): string => (d % 10 === 1 && d !== 11 ? "st" : d % 10 === 2 && d !== 12 ? "nd" : d % 10 === 3 && d !== 13 ? "rd" : "th");
/** "Tuesday the 29th of December", and "today" before it when it is. */
function dayName(date: string, away: number): string {
  const d = new Date(`${date}T12:00:00`);
  const part = (o: Intl.DateTimeFormatOptions): string => new Intl.DateTimeFormat("en-GB", o).format(d);
  const near = away === -1 ? "Yesterday, " : away === 0 ? "Today, " : away === 1 ? "Tomorrow, " : "";
  return `${near}${part({ weekday: "long" })} the ${d.getDate()}${end(d.getDate())} of ${part({ month: "long" })}`;
}

/** Square brackets are how a note is numbered here, and a stranger can write the title of an event. */
const said = (text: string, most: number): string => { const t = [...text.replace(/\[/g, "(").replace(/\]/g, ")").replace(/https?:\/\/\S+/gi, "").replace(/\s+/g, " ").trim()]; return t.length > most ? `${t.slice(0, most).join("")}…` : t.join(""); };

function eventWords(e: DayEvent): string {
  const time = e.allDay ? "all day" : e.from === null ? `until ${e.to}` : e.to === null ? `from ${e.from}` : e.from === e.to ? e.from : `${e.from} to ${e.to}`;
  const place = said(e.place, 80);
  return `${time}, ${said(e.title, 120) || "no title"}${place === "" ? "" : `, at ${place}`}${e.free ? " (marked as free)" : ""}`;
}

export const CALENDAR_HEADER = "THE OWNER'S CALENDAR";
/** Words by which a question asks for the calendar more than for anything else. */
const ASKS = /\b(?:calendar|diary|schedule|agenda|meetings?|appointments?|calls?|events?|free|busy|available|today|tonight|tomorrow|yesterday|week|weekend|mondays?|tuesdays?|wednesdays?|thursdays?|fridays?|saturdays?|sundays?|morning|afternoon|evening|when)\b/i;
export const asksOfTime = (question: string): boolean => ASKS.test(question);

export interface Lines { head: string; /** One for each day that has something, the most wanted first, with the shorter ways to say it after the whole one. */ days: { away: number; ways: string[] }[]; foot: string[] }

/** The part for one question, or null when there is nothing to say. Inside a project, only the events that name it. */
export function calendarLines(told: Told, project: { name: string; names: (text: string) => boolean } | null, now: Date): Lines | null {
  const events = project === null ? told.events : told.events.filter((e) => project.names(`${e.title}\n${e.place}`));
  const days = daysOf(events, now, -1, DAYS_ON + 2, MOST).map((d, i) => ({ away: i - 1, name: dayName(d.date, i - 1), events: d.events, more: d.more.allDay + d.more.timed }));
  const full = days.filter((d) => d.events.length > 0);
  if (project !== null && full.length === 0) return null;
  const about = project === null ? `${CALENDAR_HEADER}, yesterday to a week from now.` : `IN THE OWNER'S CALENDAR, what names ${said(project.name, 120)}, yesterday to a week from now.`;
  const old = told.old === null ? "" : ` It was last read on ${dayName(dateOf(new Date(told.old)), Number.NaN)}, so it may have changed.`;
  const none = days.filter((d) => d.events.length === 0 && d.away >= 0).map((d) => d.name.replace(/ of \p{L}+$/u, ""));
  const foot = project !== null ? []
    : told.partial ? ["You are not told all that is in the calendar, so do not say that a time is free."]
      : none.length === 0 ? [] : [`Nothing is in it for: ${none.join("; ")}.`];
  return {
    head: `${about}${old} These lines have no number, so give none for them.`, foot,
    // Today and what is ahead matter more than what is over.
    days: full.sort((a, b) => (a.away < 0 ? 99 : a.away) - (b.away < 0 ? 99 : b.away)).map((d) => ({ away: d.away, ways: [d.events.length, 12, 6, 3, 1].filter((n, i) => i === 0 || n < d.events.length).map((n) =>
      `- ${d.name}: ${d.events.slice(0, n).map(eventWords).join("; ")}${n < d.events.length + d.more ? `; and ${d.events.length + d.more - n} more that are not shown here` : ""}.`) })),
  };
}
