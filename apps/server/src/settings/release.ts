// T66-63: the name of the release this install runs, or null when nothing says.
import { lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";

const RELEASE_NAME = /^[A-Za-z0-9._-]{1,40}$/;
const MAX_FILE_BYTES = 64;

function wellFormed(value: unknown): string | null {
  return typeof value === "string" && RELEASE_NAME.test(value) ? value : null;
}

/** The first line of the small VERSION file a release puts beside the code. Anything else is not there. */
function fromFile(folder: string): string | null {
  const file = join(folder, "VERSION");
  const info = lstatSync(file);
  if (!info.isFile() || info.size > MAX_FILE_BYTES) return null;
  return wellFormed(readFileSync(file, "utf8").split(/\r?\n/, 1)[0]);
}

/** AGNTI_RELEASE when it is well formed, else the VERSION file in the folder, else null. Never throws or writes. */
export function releaseName(env: Record<string, string | undefined>, folder: string): string | null {
  try {
    return wellFormed(env.AGNTI_RELEASE) ?? fromFile(folder);
  } catch {
    return null;
  }
}
