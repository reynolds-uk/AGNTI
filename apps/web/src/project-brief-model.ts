// What the project page says about where a project stands. Pure functions, so every state can be tested without a browser.
import { shortDay } from "./dates.ts";

/** "today", "yesterday", or the day. */
function dayWords(at: Date, now: Date): string {
  const day = (d: Date): number => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const ago = Math.round((day(now) - day(at)) / 86_400_000);
  return ago === 0 ? "today" : ago === 1 ? "yesterday" : `on ${shortDay(at, now)}`;
}

export type BriefPart = "goal" | "now" | "decided" | "stuck" | "next" | "clash";
export interface BriefLineView { part: BriefPart; text: string; items: number[] }
export interface BriefView {
  state: "none" | "writing" | "ready";
  lines: BriefLineView[];
  by: string | null; madeAt: string | null; notes: number; talks: number; since: number; readable: boolean;
  problem: string | null;
  writer: { name: string; outside: boolean; instead: string | null } | null;
  off: string | null;
}

export const BRIEF_TITLE = "Where it stands";
export const BRIEF_WRITE = "Write it";
export const BRIEF_AGAIN = "Bring up to date";
export const BRIEF_WRITING = "Reading the project";
export const BRIEF_OFFER = "AGNTI can read this project and say what is going on, what you decided, what is stuck and what comes next. It then brings that to every question you ask here.";
/** The parts under headings of their own, in the order they are read. */
export const BRIEF_GROUPS: readonly { part: Exclude<BriefPart, "goal" | "clash">; title: string }[] = [
  { part: "now", title: "Now" }, { part: "stuck", title: "Stuck" }, { part: "next", title: "Next" }, { part: "decided", title: "Decided" },
];

const PARTS = new Set(["goal", "now", "decided", "stuck", "next", "clash"]);
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);
const whole = (v: unknown): number => (typeof v === "number" && Number.isSafeInteger(v) && v > 0 ? v : 0);

export const parseBriefWriter = (v: unknown): BriefView["writer"] => (isObj(v) && text(v.name) !== null ? { name: v.name as string, outside: v.outside === true, instead: text(v.instead) } : null);

/** The brief out of a reply, or null when there is none in it, as in a reply an earlier version gave. */
export function parseBrief(v: unknown): BriefView | null {
  if (!isObj(v) || (v.state !== "none" && v.state !== "writing" && v.state !== "ready") || !Array.isArray(v.lines)) return null;
  const writer = parseBriefWriter(v.writer);
  return {
    state: v.state, writer, by: text(v.by), madeAt: text(v.madeAt), notes: whole(v.notes), talks: whole(v.talks), since: whole(v.since), readable: v.readable !== false, problem: text(v.problem), off: text(v.off),
    lines: v.lines.flatMap((l: unknown) => (isObj(l) && PARTS.has(String(l.part)) && text(l.text) !== null
      ? [{ part: l.part as BriefPart, text: l.text as string, items: Array.isArray(l.items) ? l.items.map(whole).filter((n) => n > 0) : [] }] : [])),
  };
}

const many = (n: number, one: string, more: string): string => `${n} ${n === 1 ? one : more}`;

/** Who would read the project, and where its notes go for that. */
export function writerWords(b: BriefView): string {
  if (b.writer === null) return b.off ?? "";
  if (b.writer.instead !== null) return `${b.writer.instead} may not read your notes, so ${b.writer.name === "Local AI" ? "the local AI" : b.writer.name} writes this, and less well. You can allow it under Your AIs in System.`;
  return b.writer.outside ? `${b.writer.name} writes it, so the project's notes go to ${b.writer.name}. Confidential notes are left out.` : `${b.writer.name === "Local AI" ? "The local AI" : b.writer.name} writes it, and nothing leaves your computer.`;
}

/** "Written today by Harbour AI from 39 notes and 2 conversations. 3 things are new since." */
export function madeWords(b: BriefView, now = new Date()): string {
  if (b.madeAt === null) return "";
  const read = [b.notes > 0 ? many(b.notes, "note", "notes") : "", b.talks > 0 ? many(b.talks, "question you asked", "questions you asked") : ""].filter((w) => w !== "").join(" and ");
  const by = b.by === null ? "" : ` by ${b.by === "Local AI" ? "the local AI" : b.by}`;
  return `Written ${dayWords(new Date(b.madeAt), now)}${by}${read === "" ? "" : ` from ${read}`}.${b.since > 0 ? ` ${many(b.since, "thing is", "things are")} new since.` : ""}`;
}
