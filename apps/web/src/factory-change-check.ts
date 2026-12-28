// Checks that a factory change reply and a mark reply from the server have the shape the screen expects.
import { REVIEW_NOTE_LIMIT, normalizeReviewMark } from "./change-review-model.ts";
import type { DiffFile, DiffHunk, DiffLine, ParsedDiff, ReviewMark } from "./change-review-model.ts";
import { MAX_ID, isCount, isRecord, isText } from "./factory-status-check.ts";

const MAX_CHANGE_FILES = 200;
const MAX_CHANGE_LINES = 2000;
const MAX_CHANGE_HUNKS = 2000;
const MAX_CHANGE_PATH = 300;
const MAX_CHANGE_TEXT = 400;
const MAX_CHANGE_HEADER = 1000;
const MAX_MARKED_AT = 40;
const CHANGE_KINDS = new Set(["context", "added", "removed"]);
const CHANGE_TYPES = new Set(["changed", "new", "deleted", "renamed"]);

export function isNullableString(value: unknown, max: number): value is string | null {
  return value === null || (typeof value === "string" && value.length <= max);
}

export function isLineNumber(value: unknown): value is number | null {
  return value === null || (typeof value === "number" && Number.isSafeInteger(value) && value >= 0);
}

export function checkDiffLine(value: unknown): DiffLine | null {
  if (!isRecord(value)) return null;
  if (typeof value.kind !== "string" || !CHANGE_KINDS.has(value.kind)) return null;
  if (typeof value.text !== "string" || value.text.length > MAX_CHANGE_TEXT) return null;
  if (!isLineNumber(value.oldLine) || !isLineNumber(value.newLine)) return null;
  return {
    kind: value.kind as DiffLine["kind"],
    text: value.text,
    oldLine: value.oldLine,
    newLine: value.newLine,
  };
}

export function checkDiffHunk(value: unknown): DiffHunk | null {
  if (!isRecord(value)) return null;
  if (typeof value.header !== "string" || value.header.length > MAX_CHANGE_HEADER) return null;
  if (!Array.isArray(value.lines) || value.lines.length > MAX_CHANGE_LINES) return null;
  const lines: DiffLine[] = [];
  for (const item of value.lines) {
    const line = checkDiffLine(item);
    if (line === null) return null;
    lines.push(line);
  }
  return { header: value.header, lines };
}

export function checkDiffFile(value: unknown): DiffFile | null {
  if (!isRecord(value)) return null;
  if (typeof value.path !== "string" || value.path.length > MAX_CHANGE_PATH) return null;
  if (!isNullableString(value.oldPath, MAX_CHANGE_PATH)) return null;
  if (typeof value.change !== "string" || !CHANGE_TYPES.has(value.change)) return null;
  if (!isCount(value.added) || !isCount(value.removed)) return null;
  if (typeof value.binary !== "boolean" || typeof value.cut !== "boolean") return null;
  if (!Array.isArray(value.hunks) || value.hunks.length > MAX_CHANGE_HUNKS) return null;
  const hunks: DiffHunk[] = [];
  for (const item of value.hunks) {
    const hunk = checkDiffHunk(item);
    if (hunk === null) return null;
    hunks.push(hunk);
  }
  return {
    path: value.path,
    oldPath: value.oldPath,
    change: value.change as DiffFile["change"],
    added: value.added,
    removed: value.removed,
    binary: value.binary,
    hunks,
    cut: value.cut,
  };
}

export function checkDiff(value: unknown): ParsedDiff | null {
  if (!isRecord(value)) return null;
  if (!isCount(value.added) || !isCount(value.removed) || typeof value.cut !== "boolean") return null;
  if (!Array.isArray(value.files) || value.files.length > MAX_CHANGE_FILES) return null;
  const files: DiffFile[] = [];
  for (const item of value.files) {
    const file = checkDiffFile(item);
    if (file === null) return null;
    files.push(file);
  }
  return { files, added: value.added, removed: value.removed, cut: value.cut };
}

export function isMarkedAt(value: unknown): value is string | null {
  return value === null || (
    typeof value === "string"
    && value.length > 0
    && value.length <= MAX_MARKED_AT
    && Number.isFinite(Date.parse(value))
  );
}

export function checkMarkField(value: unknown): { ok: true; value: ReviewMark | null } | { ok: false } {
  if (value === null) return { ok: true, value: null };
  const mark = normalizeReviewMark(value);
  return mark === null ? { ok: false } : { ok: true, value: mark };
}

export type FactoryChangeReply =
  | {
    kind: "ok";
    task: string;
    tooLarge: boolean;
    diff: ParsedDiff;
    mark: ReviewMark | null;
    note: string;
    markedAt: string | null;
  }
  | { kind: "not-set-up" }
  | { kind: "not-found" }
  | { kind: "offline" }
  | { kind: "failed"; reason: string };

export function checkFactoryChange(value: unknown): {
  task: string;
  tooLarge: boolean;
  diff: ParsedDiff;
  mark: ReviewMark | null;
  note: string;
  markedAt: string | null;
} | null {
  if (!isRecord(value)) return null;
  if (!isText(value.task, MAX_ID)) return null;
  if (typeof value.tooLarge !== "boolean") return null;
  const diff = checkDiff(value.diff);
  if (diff === null) return null;
  let mark: ReviewMark | null = null;
  if (value.mark !== undefined) {
    const read = checkMarkField(value.mark);
    if (!read.ok) return null;
    mark = read.value;
  }
  let note = "";
  if (value.note !== undefined) {
    if (typeof value.note !== "string" || value.note.length > REVIEW_NOTE_LIMIT) return null;
    note = value.note;
  }
  let markedAt: string | null = null;
  if (value.markedAt !== undefined) {
    if (!isMarkedAt(value.markedAt)) return null;
    markedAt = value.markedAt;
  }
  return { task: value.task, tooLarge: value.tooLarge, diff, mark, note, markedAt };
}

export type FactoryMarkReply =
  | { kind: "kept"; task: string; mark: ReviewMark | null; note: string; markedAt: string | null }
  | { kind: "not-set-up" }
  | { kind: "not-found" }
  | { kind: "offline" }
  | { kind: "failed"; reason: string };

export function checkKeptMark(value: unknown): {
  task: string;
  mark: ReviewMark | null;
  note: string;
  markedAt: string | null;
} | null {
  if (!isRecord(value)) return null;
  if (!isText(value.task, MAX_ID)) return null;
  if (!("mark" in value) || !("note" in value) || !("markedAt" in value)) return null;
  const read = checkMarkField(value.mark);
  if (!read.ok) return null;
  if (typeof value.note !== "string" || value.note.length > REVIEW_NOTE_LIMIT) return null;
  if (!isMarkedAt(value.markedAt)) return null;
  return { task: value.task, mark: read.value, note: value.note, markedAt: value.markedAt };
}
