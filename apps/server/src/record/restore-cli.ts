// A command that puts a backup back in place after checking it.
// Reads and writes local files only. Opens no network connection.
import { quietNode } from "../quiet-node.ts";
import {
  chmodSync,
  constants,
  copyFileSync,
  existsSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

quietNode();

const { DatabaseSync } = await import("node:sqlite");
const { checkRecord } = await import("./integrity.ts");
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
].join("\n");

function keptName(now: Date): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `record-before-restore-${get("year")}${get("month")}${get("day")}-${get("hour")}${get("minute")}.sqlite`;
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

  if (existsSync(join(folder, "record.sqlite-wal"))) {
    throw new Error("Stop the server first.");
  }

  const firstCheck = checkFile(backup);
  if (!firstCheck.ok) {
    return { ok: false, kept: null, problems: firstCheck.problems };
  }

  const dataFile = join(folder, "record.sqlite");
  let kept: string | null = null;
  let keptTarget: string | null = null;
  if (existsSync(dataFile)) {
    const name = keptName(when);
    const target = join(folder, name);
    if (existsSync(target)) {
      throw new Error(`The file ${name} already exists. Move it before restoring.`);
    }
    try {
      renameSync(dataFile, target);
    } catch {
      throw new Error("The old record could not be moved aside.");
    }
    kept = name;
    keptTarget = target;
  }

  try {
    copyFileSync(backup, dataFile, constants.COPYFILE_EXCL);
    chmodSync(dataFile, 0o600);
  } catch (error) {
    const code = (error as { code?: unknown }).code;
    if (code !== "EEXIST" && existsSync(dataFile)) {
      try {
        rmSync(dataFile, { force: true });
      } catch {
        // A partial copy that cannot be removed is not the old record.
      }
    }
    if (keptTarget !== null && !existsSync(dataFile)) {
      try {
        renameSync(keptTarget, dataFile);
        kept = null;
      } catch {
        // The old record stays under its kept name; it is never deleted.
      }
    }
    if (code === "EEXIST") {
      throw new Error("A record appeared in the data folder while restoring.");
    }
    throw new Error("The restored record could not be written.");
  }

  try {
    rmSync(backupMarkerPath(folder), { force: true });
  } catch {
    // A marker that cannot be removed does not undo the restored record.
  }

  const secondCheck = checkFile(dataFile);
  return { ok: secondCheck.ok, kept, problems: secondCheck.problems };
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
