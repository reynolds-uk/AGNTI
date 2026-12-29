// A whole copy of the record, made safely while the server is running.
import {
  chmodSync,
  constants,
  copyFileSync,
  existsSync,
  linkSync,
  lstatSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  statSync,
} from "node:fs";
import { dirname, isAbsolute, join } from "node:path";
import type { DatabaseSync } from "node:sqlite";

type BackupDb = Pick<DatabaseSync, "prepare" | "exec">;

function requireDb(db: unknown): BackupDb {
  if (db === null || typeof db !== "object") {
    throw new Error("The record database is not available.");
  }
  let prepare: unknown;
  let exec: unknown;
  try {
    prepare = (db as { prepare?: unknown }).prepare;
    exec = (db as { exec?: unknown }).exec;
  } catch {
    throw new Error("The record database is not available.");
  }
  if (typeof prepare !== "function" || typeof exec !== "function") {
    throw new Error("The record database is not available.");
  }
  return db as BackupDb;
}

function requirePath(file: unknown): string {
  if (typeof file !== "string") {
    throw new Error("The backup path must be text.");
  }
  if (file.includes("\0")) {
    throw new Error("The backup path is not valid.");
  }
  return file;
}

function looksLikeFile(file: string): boolean {
  try {
    lstatSync(file);
    return true;
  } catch (error) {
    const code = (error as { code?: unknown }).code;
    if (code === "ENOENT") return false;
    if (code === "ENAMETOOLONG") {
      throw new Error("The backup path is too long.");
    }
    throw new Error("The backup path cannot be checked.");
  }
}

function insideGitFolder(folder: string): boolean {
  // T90-04: the folder is judged as written and as it really is, so a link that sits outside
  // every repository and points into one is refused too.
  const starts = [folder];
  try {
    const real = realpathSync(folder);
    if (real !== folder) starts.push(real);
  } catch {
    // A folder that cannot be resolved is judged as written; the caller's own checks say why.
  }
  for (const start of starts) {
    let current = start;
    for (;;) {
      if (existsSync(join(current, ".git"))) return true;
      const parent = dirname(current);
      if (parent === current) break;
      current = parent;
    }
  }
  return false;
}

function copyToFolder(db: BackupDb, folder: string, file: string): void {
  let scratch: string | null = null;
  try {
    try {
      scratch = mkdtempSync(join(folder, ".agnti-backup-"));
    } catch {
      throw new Error("The backup could not be written to the backup folder.");
    }

    const staging = join(scratch, "record.sqlite");
    try {
      db.prepare("VACUUM INTO ?").run(staging);
    } catch {
      const quoted = `'${staging.replaceAll("'", "''")}'`;
      try {
        db.exec(`VACUUM INTO ${quoted}`);
      } catch {
        throw new Error("The backup could not be written to the backup folder.");
      }
    }

    try {
      chmodSync(staging, 0o600);
    } catch {
      throw new Error("The backup file could not be secured.");
    }

    try {
      linkSync(staging, file);
    } catch (error) {
      if ((error as { code?: unknown }).code === "EEXIST") {
        throw new Error("The backup file already exists. A backup is never overwritten.");
      }
      // Some disks and network folders cannot give one file two names. Nothing is overwritten there either.
      try {
        copyFileSync(staging, file, constants.COPYFILE_EXCL);
        chmodSync(file, 0o600);
      } catch {
        throw new Error("The backup could not be written to the backup folder.");
      }
    }
  } finally {
    if (scratch !== null) {
      try {
        rmSync(scratch, { recursive: true, force: true });
      } catch {
        // A scratch folder that cannot be removed stays out of the way of the backup.
      }
    }
  }
}

export function backupTo(db: DatabaseSync, file: string): { bytes: number } {
  const database = requireDb(db);
  const target = requirePath(file);
  if (!isAbsolute(target)) {
    throw new Error("The backup path must be absolute.");
  }
  if (!target.endsWith(".sqlite")) {
    throw new Error("The backup path must end in .sqlite.");
  }

  const folder = dirname(target);
  let isFolder = false;
  try {
    isFolder = statSync(folder).isDirectory();
  } catch {
    isFolder = false;
  }
  if (!isFolder) {
    throw new Error("The backup folder does not exist.");
  }

  if (looksLikeFile(target)) {
    throw new Error("The backup file already exists. A backup is never overwritten.");
  }

  if (insideGitFolder(folder)) {
    throw new Error("The backup folder must not be inside a git repository.");
  }

  copyToFolder(database, folder, target);

  let bytes = 0;
  try {
    bytes = statSync(target).size;
  } catch {
    throw new Error("The backup file could not be read after it was made.");
  }
  return { bytes };
}
