// What Today says first: how many things need the owner, which they are, and the week ahead. No React here, so it can be tested.
import { clock, ordinal, recentDay } from "./dates.ts";
import type { ActivityEvent } from "./today-api.ts";
import type { TodayGroup } from "./today-model.ts";

const WORDS = ["Nothing", "One thing", "Two things", "Three things", "Four things", "Five things", "Six things", "Seven things", "Eight things", "Nine things"];
const NEEDS = new Set(["yes", "stuck", "due"]);
export const READ_LIMIT = 5;
export const READ_TITLE = "Ready to read";
export const WEEK_TITLE = "The week ahead";

/** The groups that are things to act on now, apart from those that can wait. */
export function needsYou(groups: readonly TodayGroup[]): { now: TodayGroup[]; later: TodayGroup[] } {
  return { now: groups.filter((g) => NEEDS.has(g.id)), later: groups.filter((g) => !NEEDS.has(g.id)) };
}

/** The first words on Today, or its plain name while it is not known what they are. `ready` is what AGNTI finished and nobody has read. */
export function todayStatement(count: number | null, ready = 0): string {
  if (count === null) return "Today";
  if (count === 0 && ready > 0) return ready === 1 ? "One thing is ready to look at." : `${WORDS[ready] ?? `${ready} things`} are ready to look at.`;
  if (count === 1) return "One thing needs you today.";
  return `${WORDS[count] ?? `${count} things`} need${count === 0 ? "s" : ""} you${count === 0 ? "" : " today"}.`;
}

export interface ToRead { key: string; title: string; detail: string; opens: string }

/** Jobs that finished since the owner last looked: each is something to read. The rest of what happened is left where it was. `told` is what the page says elsewhere. */
export function toRead(events: readonly ActivityEvent[], now: Date = new Date(), told: ReadonlySet<string> = new Set()): { read: ToRead[]; rest: ActivityEvent[] } {
  const read: ToRead[] = [];
  const rest: ActivityEvent[] = [];
  const newest = [...events].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  for (const e of newest) {
    const opens = typeof e.opens === "string" && e.opens.startsWith("/") ? e.opens : null;
    // It stands under Work on the same page, with what can be done about it.
    if ((e.kind === "job-finished" || e.kind === "job-stopped") && opens !== null && told.has(opens)) continue;
    if (e.kind === "job-finished" && opens !== null && read.length < READ_LIMIT && e.title.trim() !== "") {
      read.push({ key: opens, title: e.title.trim(), detail: `Finished ${recentDay(new Date(e.at), now)} at ${clock(new Date(e.at))}`, opens });
    } else rest.push(e);
  }
  return { read, rest };
}

export interface WeekDay { key: string; day: string; today: boolean; items: { id: number; title: string }[]; more: number; /** How many of this day stand as cards over the week, and are not said again. */ above: number }
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const IN_A_DAY = 3;

/** Seven days from today, with the promises that fall on each. One that is overdue stands on today, and one that has a card of its own is only counted. */
export function weekAhead(promises: readonly { id: number; text: string; due: string | null }[], now: Date, carded: ReadonlySet<number> = new Set()): WeekDay[] {
  const pad = (n: number): string => String(n).padStart(2, "0");
  const keyOf = (d: Date): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const first = keyOf(now);
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
    const key = keyOf(d);
    const all = promises.filter((p) => p.due !== null && (p.due === key || (i === 0 && p.due < first))), on = all.filter((p) => !carded.has(p.id));
    return {
      key, day: `${DAYS[d.getDay()]} ${ordinal(d.getDate())}`, today: i === 0,
      items: on.slice(0, IN_A_DAY).map((p) => ({ id: p.id, title: p.text })), more: Math.max(0, on.length - IN_A_DAY), above: all.length - on.length,
    };
  });
}
