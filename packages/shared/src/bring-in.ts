// Bringing notes in from the screen: the limits and the file names, read by the screen and by the server alike.
import { dayKey } from "./day.ts";
import { dueDate } from "./due.ts";

export const BRING_IN_LIMITS = {
  files: 200,
  fileBytes: 1024 * 1024,
  bytes: 5 * 1024 * 1024,
  notes: 5000,
  noteCharacters: 20_000,
} as const;

/** Why a whole file stays out: not text or Markdown, too big, unreadable, lines too long to read, or here already. */
export type BringInWhy = "kind" | "big" | "unreadable" | "tangled" | "same";

/** What comes in from one file, in counts. Only the promises whose day has moved are named, for the owner to say what is meant. */
export interface BringInFile {
  name: string;
  notes: number;
  /** Lines with words in them that do not become notes: headings, tables, code and pictures on their own. */
  leftOut: number;
  /** Notes over the longest an item may be. */
  tooLong: number;
  /** Notes the project already has from this file. */
  already: number;
  why: BringInWhy | null;
  /** How many of the notes are promises with a day that is still to come. Left out when there are none. */
  promises?: number;
  /** How many that come in are in another project too, from the same file. */
  elsewhere?: number;
  /** Open tasks whose day has gone by. They come in as notes unless the owner wants them on Today. */
  overdue?: number;
  /** Promises that the project has from this file with another day: how many, and the first of them. `from` is null for a confidential one. */
  moved?: { count: number; first: { text: string; from: string | null; to: string }[] };
}

/**
 * What a line becomes. An open task or a line under "promised" is a promise when it names a day that is still to come, so that it
 * comes back on Today; one from an old file is not, or Today would fill up with what is long over. A line under "Decisions" is a decision.
 */
export function kindOf(item: { text: string; heading: string | null }, now: Date): "note" | "decision" | "commitment" {
  if (/^Done: /.test(item.text)) return "note";
  const heading = item.heading?.split(" › ").at(-1) ?? "";
  if (/^(?:to[ -]?do|promised?|action): /i.test(item.text) || /^(?:to[ -]?do|tasks?|promise[ds]?|actions?|next steps?)\b/i.test(heading)) {
    const due = dueDate(item.text, now);
    return due !== null && due >= dayKey(now) ? "commitment" : "note";
  }
  // A line may say so itself.
  if (/^(?:decision|(?:(?:we|i) )?decided): (?!not\b|none\b|open\b|pending\b|to be\b|tbd\b|still\b)/i.test(item.text)) return "decision";
  // Nothing but the word itself: "Decisions to make" and "Decided against" say the opposite.
  return /^(?:(?:key|our|my|main) )?decisions?(?: (?:made|taken|so far))?(?: ?\(with [^()]*\))? ?:?$|^(?:what (?:we|i) )?decided ?:?$/i.test(heading) ? "decision" : "note";
}

const LABEL_CHARACTERS = 200;

/**
 * A file's name as a label. Only what follows the last slash is kept, and control characters and the
 * marks that turn the direction of text go. It is shown and kept with each note, and never opened.
 */
export function fileLabel(name: string): string {
  const last = name.split(/[\\/]/).pop() ?? "";
  // What another AI wrote was pasted. It was never a file, so its name does not end like one.
  const clean = last.replace(/[\s\p{Cc}\u2028\u2029]+/gu, " ").replace(/[\u202a-\u202e\u2066-\u2069]/g, "").trim().replace(/(, from another AI|^What another AI knows)\.md$/, "$1");
  return Array.from(clean).slice(0, LABEL_CHARACTERS).join("") || "A file with no name";
}

/** Whether a file is named as text or Markdown. */
export function isNotesFile(name: string): boolean {
  return /\.(?:md|markdown|txt)$/i.test(name.trim());
}
