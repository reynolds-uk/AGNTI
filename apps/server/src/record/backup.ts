// A whole copy of the record, made safely while the server is running.
import { chmodSync, existsSync, lstatSync, statSync } from "node:fs";
import { dirname, isAbsolute, join } from "node:path";
import type { DatabaseSync } from "node:sqlite";

function looksLikeFile(file: string): boolean {
  try {
    lstatSync(file);
    return true;
  } catch (err) {
    if ((err as { code?: string }).code === "ENOENT") return false;
    throw err;
  }
}

function insideGitFolder(folder: string): boolean {
  let current = folder;
  for (;;) {
    if (existsSync(join(current, ".git"))) return true;
    const parent = dirname(current);
    if (parent === current) return false;
    current = parent;
  }
}

export function backupTo(db: DatabaseSync, file: string): { bytes: number } {
  if (!isAbsolute(file)) {
    throw new Error("The backup path must be absolute.");
  }
  if (!file.endsWith(".sqlite")) {
    throw new Error("The backup path must end in .sqlite.");
  }

  const folder = dirname(file);
  let isFolder = false;
  try {
    isFolder = statSync(folder).isDirectory();
  } catch {
    isFolder = false;
  }
  if (!isFolder) {
    throw new Error("The backup folder does not exist.");
  }

  if (looksLikeFile(file)) {
    throw new Error("The backup file already exists. A backup is never overwritten.");
  }

  if (insideGitFolder(folder)) {
    throw new Error("The backup folder must not be inside a git repository.");
  }

  try {
    db.prepare("VACUUM INTO ?").run(file);
  } catch {
    const quoted = `'${file.replaceAll("'", "''")}'`;
    db.exec(`VACUUM INTO ${quoted}`);
  }

  chmodSync(file, 0o600);
  return { bytes: statSync(file).size };
}
