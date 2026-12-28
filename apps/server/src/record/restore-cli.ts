// A command that puts a backup back in place after checking it.
// Reads and writes local files only. Opens no network connection.
import { quietNode } from "../quiet-node.ts";
import {
  chmodSync,
  constants,
  copyFileSync,
  existsSync,
  renameSync,
  statSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

quietNode();

const { DatabaseSync } = await import("node:sqlite");
const { checkRecord } = await import("./integrity.ts");

type Db = InstanceType<typeof DatabaseSync>;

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
  let current = folder;
  for (;;) {
    if (existsSync(join(current, ".git"))) return true;
    const parent = dirname(current);
    if (parent === current) return false;
    current = parent;
  }
}

function checkFile(file: string): { ok: boolean; problems: string[] } {
  let db: Db | null = null;
  try {
    db = new DatabaseSync(file, { readOnly: true });
    return checkRecord(db);
  } catch (error) {
    return { ok: false, problems: [(error as Error).message ?? "cannot read the database"] };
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

export function restoreRecord(
  backupFile: string,
  dataDir: string,
  now: Date,
): { ok: boolean; kept: string | null; problems: string[] } {
  const backup = resolve(backupFile);
  const folder = resolve(dataDir);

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
  if (existsSync(dataFile)) {
    const name = keptName(now);
    const target = join(folder, name);
    if (existsSync(target)) {
      throw new Error(`The file ${name} already exists. Move it before restoring.`);
    }
    renameSync(dataFile, target);
    kept = name;
  }

  copyFileSync(backup, dataFile, constants.COPYFILE_EXCL);
  chmodSync(dataFile, 0o600);

  const secondCheck = checkFile(dataFile);
  return { ok: secondCheck.ok, kept, problems: secondCheck.problems };
}

function safeMessage(message: string, args: string[]): string {
  let clean = message;
  const paths = [
    { path: resolve(args[0] ?? ""), label: "<backup>" },
    { path: resolve(args[1] ?? ""), label: "<folder>" },
  ]
    .filter((p) => p.path.length > 1)
    .sort((a, b) => b.path.length - a.path.length);
  for (const p of paths) clean = clean.replaceAll(p.path, p.label);
  return clean;
}

function main(args: string[]): number {
  if (args.length !== 2) {
    console.error("usage: node apps/server/src/record/restore-cli.ts <backup file> <data folder>");
    return 1;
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
    console.error(safeMessage((error as Error).message ?? "error", args));
    return 1;
  }
}

const entry = process.argv[1] ? pathToFileURL(process.argv[1]).href : "";
if (import.meta.url === entry) {
  process.exitCode = main(process.argv.slice(2));
}
