// A command that backs up the record and checks the copy.
// Reads and writes local files only. Opens no network connection.
import { quietNode } from "../quiet-node.ts";
import { statfsSync, statSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

quietNode();

const { DatabaseSync } = await import("node:sqlite");
const { backupTo } = await import("./backup.ts");
const { checkRecord } = await import("./integrity.ts");
const { RecordStore } = await import("./record.ts");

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

export function backupRecord(
  dataDir: string,
  destDir: string,
  now: Date,
): { file: string; bytes: number; ok: boolean; problems: string[] } {
  const dataFile = join(resolve(dataDir), "record.sqlite");
  const folder = resolve(destDir);
  const file = join(folder, backupName(now));

  const recordBytes = statSync(dataFile).size;
  const space = statfsSync(folder);
  const freeBytes = space.bavail * space.bsize;
  if (!enoughSpace(recordBytes, freeBytes)) {
    throw new Error("not enough free space for a backup");
  }

  const store = new RecordStore({ path: dataFile });
  let bytes = 0;
  try {
    bytes = backupTo(store.db, file).bytes;
  } finally {
    store.close();
  }

  const copy = new DatabaseSync(file, { readOnly: true });
  let checked: { ok: boolean; problems: string[] } = { ok: false, problems: [] };
  try {
    checked = checkRecord(copy);
  } finally {
    copy.close();
  }

  return { file, bytes, ok: checked.ok, problems: checked.problems };
}

function safeMessage(message: string, args: string[]): string {
  let clean = message;
  const paths = [resolve(args[0]), resolve(args[1])]
    .filter((p) => p.length > 1)
    .sort((a, b) => b.length - a.length);
  for (const p of paths) clean = clean.replaceAll(p, "<folder>");
  return clean;
}

function main(args: string[]): number {
  if (args.length !== 2) {
    console.error("usage: node apps/server/src/record/backup-cli.ts <data folder> <backup folder>");
    return 1;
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
    console.error(safeMessage((error as Error).message ?? "error", args));
    return 1;
  }
}

const entry = process.argv[1] ? pathToFileURL(process.argv[1]).href : "";
if (import.meta.url === entry) {
  process.exitCode = main(process.argv.slice(2));
}
