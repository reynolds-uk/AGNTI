// T63-08: keeps the marks a person puts on waiting changes ("looks right", "set aside",
// "needs a reader") so the factory side can read them. The only file this writes is
// <inbox>/review-marks.json: whole, through a temporary name, never anywhere else.
// No path and no error text of the machine's ever leaves in an answer.
import {
  closeSync,
  constants,
  fstatSync,
  fsyncSync,
  lstatSync,
  openSync,
  readSync,
  renameSync,
  unlinkSync,
  writeSync,
} from "node:fs";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { CHANGE_NAME } from "./changes.ts";
import { checkInbox } from "./inbox.ts";

/** The one file the marks are kept in, inside the factory inbox. */
export const MARKS_FILE = "review-marks.json";
/** The three marks, as the review screen names them. */
export const MARKS = ["looks-right", "set-aside", "needs-a-reader"] as const;
export type Mark = (typeof MARKS)[number];
export const MAX_MARKS = 1000;
export const MAX_NOTE = 500;
export const MAX_MARKS_BYTES = 512 * 1024;
export const MARKS_UNSET = "Keeping marks is not set up.";
export const MARKS_UNREADABLE = "The marks file cannot be read. Nothing was changed.";
export const MARK_NOT_KEPT = "The mark could not be kept.";
export const MARK_WORDS = "mark must be looks-right, set-aside, needs-a-reader or null";
export const NOTE_WORDS = `note must be text of at most ${MAX_NOTE} characters`;

export interface KeptMark {
  task: string;
  mark: Mark | null;
  note: string;
  markedAt: string;
}

interface Entry {
  mark: Mark | null;
  note: string;
  at: string;
}

type Store =
  | { ok: true; dir: string; marks: Map<string, Entry> }
  | { ok: false; why: "unset" | "unreadable" };

interface Reply {
  status: number;
  body: Record<string, unknown>;
}

const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;
const ISO_AT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

// The largest marks file this code can write: the shape bounds every entry, and
// JSON may escape each note character to at most six bytes.
const MAX_MARKS_FILE_BYTES = MAX_MARKS * (MAX_NOTE * 6 + 512) + 1024;

function isKeptAt(value: unknown): value is string {
  if (typeof value !== "string" || !ISO_AT.test(value)) return false;
  const time = Date.parse(value);
  return !Number.isNaN(time) && new Date(time).toISOString() === value;
}

function isMark(value: unknown): value is Mark {
  return typeof value === "string" && (MARKS as readonly string[]).includes(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A note as it is kept: line ends made plain, trimmed. Null when it cannot be kept. */
export function keptNote(value: unknown): string | null {
  if (value === undefined) return "";
  if (typeof value !== "string") return null;
  const text = value.replace(/\r\n?/g, "\n").trim();
  if (text.length > MAX_NOTE || CONTROL.test(text)) return null;
  return text;
}

function checkEntry(value: unknown): Entry | null {
  if (!isRecord(value)) return null;
  const keys = Object.keys(value);
  if (keys.length !== 3 || !keys.includes("mark") || !keys.includes("note") || !keys.includes("at")) return null;
  if (value.mark !== null && !isMark(value.mark)) return null;
  if (typeof value.note !== "string" || value.note !== keptNote(value.note)) return null;
  if (!isKeptAt(value.at)) return null;
  if (value.mark === null && value.note === "") return null;
  return { mark: value.mark as Mark | null, note: value.note, at: value.at };
}

/** The file's text as marks, or null when it is not exactly what this code writes. */
export function parseMarks(text: string): Map<string, Entry> | null {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(data) || data.version !== 1 || !isRecord(data.marks)) return null;
  if (Object.keys(data).length !== 2) return null;
  const names = Object.keys(data.marks);
  if (names.length > MAX_MARKS) return null;
  const marks = new Map<string, Entry>();
  for (const name of names) {
    if (!CHANGE_NAME.test(name)) return null;
    const entry = checkEntry(data.marks[name]);
    if (entry === null) return null;
    marks.set(name, entry);
  }
  return marks;
}

function readStore(setting: string | null): Store {
  const inbox = checkInbox(setting);
  if (!inbox.ok) return { ok: false, why: "unset" };
  const file = join(inbox.dir, MARKS_FILE);
  let fd: number | null = null;
  try {
    let info;
    try {
      info = lstatSync(file);
    } catch (error) {
      if ((error as { code?: unknown } | null)?.code === "ENOENT") {
        return { ok: true, dir: inbox.dir, marks: new Map() };
      }
      return { ok: false, why: "unreadable" };
    }
    if (info.isSymbolicLink() || !info.isFile()) return { ok: false, why: "unreadable" };
    fd = openSync(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    const opened = fstatSync(fd);
    if (!opened.isFile() || opened.size > MAX_MARKS_FILE_BYTES) return { ok: false, why: "unreadable" };
    const bytes = Buffer.alloc(opened.size);
    let got = 0;
    while (got < opened.size) {
      const n = readSync(fd, bytes, got, opened.size - got, got);
      if (n <= 0) break;
      got += n;
    }
    const marks = parseMarks(new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, got)));
    if (marks === null) return { ok: false, why: "unreadable" };
    return { ok: true, dir: inbox.dir, marks };
  } catch {
    return { ok: false, why: "unreadable" };
  } finally {
    if (fd !== null) {
      try {
        closeSync(fd);
      } catch {
        // Nothing to do: the answer is already decided.
      }
    }
  }
}

/** The text of the marks file: sorted by name, so the same marks always give the same file. */
export function marksText(marks: Map<string, Entry>): string {
  const sorted: Record<string, Entry> = {};
  for (const name of [...marks.keys()].sort()) {
    const entry = marks.get(name);
    if (entry !== undefined) sorted[name] = { mark: entry.mark, note: entry.note, at: entry.at };
  }
  return `${JSON.stringify({ version: 1, marks: sorted }, null, 2)}\n`;
}

function writeStore(dir: string, marks: Map<string, Entry>): boolean {
  const final = join(dir, MARKS_FILE);
  try {
    const info = lstatSync(final);
    if (info.isSymbolicLink() || !info.isFile()) return false;
  } catch (error) {
    if ((error as { code?: unknown } | null)?.code !== "ENOENT") return false;
  }
  const temporary = join(dir, `.review-marks-${process.pid}-${randomBytes(6).toString("hex")}.tmp`);
  const bytes = Buffer.from(marksText(marks), "utf8");
  if (bytes.length > MAX_MARKS_FILE_BYTES) return false;
  let fd: number | null = null;
  let made = false;
  try {
    fd = openSync(
      temporary,
      constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | (constants.O_NOFOLLOW ?? 0),
      0o644,
    );
    made = true;
    let sent = 0;
    while (sent < bytes.length) sent += writeSync(fd, bytes, sent, bytes.length - sent);
    fsyncSync(fd);
    closeSync(fd);
    fd = null;
    renameSync(temporary, final);
    return true;
  } catch {
    if (fd !== null) {
      try {
        closeSync(fd);
      } catch {
        // The write has already failed.
      }
    }
    if (made) {
      try {
        unlinkSync(temporary); // Only the temporary file this call made.
      } catch {
        // It is left for a person to see.
      }
    }
    return false;
  }
}

function kept(task: string, entry: Entry): KeptMark {
  return { task, mark: entry.mark, note: entry.note, markedAt: entry.at };
}

/** Every mark kept, by task name. `kept` is false when marks cannot be kept or read here. */
export function listMarks(setting: string | null): { kept: boolean; marks: KeptMark[] } {
  const store = readStore(setting);
  if (!store.ok) return { kept: false, marks: [] };
  return { kept: true, marks: [...store.marks.keys()].sort().map((task) => kept(task, store.marks.get(task) as Entry)) };
}

/** The mark kept for one task, or null. Never throws. */
export function markFor(setting: string | null, task: unknown): KeptMark | null {
  if (typeof task !== "string" || !CHANGE_NAME.test(task)) return null;
  const store = readStore(setting);
  if (!store.ok) return null;
  const entry = store.marks.get(task);
  return entry === undefined ? null : kept(task, entry);
}

/**
 * Keeps, changes or clears the mark for one task. The caller has already checked that the
 * task names a waiting change. `now` is the server's own clock, as an ISO time.
 */
export function setMark(setting: string | null, task: unknown, body: unknown, now: string): Reply {
  if (typeof task !== "string" || !CHANGE_NAME.test(task)) return { status: 404, body: { error: "no such change" } };
  if (!isRecord(body) || !("mark" in body) || (body.mark !== null && !isMark(body.mark))) {
    return { status: 400, body: { error: MARK_WORDS } };
  }
  const note = keptNote(body.note);
  if (note === null) return { status: 400, body: { error: NOTE_WORDS } };
  const mark: Mark | null = body.mark === null ? null : (body.mark as Mark);

  const store = readStore(setting);
  if (!store.ok) {
    return { status: 409, body: { error: store.why === "unset" ? MARKS_UNSET : MARKS_UNREADABLE } };
  }
  const marks = store.marks;
  if (mark === null && note === "") {
    if (!marks.has(task)) return { status: 200, body: { task, mark: null, note: "", markedAt: null } };
    marks.delete(task);
    if (!writeStore(store.dir, marks)) return { status: 500, body: { error: MARK_NOT_KEPT } };
    return { status: 200, body: { task, mark: null, note: "", markedAt: null } };
  }
  if (!marks.has(task) && marks.size >= MAX_MARKS) {
    // Room is made by letting go of the oldest mark; changes that old have long been dealt with.
    let oldest: string | null = null;
    for (const [name, entry] of marks) {
      const current = oldest === null ? null : (marks.get(oldest) as Entry);
      if (current === null || entry.at < current.at || (entry.at === current.at && name < (oldest as string))) {
        oldest = name;
      }
    }
    if (oldest !== null) marks.delete(oldest);
  }
  marks.set(task, { mark, note, at: now });
  if (!writeStore(store.dir, marks)) return { status: 500, body: { error: MARK_NOT_KEPT } };
  return { status: 200, body: { task, mark, note, markedAt: now } };
}
