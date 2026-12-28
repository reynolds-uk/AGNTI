// Bringing notes in from the screen: the limits and the file names, read by the screen and by the server alike.

export const BRING_IN_LIMITS = {
  files: 200,
  fileBytes: 1024 * 1024,
  bytes: 5 * 1024 * 1024,
  notes: 5000,
  noteCharacters: 20_000,
} as const;

/** Why a whole file stays out: not text or Markdown, too big, unreadable, lines too long to read, or here already. */
export type BringInWhy = "kind" | "big" | "unreadable" | "tangled" | "same";

/** What comes in from one file, in counts and never in the file's words. */
export interface BringInFile {
  name: string;
  notes: number;
  /** Lines with words in them that do not become notes: headings, tables, code and pictures on their own. */
  leftOut: number;
  /** Notes over the longest an item may be. */
  tooLong: number;
  /** Notes the record already has from this file. */
  already: number;
  why: BringInWhy | null;
}

const LABEL_CHARACTERS = 200;

/**
 * A file's name as a label. Only what follows the last slash is kept, and control characters and the
 * marks that turn the direction of text go. It is shown and kept with each note, and never opened.
 */
export function fileLabel(name: string): string {
  const last = name.split(/[\\/]/).pop() ?? "";
  const clean = last.replace(/[\s\p{Cc}\u2028\u2029]+/gu, " ").replace(/[\u202a-\u202e\u2066-\u2069]/g, "").trim();
  return Array.from(clean).slice(0, LABEL_CHARACTERS).join("") || "A file with no name";
}

/** Whether a file is named as text or Markdown. */
export function isNotesFile(name: string): boolean {
  return /\.(?:md|markdown|txt)$/i.test(name.trim());
}
