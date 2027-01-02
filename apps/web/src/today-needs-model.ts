// What Today says first: how many things need the owner, and which they are. No React here, so it can be tested.
import { clock, recentDay } from "./dates.ts";
import type { ActivityEvent } from "./today-api.ts";
import type { TodayGroup } from "./today-model.ts";

const WORDS = ["Nothing", "One thing", "Two things", "Three things", "Four things", "Five things", "Six things", "Seven things", "Eight things", "Nine things"];
const NEEDS = new Set(["yes", "stuck", "due"]);
export const READ_LIMIT = 5;
export const READ_TITLE = "Ready to read";

/** The groups that are things to act on now, apart from those that can wait. */
export function needsYou(groups: readonly TodayGroup[]): { now: TodayGroup[]; later: TodayGroup[] } {
  return { now: groups.filter((g) => NEEDS.has(g.id)), later: groups.filter((g) => !NEEDS.has(g.id)) };
}

/** The first words on Today, or its plain name while it is not known what they are. `ready` is what AGNTI finished and nobody has read. */
export function todayStatement(count: number | null, ready = 0): string {
  if (count === null) return "Today";
  if (count === 0 && ready > 0) return ready === 1 ? "One thing is ready to look at." : `${WORDS[ready] ?? `${ready} things`} are ready to look at.`;
  if (count === 1) return "One thing needs you today.";
  return `${WORDS[count] ?? `${count} things`} need${count === 0 ? "s" : ""} you today.`;
}

export interface ToRead { key: string; title: string; detail: string; opens: string }

/** Jobs that finished since the owner last looked: each is something to read. `told` is what the page says elsewhere. */
export function toRead(events: readonly ActivityEvent[], now: Date = new Date(), told: ReadonlySet<string> = new Set()): ToRead[] {
  return [...events].sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
    .filter((e) => e.kind === "job-finished" && typeof e.opens === "string" && e.opens.startsWith("/") && !told.has(e.opens) && e.title.trim() !== "").slice(0, READ_LIMIT)
    .map((e) => ({ key: e.opens!, title: e.title.trim(), detail: `Finished ${recentDay(new Date(e.at), now)} at ${clock(new Date(e.at))}`, opens: e.opens! }));
}
