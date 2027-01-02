// The owner's notes as a whole: the copies that are made of them, and whether another AI app may read them. Pure functions.
import { countWords } from "./count-words.ts";
import { clock, recentDay } from "./dates.ts";
import { guide } from "./guide.ts";

export interface Disk { path: string; name: string; free: number }
export interface CopiesView {
  /** When the last one was made on AGNTI's own computer. */ lastAt: string | null; copies: number;
  /** The disk that was chosen for a second copy. */ other: { disk: string | null; name: string | null; here: boolean; lastAt: string | null; problem: string | null; copies: number };
  disks: Disk[];
}
export type Offers = "work" | "personal" | "all";
export interface AppsView { on: boolean; reason: string | null; offers: Offers; path: string; readsToday: number; lastReadAt: string | null; /** Set in the settings file, and changed only there. */ byFile: boolean; /** Said once, when it is made. */ key: string | null }

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v : null);
const when = (v: unknown): string | null => (typeof v === "string" && Number.isFinite(Date.parse(v)) ? v : null);
const count = (v: unknown): number => (typeof v === "number" && Number.isSafeInteger(v) && v > 0 ? v : 0);

export function parseCopies(v: unknown): CopiesView | null {
  if (!isObj(v) || !isObj(v.other) || !Array.isArray(v.disks)) return null;
  const o = v.other;
  return {
    lastAt: when(v.lastAt), copies: count(v.copies), other: { disk: text(o.disk), name: text(o.name), here: o.here === true, lastAt: when(o.lastAt), problem: text(o.problem), copies: count(o.copies) },
    disks: v.disks.flatMap((d: unknown) => (isObj(d) && text(d.path) && text(d.name) ? [{ path: String(d.path), name: String(d.name), free: count(d.free) }] : [])),
  };
}
export function parseApps(v: unknown): AppsView | null {
  if (!isObj(v) || typeof v.on !== "boolean" || !["work", "personal", "all"].includes(String(v.offers)) || typeof v.path !== "string" || !v.path.startsWith("/")) return null;
  return { on: v.on, reason: text(v.reason), offers: v.offers as Offers, path: v.path, readsToday: count(v.readsToday), lastReadAt: when(v.lastReadAt), byFile: v.byFile === true, key: text(v.key) };
}

/** "today at 04:02" */
export function atWords(iso: string, now: Date): string { const d = new Date(iso); return `${recentDay(d, now)} at ${clock(d)}`; }
export const copiesLine = (v: Pick<CopiesView, "lastAt" | "copies">, now: Date): string =>
  v.lastAt === null ? "None yet. The first is made tonight." : `The last one was made ${atWords(v.lastAt, now)}. ${countWords(v.copies, "copy is", "copies are")} kept.`;
export function diskLine(o: CopiesView["other"], now: Date): { words: string; bad: boolean } {
  if (o.problem !== null) return { words: `${o.problem}${o.lastAt === null ? "" : ` The last copy there was made ${atWords(o.lastAt, now)}.`}`, bad: true };
  if (!o.here) return { words: `It isn't connected now.${o.lastAt === null ? "" : ` The last copy there was made ${atWords(o.lastAt, now)}.`} AGNTI goes on when it is back.`, bad: false };
  return { words: o.lastAt === null ? "The first copy is made tonight." : `The last copy there was made ${atWords(o.lastAt, now)}.`, bad: false };
}
/** "412 GB free" */
export function freeWords(bytes: number): string {
  const gb = bytes / 1e9;
  return gb >= 1_000 ? `${(gb / 1_000).toFixed(1)} TB free` : gb >= 1 ? `${Math.round(gb)} GB free` : `${Math.round(bytes / 1e6)} MB free`;
}

export const OFFER_ROWS: readonly { value: Offers; title: string; line: string }[] = [
  { value: "work", title: "Work projects", line: "Nothing of the personal ones" },
  { value: "personal", title: "Personal projects", line: "Nothing of the ones for work" },
  { value: "all", title: "All of them", line: "Notes in no project too" },
];
export const APPS_TITLE = "Let another AI app read them";
export const APPS_LINE = "Such as the desktop app of a company. It can search and read your notes, and change nothing. A confidential note is never shown to it.";
export const APPS_DOCS_HREF = guide("other-apps");
export const readsLine = (v: Pick<AppsView, "readsToday" | "lastReadAt">, now: Date): string =>
  v.lastReadAt === null ? "Nothing has read them yet." : `${v.readsToday === 0 ? "Not read today" : countWords(v.readsToday, "read today", "reads today")}. The last time was ${atWords(v.lastReadAt, now)}.`;
/** What most apps take, as one piece to paste. */
export const appConfig = (address: string, key: string): string => JSON.stringify({ mcpServers: { agnti: { type: "http", url: address, headers: { Authorization: `Bearer ${key}` } } } }, null, 2);
