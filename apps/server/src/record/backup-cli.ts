// A command that backs up the record and checks the copy.
// Reads and writes local files only. Opens no network connection.
import { quietNode } from "../quiet-node.ts";
import { statfsSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { writeBackupMarker } from "./backup-marker.ts";

quietNode();

const { DatabaseSync } = await import("node:sqlite");
const { backupTo } = await import("./backup.ts");
const { checkRecord } = await import("./integrity.ts");
const { MIGRATIONS } = await import("./schema.ts");
const { storedAs, wholeCopy } = await import("./keep-before-change.ts");

const USAGE =
  "usage: node apps/server/src/record/backup-cli.ts <data folder> <backup folder>";

export const HELP = [
  USAGE,
  "",
  "Backs up the record to a new checked .sqlite file in the backup folder.",
  "",
  "  <data folder>    the folder that holds record.sqlite",
  "  <backup folder>  an existing folder outside every repository for the new copy",
  "  --help           print this help",
  "",
  "The backup folder must have free space of at least twice the record file's size.",
  "An existing backup file is never overwritten.",
].join("\n");

function backupName(now: Date): string {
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
  return `record-${get("year")}${get("month")}${get("day")}-${get("hour")}${get("minute")}.sqlite`;
}

export function enoughSpace(recordBytes: number, freeBytes: number): boolean {
  return freeBytes >= recordBytes * 2;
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

export function backupRecord(
  dataDir: string,
  destDir: string,
  now: Date,
): { file: string; bytes: number; ok: boolean; problems: string[] } {
  const dataFolder = resolve(requireText(dataDir, "The data folder"));
  const folder = resolve(requireText(destDir, "The backup folder"));
  const when = requireDate(now);
  const dataFile = join(dataFolder, "record.sqlite");
  const file = join(folder, backupName(when));

  let dataFolderStat;
  try {
    dataFolderStat = statSync(dataFolder);
  } catch {
    dataFolderStat = null;
  }
  if (!dataFolderStat || !dataFolderStat.isDirectory()) {
    throw new Error("The data folder does not exist.");
  }

  let recordStat;
  try {
    recordStat = statSync(dataFile);
  } catch {
    recordStat = null;
  }
  if (!recordStat || !recordStat.isFile()) {
    throw new Error("There is no record in that folder.");
  }

  let folderStat;
  try {
    folderStat = statSync(folder);
  } catch {
    folderStat = null;
  }
  if (!folderStat || !folderStat.isDirectory()) {
    throw new Error("The backup folder does not exist.");
  }

  let freeBytes = 0;
  try {
    const space = statfsSync(folder);
    freeBytes = space.bavail * space.bsize;
  } catch {
    throw new Error("The free space in the backup folder could not be checked.");
  }
  if (!enoughSpace(recordStat.size, freeBytes)) {
    throw new Error("not enough free space for a backup");
  }

  // Opened as it is. Opening it as AGNTI does would first bring an older record up to date, and a copy never changes the record.
  const db = new DatabaseSync(dataFile);
  db.exec("PRAGMA busy_timeout = 5000");
  let bytes = 0;
  let version = 0;
  try {
    version = storedAs(db);
    bytes = backupTo(db, file).bytes;
  } finally {
    db.close();
  }

  const copy = new DatabaseSync(file, { readOnly: true });
  let checked: { ok: boolean; problems: string[] } = { ok: false, problems: [] };
  try {
    if (version > 0 && version < MIGRATIONS.length) {
      const ok = wholeCopy(file, version);
      checked = { ok, problems: ok ? [] : ["integrity check failed"] };
    } else checked = checkRecord(copy);
  } finally {
    copy.close();
  }

  if (checked.ok) {
    writeBackupMarker(dataFolder, { time: when.toISOString(), file: basename(file), bytes });
  }

  return { file, bytes, ok: checked.ok, problems: checked.problems };
}

function safeMessage(error: unknown, args: string[]): string {
  const raw = error instanceof Error
    ? error.message
    : typeof error === "string"
      ? error
      : "";
  let clean = (raw.split(/\r?\n/)[0] ?? "").trim() || "error";
  const paths = [
    ...args
      .filter((arg): arg is string => typeof arg === "string" && arg.trim() !== "")
      .map((arg) => ({ path: resolve(arg), label: "<folder>" })),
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
    const result = backupRecord(args[0], args[1], new Date());
    const name = basename(result.file);
    const kb = Math.round(result.bytes / 1024);
    if (result.ok) {
      console.log(`backed up: ${name}, ${kb} KB, check ok`);
      return 0;
    }
    console.log(`backed up: ${name}, ${kb} KB, check FAILED: ${result.problems.length} problem(s)`);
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
