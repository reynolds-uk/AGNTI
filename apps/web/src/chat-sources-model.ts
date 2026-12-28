// The sources beside a conversation in view: one row per cited item, with the words that identify it.
// No React here, so it can be tested on its own.
import type { Said } from "./chat-store.ts";
import { shortDay } from "./dates.ts";

export const CHAT_SOURCES_TITLE = "Sources";
export const CHAT_SOURCES_CLOSE_LABEL = "Close sources";
export const CHAT_SOURCES_OPEN_LABEL = "Show sources";
export const CHAT_SOURCES_CLOSED_KEY = "agnti.chat.sources.closed";

const KIND_WORDS: Record<string, string> = {
  note: "Note",
  decision: "Decision",
  fact: "Fact",
  commitment: "Promise",
};

export interface ChatSourceRow {
  id: number;
  n: number;
  kind: string;
  kindLabel: string;
  name: string;
  date: string;
}

export interface ChatSourcesModel {
  rows: ChatSourceRow[];
}

/** The plain word for a source's kind. */
export function sourceKindLabel(kind: string): string {
  return KIND_WORDS[kind] ?? "Source";
}

/** The source rows in view, oldest answer first, with one row for each item the answers used. */
export function chatSources(turns: readonly Said[] | null | undefined): ChatSourcesModel {
  const rows: ChatSourceRow[] = [];
  const seen = new Set<number>();
  if (!Array.isArray(turns)) return { rows };
  for (const turn of turns) {
    const answer = turn?.answer;
    if (!answer) continue;
    const used = new Set(Array.isArray(answer.used) ? answer.used : []);
    const listed = [...answer.sources]
      .filter((source) => used.has(source.n))
      .sort((a, b) => a.n - b.n);
    for (const source of listed) {
      if (seen.has(source.id)) continue;
      seen.add(source.id);
      rows.push({
        id: source.id,
        n: source.n,
        kind: source.kind,
        kindLabel: sourceKindLabel(source.kind),
        name: source.source?.title ?? "",
        date: shortDay(new Date(source.at)),
      });
    }
  }
  return { rows };
}

/** The item a citation mark in one turn points at, or null when the number is not a used source. */
export function sourceIdFor(turn: Said | null | undefined, cite: number): number | null {
  const answer = turn?.answer;
  if (!answer || !Number.isSafeInteger(cite) || cite < 1) return null;
  const used = new Set(answer.used);
  const found = answer.sources.find((source) => source.n === cite && used.has(source.n));
  return found ? found.id : null;
}

/** Reads the citation number from a source mark's accessible name. */
export function citationFromMarkLabel(label: string): number | null {
  const match = /^Source (\d+):/.exec(label.trim());
  if (!match) return null;
  const n = Number(match[1]);
  return Number.isSafeInteger(n) && n >= 1 ? n : null;
}

type SourceStorage = Pick<Storage, "getItem" | "setItem">;

function browserStorage(): SourceStorage | null {
  try {
    if (typeof localStorage === "undefined") return null;
    return localStorage;
  } catch {
    return null;
  }
}

/** Whether the sources panel was closed on this device. Unreadable storage counts as open. */
export function readSourcesClosed(storage: SourceStorage | null = browserStorage()): boolean {
  try {
    return storage?.getItem(CHAT_SOURCES_CLOSED_KEY) === "1";
  } catch {
    return false;
  }
}

/** Remembers the sources panel's closed choice on this device, best effort. */
export function writeSourcesClosed(closed: boolean, storage: SourceStorage | null = browserStorage()): void {
  try {
    storage?.setItem(CHAT_SOURCES_CLOSED_KEY, closed ? "1" : "0");
  } catch {
    // A blocked or full storage leaves the panel working for this visit.
  }
}
