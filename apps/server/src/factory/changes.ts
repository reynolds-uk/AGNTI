// T63-04: reads one waiting change for the review screen. Read-only: nothing here writes,
// applies or deletes. The name is checked before any path is built, links are refused,
// and no path or error text ever leaves in an answer.
import { closeSync, constants, fstatSync, lstatSync, openSync, readdirSync, readSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { parseDiff } from "./parse-diff.ts";
import type { ParsedDiff } from "./parse-diff.ts";

/** A task's name as the factory writes it: letters, digits and hyphens only. */
export const CHANGE_NAME = /^[A-Za-z0-9][A-Za-z0-9-]{0,80}$/;
/** At most this much of one change is read; a longer one is shown cut. */
export const MAX_CHANGE_BYTES = 512 * 1024;

export type ChangeRead =
  | { found: false }
  | { found: true; task: string; tooLarge: boolean; diff: ParsedDiff };

/** The folder of waiting changes: the option if given, else AGNTI_FACTORY_CHANGES; null when unset. */
export function changesSetting(opts: { factoryChanges?: string | null }): string | null {
  const raw = opts.factoryChanges !== undefined ? opts.factoryChanges : process.env.AGNTI_FACTORY_CHANGES;
  return typeof raw === "string" && raw.trim() !== "" ? raw.trim() : null;
}

/**
 * True when the folder lists exactly this file name. On a disk that ignores the case of letters
 * (the usual kind on a Mac) a file can be opened under a name that differs only in case; a change
 * is only ever read, or marked, under the name it really has.
 */
function listedExactly(folder: string, name: string): boolean {
  try {
    return readdirSync(folder).includes(name);
  } catch {
    return false;
  }
}

/** Reads `<folder>/<task>.diff` and nothing else. Never throws. */
export function readFactoryChange(folder: string | null, task: unknown): ChangeRead {
  if (typeof folder !== "string" || folder === "" || !isAbsolute(folder)) return { found: false };
  if (typeof task !== "string" || !CHANGE_NAME.test(task)) return { found: false };
  const file = join(folder, `${task}.diff`);

  let fd: number | null = null;
  try {
    const info = lstatSync(file);
    if (info.isSymbolicLink() || !info.isFile()) return { found: false };
    if (!listedExactly(folder, `${task}.diff`)) return { found: false };
    fd = openSync(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    const opened = fstatSync(fd);
    if (!opened.isFile()) return { found: false };
    const tooLarge = opened.size > MAX_CHANGE_BYTES;
    const want = Math.min(opened.size, MAX_CHANGE_BYTES);
    const bytes = Buffer.alloc(want);
    let got = 0;
    while (got < want) {
      const n = readSync(fd, bytes, got, want - got, got);
      if (n <= 0) break;
      got += n;
    }
    const text = new TextDecoder("utf-8").decode(bytes.subarray(0, got));
    const diff = parseDiff(text);
    if (tooLarge) diff.cut = true;
    return { found: true, task, tooLarge, diff };
  } catch {
    return { found: false };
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

/** True when `<folder>/<task>.diff` is there as a plain file (never a link). Never throws. */
export function hasFactoryChange(folder: string | null, task: unknown): boolean {
  if (typeof folder !== "string" || folder === "" || !isAbsolute(folder)) return false;
  if (typeof task !== "string" || !CHANGE_NAME.test(task)) return false;
  try {
    const info = lstatSync(join(folder, `${task}.diff`));
    return info.isFile() && !info.isSymbolicLink() && listedExactly(folder, `${task}.diff`);
  } catch {
    return false;
  }
}
