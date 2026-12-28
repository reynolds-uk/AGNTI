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
  header: string;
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

function pathParts(path: string): { name: string; folder: string } {
  const at = path.lastIndexOf("/");
  if (at === -1) return { name: path, folder: "" };
  return { name: path.slice(at + 1), folder: path.slice(0, at) };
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
  if (file.cut) return "Too long to show whole.";
  return null;
}

function reviewLine(line: DiffLine): ReviewLine {
  const sign = line.kind === "added" ? "+" : line.kind === "removed" ? "-" : "";
  const spoken = line.kind === "added" ? "added" : line.kind === "removed" ? REMOVED : null;
  const number = line.kind === "removed" ? line.oldLine : line.newLine;
  return { sign, spoken, number, text: line.text };
}

function reviewHunk(hunk: DiffHunk): ReviewHunk {
  return { header: hunk.header, lines: hunk.lines.map(reviewLine) };
}

function lineCount(file: DiffFile): number {
  return file.hunks.reduce((total, hunk) => total + hunk.lines.length, 0);
}

/** One entry per file, in the order given. */
export function changeFiles(diff: ParsedDiff): ReviewFile[] {
  return diff.files.map((file) => {
    const { name, folder } = pathParts(file.path);
    return {
      name,
      folder,
      label: fileLabel(file),
      counts: `+${file.added} -${file.removed}`,
      countsSpoken: countsSpoken(file),
      note: fileNote(file),
      open: diff.files.length <= OPEN_FILE_LIMIT && lineCount(file) <= OPEN_LINE_LIMIT,
      hunks: file.hunks.map(reviewHunk),
    };
  });
}

/** The note shown when only the first part of the change is here. */
export function changeNote(diff: ParsedDiff): string | null {
  if (!diff.cut) return null;
  return "This change is too large to show whole. What follows is the first part.";
}
