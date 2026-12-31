// The one list of all work: how it is divided, what each row says, and what its buttons are called. Pure functions.
import type { WorkDo, WorkItem, WorkState } from "../../../packages/shared/src/work-item.ts";
import { whenWords } from "./standing-model.ts";
import { plainVerdict } from "./verdict-words.ts";

export type GroupId = "you" | "working" | "next" | "paused" | "repeat" | "over";
export interface Group { id: GroupId; title: string; items: WorkItem[] }
const TITLES: Record<GroupId, string> = { you: "For you", working: "Working", next: "Next", paused: "Paused", repeat: "Set for later", over: "Finished" };
const groupOf = (s: WorkState): GroupId => (s === "done" || s === "failed" || s === "stopped" ? "over" : s);

/** What is going on, and what stands by. On a wide screen they stand beside each other. Groups with nothing in them are left out. */
export function groups(items: readonly WorkItem[]): { going: Group[]; standing: Group[] } {
  const of = (ids: GroupId[]): Group[] => ids.map((id) => ({ id, title: TITLES[id], items: items.filter((i) => groupOf(i.state) === id) })).filter((g) => g.items.length > 0);
  return { going: of(["you", "working", "next", "paused"]), standing: of(["repeat", "over"]) };
}

/** Set to be done one time, and not again and again. */
export const isOnce = (i: Pick<WorkItem, "line">): boolean => i.line.startsWith("Once");

/** What a row says. A check writes its reasons for the log, and here they are put another way. */
export const workLine = (i: Pick<WorkItem, "kind" | "line" | "state">): string => (i.kind === "job" && (i.state === "failed" || i.state === "stopped") ? plainVerdict(i.line) || i.line : i.line);

const n = (count: number, one: string, many: string): string | null => (count === 0 ? null : count === 1 ? one : many.replace("#", String(count)));
/** The whole list in a sentence, for the top of the page. */
export function countWords(items: readonly WorkItem[], held: boolean): string {
  const count = (s: GroupId): number => items.filter((i) => groupOf(i.state) === s).length;
  const parts = [n(count("working"), "1 working", "# working"), n(count("you"), "1 for you", "# for you"), n(count("next"), "1 next", "# next"), n(count("paused"), "1 paused", "# paused")].filter((p) => p !== null);
  return `${held ? "Everything is paused. " : ""}${parts.length === 0 ? held ? "" : "Nothing is being done now." : `${parts.join(", ")}.`}`.trim();
}

/** What each thing to do is called, for this kind of work. The same words on every screen. */
export function doWords(i: Pick<WorkItem, "kind" | "state">, what: WorkDo): string {
  switch (what) {
    case "stop": return i.state === "next" ? "Take out of the line" : "Stop";
    case "pause": return "Pause";
    case "go": return i.kind === "standing" || i.kind === "schedule" ? "Let it run" : "Carry on";
    case "more": return "Say more";
    case "now": return "Run now";
    case "again": return "Do it again";
    case "away": return i.kind === "change" && (i.state === "you" || i.state === "paused") ? "Throw away" : "Put away";
    case "end": return "End it";
    case "change": return "Change it";
  }
}

/** The button for its own page, or null when there is nothing more to see there. */
export function openWords(i: Pick<WorkItem, "kind" | "state" | "opens">): string {
  if (i.kind === "standing") return i.state === "you" && i.opens !== null ? "Read it" : i.state === "working" && i.opens !== null ? "Watch" : "Look";
  if (i.kind === "compare" && i.state === "you") return "Choose";
  if (i.kind === "recording") return i.state === "you" ? "Look at it" : "Look";
  return i.kind === "change" && i.state === "you" ? "Look at it" : "Look";
}

/** What is done most with a row like this stands on it. The rest is behind its menu. Null when that is looking at it. */
export function mainDo(i: Pick<WorkItem, "kind" | "state" | "bad" | "can">): WorkDo[] {
  const have = (...w: WorkDo[]): WorkDo[] => w.filter((x) => i.can.includes(x));
  switch (i.state) {
    case "working": return have("pause", "stop");
    case "paused": return have("go");
    case "repeat": return i.can.includes("go") ? have("go") : have("now");
    case "failed": case "stopped": return i.can.includes("go") ? have("go") : have("again");
    // One that went wrong is done again more often than it is read.
    case "you": return i.bad && i.kind !== "standing" ? (i.can.includes("go") ? have("go") : i.can.includes("again") ? have("again") : i.kind === "job" ? have("away") : []) : [];
    default: return [];
  }
}

/** Said before something that can't be taken back. Null when it is done at once. */
export function askFirst(i: Pick<WorkItem, "kind" | "state" | "title">, what: WorkDo): { title: string; body: string; action: string; keep: string } | null {
  if (what === "end") return { title: i.kind === "schedule" ? "End this schedule?" : "End this standing job?", body: `It will not run again. What it ${i.kind === "schedule" ? "did stays in Work" : "wrote stays in Chat"}.`, action: "End it", keep: "Keep it" };
  if (what === "away" && i.kind === "change" && (i.state === "you" || i.state === "paused")) return { title: "Throw this change away?", body: `What was made for "${i.title}" is not kept. Your code stays as it is.`, action: "Throw it away", keep: "Keep it" };
  return null;
}

/** "4m 12s", counted on from when the list was read. */
export function elapsed(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  return h >= 48 ? `${Math.floor(h / 24)} days` : h > 0 ? `${h}h ${m}m` : m > 0 ? `${m}m ${s % 60}s` : `${s}s`;
}

/** Who and when, in one quiet line under what it says. */
export function metaWords(i: WorkItem, now: Date): string {
  const when = i.at === null ? null : i.state === "repeat" ? (i.can.includes("go") ? null : `${isOnce(i) ? "" : "next "}${whenWords(i.at, now)}`) : whenWords(i.at, now);
  return [i.project?.name, i.by, when].filter((x) => x !== undefined && x !== null && x !== "").join(", ").replace(/^./, (c) => c.toUpperCase());
}

/** Where the row goes in the line when it is moved one place, or null when it can't. */
export function moved(next: readonly WorkItem[], key: string, by: -1 | 1): { before: string | null } | null {
  const at = next.findIndex((i) => i.key === key), to = at + by;
  if (at < 0 || to < 0 || to >= next.length) return null;
  return { before: by === -1 ? next[to]!.key : next[to + 1]?.key ?? null };
}

/** What Today shows of it: at most five, those for the owner first. They stay there until the owner has done something with them. */
export function todayWork(view: { held: string | null; items: WorkItem[] } | null): { rows: WorkItem[]; more: string; /** Those for the owner. */ yours: WorkItem[] } {
  if (view === null) return { rows: [], more: "", yours: [] };
  // A job that waits for a yes stands at the top of Today already.
  const yours = view.items.filter((i) => i.state === "you" && (i.kind !== "job" || i.bad));
  const all = [...yours, ...view.items.filter((i) => i.state === "working"), ...view.items.filter((i) => i.state === "paused")];
  const next = view.items.filter((i) => i.state === "next").length, left = Math.max(0, all.length - 5) + next;
  return { rows: all.slice(0, 5), more: view.held !== null ? "Everything is paused" : left > 0 ? `${left} more on Work` : "", yours };
}

/** What ended between two readings, to be told wherever the owner is. Nothing that was stopped by hand. */
export function ended(before: readonly WorkItem[], now: readonly WorkItem[]): WorkItem[] {
  const working = new Set(before.filter((i) => i.state === "working" && i.kind !== "chat").map((i) => i.key));
  return now.filter((i) => working.has(i.key) && (i.state === "you" || i.state === "done" || i.state === "failed" || (i.state === "paused" && i.bad)));
}
export const endedWords = (i: WorkItem): string => `${i.title.length > 44 ? `${i.title.slice(0, 42).trimEnd()}…` : i.title} ${i.bad ? (i.state === "paused" ? "is paused" : "needs a look") : "is ready"}`;
