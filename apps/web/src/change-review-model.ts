// Turns a change, already read into files and lines, into the words the review screen shows.

export interface DiffLine {
  kind: "context" | "added" | "removed";
  text: string;
  oldLine: number | null;
  newLine: number | null;
}

export interface DiffHunk {
  header: string;
  lines: DiffLine[];
}

export interface DiffFile {
  path: string;
  oldPath: string | null;
  change: "changed" | "new" | "deleted" | "renamed";
  added: number;
  removed: number;
  binary: boolean;
  hunks: DiffHunk[];
  cut: boolean;
}

export interface ParsedDiff {
  files: DiffFile[];
  added: number;
  removed: number;
  cut: boolean;
}

export interface ReviewLine {
  sign: string;
  spoken: string | null;
  number: number | null;
  text: string;
}

export interface ReviewHunk {
  where: string;
  inside: string;
  lines: ReviewLine[];
}

export interface ReviewFile {
  name: string;
  folder: string;
  label: string | null;
  counts: string;
  countsSpoken: string;
  note: string | null;
  open: boolean;
  hunks: ReviewHunk[];
}

const REMOVED = "removed";
const OPEN_FILE_LIMIT = 3;
const OPEN_LINE_LIMIT = 80;
/** Lists that a package program writes. Nobody reads them, and on a phone they push the rest away. */
const WRITTEN_LISTS = new Set(["package-lock.json", "npm-shrinkwrap.json", "pnpm-lock.yaml", "yarn.lock", "bun.lock"]);

function count(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** One sentence of totals for the whole change. */
export function changeSummary(diff: ParsedDiff): string {
  if (diff.files.length === 0) return "Nothing to show.";
  const added = diff.added === 0 ? "none" : count(diff.added, "line", "lines");
  const removed = diff.removed === 0 ? "none" : String(diff.removed);
  return `${count(diff.files.length, "file", "files")} changed: ${added} added, ${removed} ${REMOVED}.`;
}

function splitPath(path: string): { name: string; folder: string } {
  const at = path.lastIndexOf("/");
  if (at === -1) return { name: path, folder: "" };
  return { name: path.slice(at + 1), folder: path.slice(0, at) };
}

/** Cuts a folder after each slash so a long path can wrap between its parts. */
export function pathParts(folder: string): string[] {
  if (folder === "") return [];
  const parts: string[] = [];
  let start = 0;
  for (let i = 0; i < folder.length; i++) {
    if (folder[i] === "/") {
      parts.push(folder.slice(start, i + 1));
      start = i + 1;
    }
  }
  if (start < folder.length) parts.push(folder.slice(start));
  return parts;
}

function fileLabel(file: DiffFile): string | null {
  switch (file.change) {
    case "new":
      return "New file";
    case "deleted":
      return "Deleted";
    case "renamed":
      return file.oldPath ? `Renamed from ${file.oldPath}` : "Renamed";
    case "changed":
      return null;
  }
}

function countsSpoken(file: DiffFile): string {
  const added = file.added === 0 ? "none" : count(file.added, "line", "lines");
  const removed = file.removed === 0 ? "none" : String(file.removed);
  return `${added} added, ${removed} ${REMOVED}`;
}

function fileNote(file: DiffFile): string | null {
  if (file.binary) return "Binary file, not shown.";
  if (WRITTEN_LISTS.has(splitPath(file.path).name)) return `The exact versions of the packages. A program wrote this list.${file.cut ? " Too long to show whole. This is the first part." : ""}`;
  if (file.cut) return "Too long to show whole. This is the first part.";
  return null;
}

function reviewLine(line: DiffLine): ReviewLine {
  const sign = line.kind === "added" ? "+" : line.kind === "removed" ? "-" : "";
  const spoken = line.kind === "added" ? "added" : line.kind === "removed" ? REMOVED : null;
  const number = line.kind === "removed" ? line.oldLine : line.newLine;
  return { sign, spoken, number, text: line.text };
}

export interface HunkHeading {
  where: string;
  inside: string;
}

/** The plain-words line range and the text after the marks for one part. */
export function hunkHeading(header: string, change: DiffFile["change"], part: number): HunkHeading {
  const match = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(.*)$/.exec(header);
  if (!match) return { where: `Part ${part}`, inside: "" };
  const oldStart = Number(match[1]);
  const oldCount = match[2] === undefined ? 1 : Number(match[2]);
  const newStart = Number(match[3]);
  const newCount = match[4] === undefined ? 1 : Number(match[4]);
  const start = change === "deleted" ? oldStart : newStart;
  const count = change === "deleted" ? oldCount : newCount;
  const where = count <= 1 ? `Line ${start}` : `Lines ${start} to ${start + count - 1}`;
  return { where, inside: match[5].trim() };
}

function reviewHunk(hunk: DiffHunk, change: DiffFile["change"], part: number): ReviewHunk {
  const { where, inside } = hunkHeading(hunk.header, change, part);
  return { where, inside, lines: hunk.lines.map(reviewLine) };
}

function lineCount(file: DiffFile): number {
  return file.hunks.reduce((total, hunk) => total + hunk.lines.length, 0);
}

/** One entry per file, in the order given. */
export function changeFiles(diff: ParsedDiff): ReviewFile[] {
  return diff.files.map((file) => {
    const { name, folder } = splitPath(file.path);
    return {
      name,
      folder,
      label: fileLabel(file),
      counts: `+${file.added} -${file.removed}`,
      countsSpoken: countsSpoken(file),
      note: fileNote(file),
      open: !WRITTEN_LISTS.has(name) && diff.files.length <= OPEN_FILE_LIMIT && lineCount(file) <= OPEN_LINE_LIMIT,
      hunks: file.hunks.map((hunk, index) => reviewHunk(hunk, file.change, index + 1)),
    };
  });
}

/** The note shown when only the first part of the change is here. */
export function changeNote(diff: ParsedDiff): string | null {
  if (!diff.cut) return null;
  return "This change is too large to show whole. What follows is the first part.";
}

// ---------------------------------------------------------------- marks and note
// What the owner can say about a waiting change, and what gets sent.

export type ReviewMark = "looks-right" | "set-aside" | "needs-a-reader";

export interface ReviewMarkOption {
  id: ReviewMark;
  label: string;
  line: string;
}

export const REVIEW_MARKS: readonly ReviewMarkOption[] = [
  { id: "looks-right", label: "Looks right", line: "Ready to be applied when you say so." },
  { id: "set-aside", label: "Set aside", line: "Not to be applied. It stays where it is." },
  { id: "needs-a-reader", label: "Needs a reader", line: "Someone should read the code before this is applied." },
];

export const REVIEW_NOTE_LIMIT = 500;
export const REVIEW_NOTE_COUNT_FROM = 400;
export const REVIEW_NOTE_MAX_ROWS = 3;

/** The one line under the marks that says what the chosen mark means. */
export function markLine(mark: ReviewMark | null): string | null {
  if (mark === null) return null;
  return REVIEW_MARKS.find((option) => option.id === mark)?.line ?? null;
}

/** A mark id if it is one of the three, otherwise null. */
export function normalizeReviewMark(value: unknown): ReviewMark | null {
  return REVIEW_MARKS.some((option) => option.id === value) ? value as ReviewMark : null;
}

/** Choosing the mark that is already chosen clears it. */
export function toggleReviewMark(current: ReviewMark | null, chosen: ReviewMark): ReviewMark | null {
  return normalizeReviewMark(current) === chosen ? null : chosen;
}

/** The note as it is sent: trimmed, and cut at 500 characters. */
export function reviewNote(value: unknown): string {
  const text = typeof value === "string" ? value : "";
  return text.trim().slice(0, REVIEW_NOTE_LIMIT);
}

export interface ReviewMarkSend {
  mark: ReviewMark | null;
  note: string;
}

/** What the screen sends when a mark is chosen or the note is left. */
export function reviewMarkSend(mark: ReviewMark | null, note: unknown): ReviewMarkSend {
  return { mark: normalizeReviewMark(mark), note: reviewNote(note) };
}

/** The note field starts at one line and grows to three. */
export function reviewNoteRows(value: unknown): number {
  const text = typeof value === "string" ? value : "";
  if (text === "") return 1;
  const lines = text.split("\n").length;
  const wrapped = Math.max(1, Math.ceil(text.length / 44));
  return Math.max(1, Math.min(REVIEW_NOTE_MAX_ROWS, lines + wrapped - 1));
}

/** The quiet character count shown once a note reaches 400 characters. */
export function reviewNoteCount(value: unknown): string {
  const text = typeof value === "string" ? value : "";
  return `${text.length} of ${REVIEW_NOTE_LIMIT} characters`;
}
