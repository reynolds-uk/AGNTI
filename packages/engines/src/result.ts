import { closeSync, constants, fstatSync, lstatSync, openSync, readSync } from "node:fs";
import { join } from "node:path";

export interface JobOutput { text: string; truncated: boolean; bytes: number }

const DEFAULT_MAX_BYTES = 200000;

export const RESULT_INSTRUCTION =
  "When you have finished, write your final answer to the file work/RESULT.md in Markdown. Put each source you used as a numbered link at the end.";

/**
 * Reads <workDir>/RESULT.md. Missing file: null. Refuses (throws) a symlink or anything that is not a regular file.
 * Reads at most maxBytes (default 200000); truncated = true when there was more.
 * Invalid UTF-8 is replaced, never thrown.
 */
export function readResult(workDir: string, maxBytes: number = DEFAULT_MAX_BYTES): JobOutput | null {
  if (!Number.isInteger(maxBytes) || maxBytes < 0) {
    throw new RangeError("maxBytes must be a whole number, zero or more");
  }

  const file = join(workDir, "RESULT.md");

  let info;
  try {
    info = lstatSync(file);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw err;
  }
  if (info.isSymbolicLink()) throw new Error("RESULT.md must not be a symlink");
  if (!info.isFile()) throw new Error("RESULT.md must be a regular file");

  const noFollow = constants.O_NOFOLLOW ?? 0;
  const fd = openSync(file, constants.O_RDONLY | noFollow);
  try {
    const opened = fstatSync(fd);
    if (!opened.isFile()) throw new Error("RESULT.md must be a regular file");

    const chunk = Buffer.alloc(maxBytes);
    let filled = 0;
    while (filled < maxBytes) {
      const n = readSync(fd, chunk, filled, maxBytes - filled, null);
      if (n === 0) break;
      filled += n;
    }

    const extra = Buffer.alloc(1);
    const more = readSync(fd, extra, 0, 1, null) > 0;

    const bytes = chunk.subarray(0, filled);
    return { text: bytes.toString("utf8"), truncated: more, bytes: filled };
  } finally {
    closeSync(fd);
  }
}
