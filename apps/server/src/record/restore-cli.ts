// A command that puts a backup back in place after checking it.
// Reads and writes local files only. Opens no network connection.
import { quietNode } from "../quiet-node.ts";
import {
  chmodSync,
  constants,
  copyFileSync,
  existsSync,
  linkSync,
  mkdtempSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { stampHere } from "../../../../packages/shared/src/day.ts";

quietNode();

const { DatabaseSync } = await import("node:sqlite");
const { checkRecord } = await import("./integrity.ts");
const { storedAs } = await import("./keep-before-change.ts");
const { RecordStore } = await import("./record.ts");
const { MIGRATIONS } = await import("./schema.ts");
const { backupMarkerPath } = await import("./backup-marker.ts");

type Db = InstanceType<typeof DatabaseSync>;

const USAGE =
  "usage: node apps/server/src/record/restore-cli.ts <backup file> <data folder>";

export const HELP = [
  USAGE,
  "",
  "Checks a backup and puts it back in place as record.sqlite in the data folder.",
  "",
  "  <backup file>  a .sqlite backup made by the backup command",
  "  <data folder>  an existing folder outside every repository, with the server stopped",
  "  --help         print this help",
  "",
  "An existing record is renamed, never deleted. A backup that fails its check changes nothing.",
  "A backup from an earlier version is brought up to date when AGNTI starts.",
  "Every device signs in with the code again, and Face ID or Touch ID is set up again on each.",
].join("\n");

function keptName(now: Date): string {
  return `record-before-restore-${stampHere(now)}.sqlite`;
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

function checkFile(file: string): { ok: boolean; problems: string[] } {
  let db: Db | null = null;
  try {
    db = new DatabaseSync(file, { readOnly: true });
    return checkRecord(db);
  } catch (error) {
    const raw = error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : "";
    const line = (raw.split(/\r?\n/)[0] ?? "").trim();
    const message = line.length > 0 ? line : "cannot read the database";
    return { ok: false, problems: [message.replaceAll(resolve(file), "<backup>")] };
  } finally {
    if (db) {
      try {
        db.close();
      } catch {
        /* the check result is what matters */
      }
    }
  }
}

/**
 * A backup from an earlier version is as good as a new one, because AGNTI brings it up to date when it starts. Whether that
 * can be done is tried on a copy, so the backup itself stays as it is.
 */
function checkAnyVersion(file: string, folder: string): { ok: boolean; problems: string[] } {
  const now = checkFile(file);
  if (now.ok) return now;
  let dir: string | null = null;
  try {
    const db = new DatabaseSync(file, { readOnly: true });
    let version = 0;
    try { version = storedAs(db); } finally { db.close(); }
    if (version < 1 || version >= MIGRATIONS.length) return now;
    dir = mkdtempSync(join(folder, ".restore-"));
    const copy = join(dir, "record.sqlite");
    copyFileSync(file, copy);
    chmodSync(copy, 0o600);
    new RecordStore({ path: copy }).close();
    return checkFile(copy);
  } catch {
    return now;
  } finally {
    if (dir !== null) rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Whether a program has the record open. A program that has it open keeps a lock on it, and one that was stopped hard leaves
 * its files behind and no lock. Another name for the same file is tried, with a log of its own beside it that says nothing,
 * so that not a byte of the record or of its log is touched, and a damaged record is answered for as well.
 */
function inUse(record: string): boolean {
  if (!existsSync(record)) return false;
  let dir: string | null = null;
  try {
    dir = mkdtempSync(join(dirname(record), ".restore-"));
    const same = join(dir, "record.sqlite");
    linkSync(record, same);
    writeFileSync(`${same}-wal`, "-");
    const db = new DatabaseSync(same);
    try {
      db.exec("PRAGMA locking_mode = EXCLUSIVE");
      db.prepare("SELECT 1 FROM sqlite_master").get();
    } finally {
      db.close();
    }
    return false;
  } catch (error) {
    const { code, errcode } = error as { code?: unknown; errcode?: unknown };
    if (code === "ERR_SQLITE_ERROR") return (Number(errcode) & 0xff) === 5;
    // A disk that has no second names cannot be asked, and there the files beside the record have to tell.
    return existsSync(`${record}-wal`);
  } finally {
    if (dir !== null) rmSync(dir, { recursive: true, force: true });
  }
}

function requireText(value: unknown, what: string): string {
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error(`${what} must be text.`);
  }
  return value;
}

function requireDate(value: unknown): Date {
  if (!(value instanceof Date) || Number.isNaN(value.getTime())) {
    throw new Error("The time must be a valid date.");
  }
  return value;
}

export function restoreRecord(
  backupFile: string,
  dataDir: string,
  now: Date,
  copy: (from: string, to: string, mode: number) => void = copyFileSync,
): { ok: boolean; kept: string | null; problems: string[] } {
  const backup = resolve(requireText(backupFile, "The backup file"));
  const folder = resolve(requireText(dataDir, "The data folder"));
  const when = requireDate(now);

  if (!backup.endsWith(".sqlite")) {
    throw new Error("The backup file must end in .sqlite.");
  }
  let backupStat;
  try {
    backupStat = statSync(backup);
  } catch {
    backupStat = null;
  }
  if (!backupStat || !backupStat.isFile()) {
    throw new Error("The backup file does not exist.");
  }
  let folderStat;
  try {
    folderStat = statSync(folder);
  } catch {
    folderStat = null;
  }
  if (!folderStat || !folderStat.isDirectory()) {
    throw new Error("The data folder does not exist.");
  }

  if (insideGitFolder(folder)) {
    throw new Error("The data folder must be outside every repository.");
  }

  const dataFile = join(folder, "record.sqlite");
  if (inUse(dataFile)) throw new Error("Stop the server first.");

  const firstCheck = checkAnyVersion(backup, folder);
  if (!firstCheck.ok) {
    return { ok: false, kept: null, problems: firstCheck.problems };
  }

  let kept: string | null = null;
  // What SQLite had still to write into the old record goes with it. Left behind, it would be written into the restored one.
  const aside: { from: string; to: string }[] = [];
  const name = keptName(when);
  const old = ["", "-wal", "-shm"].map((end) => ({ from: `${dataFile}${end}`, to: join(folder, `${name}${end}`) })).filter((f) => existsSync(f.from));
  if (old.some((f) => existsSync(f.to))) throw new Error(`The file ${name} already exists. Move it before restoring.`);

  /** Takes away what was copied, and puts the old record back under its own name. */
  const putBack = (): void => {
    try {
      rmSync(dataFile, { force: true });
    } catch {
      // A copy that cannot be removed is not the old record.
    }
    for (const f of aside.reverse()) {
      if (existsSync(f.from)) continue;
      try {
        renameSync(f.to, f.from);
        if (f.from === dataFile) kept = null;
      } catch {
        // The old record stays under its kept name; it is never deleted.
      }
    }
  };

  for (const f of old) {
    try {
      renameSync(f.from, f.to);
    } catch {
      if (aside.length > 0) putBack();
      throw new Error("The old record could not be moved aside.");
    }
    aside.push(f);
    if (f.from === dataFile) kept = name;
  }

  try {
    copy(backup, dataFile, constants.COPYFILE_EXCL);
    chmodSync(dataFile, 0o600);
  } catch (error) {
    const code = (error as { code?: unknown }).code;
    if (code === "EEXIST") {
      throw new Error("A record appeared in the data folder while restoring.");
    }
    putBack();
    throw new Error("The restored record could not be written.");
  }

  const secondCheck = checkAnyVersion(dataFile, folder);
  if (!secondCheck.ok) {
    putBack();
    return { ok: false, kept, problems: secondCheck.problems };
  }

  try {
    rmSync(backupMarkerPath(folder), { force: true });
  } catch {
    // A marker that cannot be removed does not undo the restored record.
  }

  // A Face ID that was taken away since the backup is in it as if it never was. Without this file the server takes every
  // one of them away at its next start, and each device signs in with the code again.
  try {
    rmSync(join(folder, "sessions.json"), { force: true });
  } catch {
    throw new Error("The record is restored, but the old sign-ins could not be removed. Delete sessions.json in the data folder before you start the server.");
  }
  return { ok: true, kept, problems: [] };
}

function safeMessage(error: unknown, args: string[]): string {
  const raw = error instanceof Error
    ? error.message
    : typeof error === "string"
      ? error
      : "";
  let clean = (raw.split(/\r?\n/)[0] ?? "").trim() || "error";
  const paths = [
    { path: args[0] && args[0].trim() !== "" ? resolve(args[0]) : "", label: "<backup>" },
    { path: args[1] && args[1].trim() !== "" ? resolve(args[1]) : "", label: "<folder>" },
    { path: homedir(), label: "<folder>" },
  ]
    .filter((p) => p.path.length > 1 && p.path !== "/")
    .sort((a, b) => b.path.length - a.path.length);
  for (const p of paths) clean = clean.replaceAll(p.path, p.label);
  return clean;
}

function main(args: string[]): number {
  if (args.length === 1 && (args[0] === "--help" || args[0] === "-h")) {
    console.log(HELP);
    return 0;
  }
  if (args.length !== 2) {
    console.error(USAGE);
    return 2;
  }
  try {
    const result = restoreRecord(args[0], args[1], new Date());
    if (result.ok) {
      const kept = result.kept ? `, old record kept as ${result.kept}` : "";
      console.log(`restored, check ok${kept}`);
      return 0;
    }
    console.log(`check FAILED: ${result.problems.length} problem(s)`);
    return 1;
  } catch (error) {
    console.error(safeMessage(error, args));
    return 1;
  }
}

const entry = process.argv[1] ? pathToFileURL(process.argv[1]).href : "";
if (import.meta.url === entry) {
  process.exitCode = main(process.argv.slice(2));
}
