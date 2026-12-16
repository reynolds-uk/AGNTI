import { createHash } from "node:crypto";
import { lstatSync, readFileSync, readdirSync } from "node:fs";
import { join, relative, sep } from "node:path";

export interface TreeProblem { path: string; why: "not-root-owned" | "group-or-other-writable" | "symlink" | "not-file-or-folder" }

/** sha256 over the sorted list of relative paths, each followed by a NUL and the file's sha256 hex and a newline. Folders are walked; symlinks are not followed. */
export function treeHash(root: string): string {
  const files: { path: string; hash: string }[] = [];

  const walk = (full: string): void => {
    const stat = lstatSync(full);
    if (stat.isSymbolicLink()) return;
    if (stat.isDirectory()) {
      for (const name of readdirSync(full)) walk(join(full, name));
      return;
    }
    if (!stat.isFile()) return;
    const path = relative(root, full).split(sep).join("/");
    const hash = createHash("sha256").update(readFileSync(full)).digest("hex");
    files.push({ path, hash });
  };

  walk(root);
  files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const listing = files.map((f) => `${f.path}\0${f.hash}\n`).join("");
  return createHash("sha256").update(listing).digest("hex");
}

/** Every file and folder under root (root included): owned by uid `ownerUid`, and no group or other write bit. Symlinks are problems. */
export function treeProblems(root: string, ownerUid: number): TreeProblem[] {
  const problems: TreeProblem[] = [];

  const walk = (full: string): void => {
    const stat = lstatSync(full);
    if (stat.isSymbolicLink()) {
      problems.push({ path: full, why: "symlink" });
      return;
    }
    if (!stat.isFile() && !stat.isDirectory()) {
      problems.push({ path: full, why: "not-file-or-folder" });
    }
    if (stat.uid !== ownerUid) {
      problems.push({ path: full, why: "not-root-owned" });
    }
    if ((stat.mode & 0o022) !== 0) {
      problems.push({ path: full, why: "group-or-other-writable" });
    }
    if (stat.isDirectory()) {
      for (const name of readdirSync(full)) walk(join(full, name));
    }
  };

  walk(root);
  return problems;
}
