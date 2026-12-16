import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";

export type Fingerprints = Record<string, string | null>;

export interface FrozenChange {
  path: string;
  change: "changed" | "removed" | "added";
}

function checkPath(root: string, path: string): void {
  if (isAbsolute(path)) throw new Error(`path must be relative: ${path}`);

  const parts = path.split(/[\\/]/);
  if (parts.includes("..")) throw new Error(`path must not contain "..": ${path}`);

  const base = resolve(root);
  const full = resolve(base, path);
  const rel = relative(base, full);
  if (rel === ".." || rel.startsWith(`..${process.platform === "win32" ? "\\" : "/"}`) || isAbsolute(rel)) {
    throw new Error(`path resolves outside root: ${path}`);
  }
}

export function fingerprint(root: string, paths: string[]): Fingerprints {
  const out: Fingerprints = {};
  for (const path of paths) {
    checkPath(root, path);
    const file = join(root, path);
    try {
      const bytes = readFileSync(file);
      out[path] = createHash("sha256").update(bytes).digest("hex");
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") {
        out[path] = null;
      } else {
        throw err;
      }
    }
  }
  return out;
}

export function frozenChanges(before: Fingerprints, after: Fingerprints): FrozenChange[] {
  const paths = new Set([...Object.keys(before), ...Object.keys(after)]);
  const changes: FrozenChange[] = [];
  for (const path of paths) {
    const oldHash = before[path] ?? null;
    const newHash = after[path] ?? null;
    if (oldHash === null && newHash !== null) {
      changes.push({ path, change: "added" });
    } else if (oldHash !== null && newHash === null) {
      changes.push({ path, change: "removed" });
    } else if (oldHash !== null && newHash !== null && oldHash !== newHash) {
      changes.push({ path, change: "changed" });
    }
  }
  return changes.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}
