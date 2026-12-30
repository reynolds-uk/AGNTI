// The sources beside a conversation in view: one row per cited item, with the words that identify it.
// No React here, so it can be tested on its own.
import type { Said } from "./chat-store.ts";
import type { AnswerSource } from "./answer.tsx";
import { splitCitations, withoutTrailingSpace } from "./cite-split.ts";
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
  /** What the note says. */
  words: string;
  name: string;
  date: string;
}

export interface ChatNumberedAnswer {
  text: string;
  sources: AnswerSource[];
  used: number[];
}

export interface ChatSourcesModel {
  rows: ChatSourceRow[];
  /** Each answer's words and sources with its conversation-wide numbers, keyed by turn key. */
  answers: Map<number, ChatNumberedAnswer>;
}

/** A file of a long-named folder by its own name: with the folder first, every row would begin alike and none would say more. */
export const shortPlace = (title: string): string => (title.length > 40 && title.includes("/") ? title.slice(title.lastIndexOf("/") + 1) || title : title);

/** The plain word for a source's kind. */
export function sourceKindLabel(kind: string): string {
  return KIND_WORDS[kind] ?? "Source";
}

/** The local citation numbers an answer uses, in the order it first cites them. */
function citedLocals(
  text: string,
  writing: boolean,
  used: readonly number[],
  sourcesByN: Map<number, AnswerSource>,
): number[] {
  const order: number[] = [];
  const seen = new Set<number>();
  const add = (n: number) => {
    if (!Number.isSafeInteger(n) || n < 1 || seen.has(n) || !sourcesByN.has(n)) return;
    seen.add(n);
    order.push(n);
  };
  if (used.length > 0) {
    for (const n of used) add(n);
    return order;
  }
  // While an answer is still being written, its used list has not arrived yet.
  if (writing && typeof text === "string") {
    const highest = [...sourcesByN.keys()].reduce((max, n) => (n > max ? n : max), 0);
    for (const part of splitCitations(text, highest)) {
      if ("cite" in part) add(part.cite);
    }
  }
  return order;
}

/** Rewrites an answer's local citation numbers to its conversation-wide numbers. */
function renumberedText(text: string, numbers: Map<number, number>, highest: number): string {
  let out = "";
  for (const part of splitCitations(text, highest, { keepSpaceBefore: true })) {
    if ("text" in part) {
      out += part.text;
      continue;
    }
    const n = numbers.get(part.cite);
    if (n !== undefined) out += `[${n}]`;
    else out = withoutTrailingSpace(out);
  }
  return out;
}

/** What an answer became, kept as long as the answer itself: a long conversation is numbered again for every few words that arrive. */
const renumbered = new WeakMap<object, { by: string; text: string }>();

/** The source rows in view, oldest answer first, numbered once in the order each item is first cited. */
export function chatSources(turns: readonly Said[] | null | undefined): ChatSourcesModel {
  const rows: ChatSourceRow[] = [];
  const answers = new Map<number, ChatNumberedAnswer>();
  const numberById = new Map<number, number>();
  if (!Array.isArray(turns)) return { rows, answers };
  for (const turn of turns) {
    const answer = turn?.answer;
    if (!answer) continue;
    const sources: AnswerSource[] = Array.isArray(answer.sources) ? answer.sources : [];
    const sourcesByN = new Map<number, AnswerSource>();
    for (const source of sources) {
      if (source && !sourcesByN.has(source.n)) sourcesByN.set(source.n, source);
    }
    const usedLocals = Array.isArray(answer.used) ? answer.used : [];
    const order = citedLocals(answer.text, answer.writing === true, usedLocals, sourcesByN);
    const localToGlobal = new Map<number, number>();
    for (const local of order) {
      const source = sourcesByN.get(local)!;
      let n = numberById.get(source.id);
      if (n === undefined) {
        n = rows.length + 1;
        numberById.set(source.id, n);
        rows.push({
          id: source.id,
          n,
          kind: source.kind,
          kindLabel: sourceKindLabel(source.kind),
          words: source.text ?? "",
          name: shortPlace(source.source?.title ?? ""),
          date: shortDay(new Date(source.at)),
        });
      }
      localToGlobal.set(local, n);
    }

    const used: number[] = [];
    const seenUsed = new Set<number>();
    for (const local of usedLocals) {
      const n = localToGlobal.get(local);
      if (n === undefined || seenUsed.has(n)) continue;
      seenUsed.add(n);
      used.push(n);
    }

    const outSources: AnswerSource[] = [];
    const seenSources = new Set<number>();
    for (const source of sources) {
      const n = localToGlobal.get(source.n);
      if (n === undefined || seenSources.has(n)) continue;
      seenSources.add(n);
      outSources.push({ ...source, n });
    }

    const highest = sources.reduce((max, source) => (source.n > max ? source.n : max), 0);
    const by = JSON.stringify([highest, ...localToGlobal]);
    let done = renumbered.get(answer);
    if (done?.by !== by) {
      done = { by, text: renumberedText(typeof answer.text === "string" ? answer.text : "", localToGlobal, highest) };
      renumbered.set(answer, done);
    }
    answers.set(turn.key, {
      text: done.text,
      sources: outSources,
      used,
    });
  }
  rows.sort((a, b) => a.n - b.n);
  return { rows, answers };
}

/** The item a local citation mark in one turn points at, or null when the number is not a used source. */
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

/** The notes that these words name by number, in the order of the list: for an answer that was stopped, which has no list of its own. */
export function citedIn(text: string, sources: readonly { n: number }[]): number[] {
  const named = new Set([...text.matchAll(/\[(\d{1,3})\]/g)].map((m) => Number(m[1])));
  return sources.filter((s) => named.has(s.n)).map((s) => s.n);
}
