// The rules for a change that an AI made to somebody's code. Both sides use them: the part that ran the AI, so that it can
// be told what will not do, and AGNTI's own server, which takes nobody's word for it. A change is only text files, new,
// changed or taken out; none of git's own, none that a build service runs, and none that steers an AI tool.

import { NEVER_NAMES, NEVER_PARTS, TOOL_PARTS } from "./adapters/never-changed.ts";

export interface ChangedFile { path: string; change: "added" | "changed" | "deleted"; /** The whole file as it is now. Null when it was taken out. */ text: string | null }

export const MAX_CHANGED_FILES = 100;
export const MAX_FILE_CHARS = 1_000_000;
export const MAX_CHANGE_CHARS = 3_000_000;
/** The most room a project's code may take when it is unpacked, on either side. */
export const MAX_OPEN = 400 * 1024 * 1024;

export const steersATool = (name: string): boolean => TOOL_PARTS.has(sameName(name));

/** A name as a Mac tells two files apart: not by large and small letters, some of which have a second small form, and not by how a letter with a mark is written. */
export const sameName = (path: string): string => path.normalize("NFC").toUpperCase().toLowerCase();

/** Why a file may not be in a change, or null. */
export function pathProblem(path: string): string | null {
  if (path.length > 300 || /[\u0000-\u001f\u007f-\u009f\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180b-\u180f\u200b-\u200f\u2028-\u202e\u2060-\u206f\u3164\ufe00-\ufe0f\ufeff\uffa0\ufff0-\ufffb\u{e0000}-\u{e0fff}\\]/u.test(path) || path === "") return "its name cannot be used";
  const parts = sameName(path).split("/");
  if (parts.some((p) => p === "" || p === "." || p === ".." || p !== p.trim())) return "its name leads out of the project";
  if (parts.some((p) => NEVER_PARTS.has(p)) || NEVER_NAMES.has(parts.at(-1)!)) return "git, a build service or a package program takes its orders from it, so it may not be changed from here";
  if (parts.some(steersATool)) return "it steers an AI tool, so it may not be changed from here";
  return null;
}

/** Why a file's words may not be in a change, or null. Characters that hide or reorder words would let it read as one thing and be another. */
export function textProblem(text: string, before: string | null): string | null {
  if (text.length > MAX_FILE_CHARS) return "it is too large";
  if (text.includes("\u0000")) return "it is not a text file";
  // Beside what is never drawn: a return with no new line after it, which ends a line for a program and not for the eye; letters
  // that are blank; and marks that change the look of the letter before them, but for the one that follows a sign or an emoji.
  const hidden = /[\u0001-\u0008\u000b\u000e-\u001f\u007f-\u009f\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180b-\u180f\u200b\u200e\u200f\u2028-\u202e\u2060-\u206f\u3164\ufe00-\ufe0e\uffa0\ufff0-\ufffb\u{e0000}-\u{e0fff}]|\r(?!\n)|(?<!^)\ufeff|(?<![\p{So}\p{Sm}\p{Po}\p{Nd}\u20e3])\ufe0f/gu;
  const count = (s: string): number => s.match(hidden)?.length ?? 0;
  // One that was there already is the owner's own.
  if (count(text) > (before === null ? 0 : count(before))) return "it holds characters that do not show";
  return null;
}

/** What is wrong with a change as a whole, in words for the owner and for the AI that made it. `before` gives a file as it was, and `there` names every file that was there. */
export function changeProblems(files: readonly ChangedFile[], before: (path: string) => string | null, there: Iterable<string> = []): string[] {
  const out: string[] = [];
  if (files.length > MAX_CHANGED_FILES) out.push(`It changes ${files.length} files, and ${MAX_CHANGED_FILES} is the most.`);
  if (files.reduce((n, f) => n + (f.text?.length ?? 0), 0) > MAX_CHANGE_CHARS) out.push("It is too large.");
  if (new Set(files.map((f) => sameName(f.path))).size !== files.length) out.push("It names a file twice.");
  const taken = new Map([...there].map((p) => [sameName(p), p]));
  for (const f of files) {
    const other = f.change === "added" ? taken.get(sameName(f.path)) : undefined;
    if (other !== undefined && other !== f.path) out.push(`${f.path}: on a Mac it would take the place of ${other}, which is written another way.`);
  }
  const folders = new Set(files.flatMap((f) => f.path.split("/").slice(0, -1).map((_, i, all) => all.slice(0, i + 1).join("/"))));
  for (const f of files) if (folders.has(f.path)) out.push(`${f.path}: a file and a folder change places, which may not be done from here.`);
  for (const f of files.slice(0, MAX_CHANGED_FILES)) {
    const why = pathProblem(f.path) ?? (f.text === null ? null : textProblem(f.text, before(f.path)));
    if (why !== null) out.push(`${f.path.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f]/gu, "").slice(0, 200)}: ${why}.`);
  }
  return out;
}

export interface CheckResult { name: string; passed: boolean; /** The same check on the code as it was. Null when it could not be tried. */ before: boolean | null; timedOut: boolean; output: string }

/** A check that the change broke, or that it was not known to fail before. */
export const brokenBy = (c: CheckResult): boolean => !c.passed && c.before !== false;
export const MAX_CHECKS = 8;
export const MAX_CHECK_CHARS = 200;
export const MAX_OUTPUT_CHARS = 6_000;

/** The owner's own list of checks, one on a line. A sentence says what is wrong with it. */
export function readChecks(value: unknown): string[] | string {
  if (!Array.isArray(value)) return "The checks must be a list.";
  const list = value.map((v) => (typeof v === "string" ? v.trim() : "")).filter((v) => v !== "");
  if (list.length > MAX_CHECKS) return `There can be ${MAX_CHECKS} checks.`;
  if (list.some((c) => c.length > MAX_CHECK_CHARS || /[\u0000-\u001f\u007f]/.test(c))) return `A check is one line of at most ${MAX_CHECK_CHARS} characters.`;
  return [...new Set(list)];
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Reads the files of a change that came from the part that ran the AI. Null when it is not one. */
export function readFiles(value: unknown): ChangedFile[] | null {
  if (!Array.isArray(value) || value.length > MAX_CHANGED_FILES + 1) return null;
  const out: ChangedFile[] = [];
  for (const f of value) {
    if (!isObj(f) || typeof f.path !== "string" || f.path === "") return null;
    if (f.change === "deleted" ? f.text !== null : (f.change !== "added" && f.change !== "changed") || typeof f.text !== "string") return null;
    out.push({ path: f.path, change: f.change as ChangedFile["change"], text: f.text as string | null });
  }
  return out;
}

const plainOutput = (v: string): string => v.replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, "").replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, "");
export const tail = (v: string): string => plainOutput(v).trim().slice(-MAX_OUTPUT_CHARS);

export function readResults(value: unknown): CheckResult[] | null {
  if (!Array.isArray(value) || value.length > MAX_CHECKS) return null;
  const out: CheckResult[] = [];
  for (const c of value) {
    if (!isObj(c) || typeof c.name !== "string" || c.name.length > MAX_CHECK_CHARS || typeof c.passed !== "boolean" || typeof c.timedOut !== "boolean" || typeof c.output !== "string") return null;
    if (c.before !== null && typeof c.before !== "boolean") return null;
    out.push({ name: plainOutput(c.name), passed: c.passed && !c.timedOut, before: c.before, timedOut: c.timedOut, output: tail(c.output) });
  }
  return out;
}
