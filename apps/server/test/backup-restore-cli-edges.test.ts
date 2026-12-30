import { test } from "node:test";
import assert from "node:assert/strict";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  statfsSync,
  truncateSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { RecordStore } from "../src/index.ts";
import { backupRecord, enoughSpace } from "../src/record/backup-cli.ts";
import { restoreRecord } from "../src/record/restore-cli.ts";
import { runCli, type CliRun } from "./run-cli.ts";
import { MIGRATIONS } from "../src/record/schema.ts";

// The days and hours below are those of London, wherever this runs.
process.env.TZ = "Europe/London";

const BACKUP_CLI = fileURLToPath(new URL("../src/record/backup-cli.ts", import.meta.url));
const RESTORE_CLI = fileURLToPath(new URL("../src/record/restore-cli.ts", import.meta.url));
const FIXED_NOW = new Date("2026-12-15T09:00:00Z");

function tempRoot(t: { after: (fn: () => void) => void }): string {
  const root = mkdtempSync(join(tmpdir(), "agnti-backup-restore-edges-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

function assertNoLeak(result: CliRun, root?: string): void {
  const text = `${result.stdout}\n${result.stderr}`;
  assert.equal(text.includes(homedir()), false, "printed the home folder");
  if (root !== undefined) {
    assert.equal(text.includes(root), false, "printed a full folder path");
  }
  assert.equal(/\n\s+at\s/.test(text), false, "printed a stack trace");
  assert.equal(/\.(?:ts|mjs|js):\d+/.test(text), false, "printed a code location");
  assert.equal(text.includes("TypeError"), false, "printed a TypeError");
  assert.equal(text.includes("RangeError"), false, "printed a RangeError");
}

function plainError(pattern: RegExp): (error: unknown) => boolean {
  return (error) => {
    if (!(error instanceof Error) || error instanceof TypeError || error instanceof RangeError) {
      return false;
    }
    return pattern.test(error.message);
  };
}

function makeSimpleRecord(dataDir: string, text = "Use oak flooring."): void {
  const rec = new RecordStore({ path: join(dataDir, "record.sqlite") });
  try {
    const project = rec.addProject("Garden Room", "personal");
    const source = rec.addSource({
      kind: "conversation",
      title: "Chat note",
      locator: "thread/1#m1",
      content: text,
    });
    rec.save({
      kind: "decision",
      text,
      origin: "said",
      sourceId: source,
      projectId: project,
      passage: text,
    });
  } finally {
    rec.close();
  }
}

function makeBackup(dataDir: string, backupDir: string): string {
  const result = backupRecord(dataDir, backupDir, FIXED_NOW);
  assert.equal(result.ok, true, result.problems.join("; "));
  return result.file;
}

function backupViaCli(dataDir: string, backupDir: string): { run: CliRun; file: string } {
  const run = runCli(BACKUP_CLI, [dataDir, backupDir]);
  assert.equal(run.status, 0, run.stderr);
  assert.equal(run.stderr, "");
  const match = /^backed up: (record-\d{8}-\d{4}\.sqlite), \d+ KB, check ok$/m.exec(run.stdout);
  assert.ok(match, run.stdout);
  return { run, file: join(backupDir, match[1]) };
}

function recordTexts(file: string): string[] {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const rows = db.prepare("SELECT text FROM records ORDER BY id").all() as { text: string }[];
    return rows.map((row) => String(row.text));
  } finally {
    db.close();
  }
}

function timedName(prefix: string, now: Date): string {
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
  return `${prefix}-${get("year")}${get("month")}${get("day")}-${get("hour")}${get("minute")}.sqlite`;
}

// Fault: no arguments or the wrong count printed usage and exited 1 instead of 2.
test("no arguments or the wrong number of arguments prints plain usage and exits 2", (t) => {
  const root = tempRoot(t);
  const cases: [string, string[], RegExp][] = [
    [BACKUP_CLI, [], /^usage: node \S*backup-cli\.ts <data folder> <backup folder>\n$/],
    [BACKUP_CLI, ["one"], /^usage: node \S*backup-cli\.ts <data folder> <backup folder>\n$/],
    [BACKUP_CLI, ["one", "two", "three"], /^usage: node \S*backup-cli\.ts <data folder> <backup folder>\n$/],
    [RESTORE_CLI, [], /^usage: node \S*restore-cli\.ts <backup file> <data folder>\n$/],
    [RESTORE_CLI, ["one"], /^usage: node \S*restore-cli\.ts <backup file> <data folder>\n$/],
    [RESTORE_CLI, ["one", "two", "three"], /^usage: node \S*restore-cli\.ts <backup file> <data folder>\n$/],
  ];
  for (const [cli, args, pattern] of cases) {
    const result = runCli(cli, args);
    assert.equal(result.status, 2, `${cli} ${args.length} arg(s)`);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, pattern);
    assert.equal(result.stderr.trim().split(/\r?\n/).length, 1);
    assertNoLeak(result, root);
  }
});

// Fault: --help was treated as a usage error instead of printing help and exiting 0.
test("--help prints plain help on standard output and exits 0", (t) => {
  const root = tempRoot(t);
  const cases: [string, RegExp][] = [
    [BACKUP_CLI, /backup-cli\.ts <data folder> <backup folder>/],
    [RESTORE_CLI, /restore-cli\.ts <backup file> <data folder>/],
  ];
  for (const [cli, usage] of cases) {
    for (const flag of ["--help", "-h"]) {
      const result = runCli(cli, [flag]);
      assert.equal(result.status, 0, result.stderr);
      assert.equal(result.stderr, "");
      assert.match(result.stdout, usage);
      assert.match(result.stdout, /--help/);
      assert.match(result.stdout, /\.sqlite/);
      assertNoLeak(result, root);
    }
  }
});

// Fault: a missing data folder or record surfaced a raw filesystem path error.
test("a missing data folder or record file is refused plainly without a path", (t) => {
  const root = tempRoot(t);
  const backups = join(root, "backups");
  mkdirSync(backups);

  const missing = runCli(BACKUP_CLI, [join(root, "missing"), backups]);
  assert.equal(missing.status, 1);
  assert.equal(missing.stdout, "");
  assert.match(missing.stderr, /^The data folder does not exist\.\n$/);
  assertNoLeak(missing, root);

  const notFolder = join(root, "a-file");
  writeFileSync(notFolder, "not a folder");
  const fileData = runCli(BACKUP_CLI, [notFolder, backups]);
  assert.equal(fileData.status, 1);
  assert.equal(fileData.stdout, "");
  assert.match(fileData.stderr, /^The data folder does not exist\.\n$/);
  assertNoLeak(fileData, root);

  const noRecord = join(root, "no-record");
  mkdirSync(noRecord);
  const missingRecord = runCli(BACKUP_CLI, [noRecord, backups]);
  assert.equal(missingRecord.status, 1);
  assert.equal(missingRecord.stdout, "");
  assert.match(missingRecord.stderr, /^There is no record in that folder\.\n$/);
  assertNoLeak(missingRecord, root);

  const dirRecord = join(root, "dir-record");
  mkdirSync(join(dirRecord, "record.sqlite"), { recursive: true });
  const recordIsFolder = runCli(BACKUP_CLI, [dirRecord, backups]);
  assert.equal(recordIsFolder.status, 1);
  assert.equal(recordIsFolder.stdout, "");
  assert.match(recordIsFolder.stderr, /^There is no record in that folder\.\n$/);
  assertNoLeak(recordIsFolder, root);
  assert.deepEqual(readdirSync(backups), []);
});

// Fault: a missing or unwritable backup folder surfaced raw filesystem errors.
test("a missing or unwritable backup folder is refused plainly and writes nothing", (t) => {
  const root = tempRoot(t);
  const data = join(root, "data");
  mkdirSync(data);
  makeSimpleRecord(data);

  const missing = runCli(BACKUP_CLI, [data, join(root, "missing-backups")]);
  assert.equal(missing.status, 1);
  assert.equal(missing.stdout, "");
  assert.match(missing.stderr, /^The backup folder does not exist\.\n$/);
  assertNoLeak(missing, root);

  const aFile = join(root, "backup-file");
  writeFileSync(aFile, "not a folder");
  const notFolder = runCli(BACKUP_CLI, [data, aFile]);
  assert.equal(notFolder.status, 1);
  assert.equal(notFolder.stdout, "");
  assert.match(notFolder.stderr, /^The backup folder does not exist\.\n$/);
  assertNoLeak(notFolder, root);

  if ((process.getuid?.() ?? -1) !== 0) {
    const locked = join(root, "locked");
    mkdirSync(locked);
    chmodSync(locked, 0o500);
    try {
      const readOnly = runCli(BACKUP_CLI, [data, locked]);
      assert.equal(readOnly.status, 1);
      assert.equal(readOnly.stdout, "");
      assert.match(readOnly.stderr, /^The backup could not be written to the backup folder\.\n$/);
      assert.deepEqual(readdirSync(locked), []);
      assertNoLeak(readOnly, root);
    } finally {
      chmodSync(locked, 0o700);
    }
  }
});

test("a backup folder inside a repository is refused plainly and writes nothing", (t) => {
  const root = tempRoot(t);
  const data = join(root, "data");
  const backups = join(root, "repo", "backups");
  mkdirSync(data);
  mkdirSync(backups, { recursive: true });
  mkdirSync(join(root, "repo", ".git"));
  makeSimpleRecord(data);

  const result = runCli(BACKUP_CLI, [data, backups]);
  assert.equal(result.status, 1);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /^The backup folder must not be inside a git repository\.\n$/);
  assert.deepEqual(readdirSync(backups), []);
  assertNoLeak(result, root);
});

test("an existing backup file for the minute is refused and left untouched", (t) => {
  const root = tempRoot(t);
  const data = join(root, "data");
  const backups = join(root, "backups");
  mkdirSync(data);
  mkdirSync(backups);
  makeSimpleRecord(data);

  const now = new Date();
  const first = timedName("record", now);
  const second = timedName("record", new Date(now.getTime() + 60_000));
  writeFileSync(join(backups, first), "keep this backup");
  writeFileSync(join(backups, second), "keep that backup");

  const result = runCli(BACKUP_CLI, [data, backups]);
  assert.equal(result.status, 1);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /already exists/);
  assert.match(result.stderr, /never overwritten/);
  assert.equal(readFileSync(join(backups, first), "utf8"), "keep this backup");
  assert.equal(readFileSync(join(backups, second), "utf8"), "keep that backup");
  assert.deepEqual(readdirSync(backups).sort(), [first, second].sort());
  assertNoLeak(result, root);
});

test("a backup with less than twice the record size free is refused plainly", (t) => {
  const root = tempRoot(t);
  const data = join(root, "data");
  const backups = join(root, "backups");
  mkdirSync(data);
  mkdirSync(backups);
  const dataFile = join(data, "record.sqlite");
  writeFileSync(dataFile, "");

  const space = statfsSync(backups);
  const free = space.bavail * space.bsize;
  assert.ok(Number.isSafeInteger(free) || Number.isFinite(free));
  truncateSync(dataFile, Math.max(1, free));
  assert.equal(enoughSpace(100, 199), false);
  assert.equal(enoughSpace(100, 200), true);

  const result = runCli(BACKUP_CLI, [data, backups]);
  assert.equal(result.status, 1);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /^not enough free space for a backup\n$/);
  assert.deepEqual(readdirSync(backups), []);
  assertNoLeak(result, root);
});

test("a record file that is not a database is refused plainly", (t) => {
  const root = tempRoot(t);
  const data = join(root, "data");
  const backups = join(root, "backups");
  mkdirSync(data);
  mkdirSync(backups);
  writeFileSync(join(data, "record.sqlite"), "this is not a database");

  const result = runCli(BACKUP_CLI, [data, backups]);
  assert.equal(result.status, 1);
  assert.equal(result.stdout, "");
  assert.equal(result.stderr.trim().split(/\r?\n/).length, 1);
  assert.match(result.stderr, /not a database|malformed|could not/i);
  assert.deepEqual(readdirSync(backups), []);
  assertNoLeak(result, root);
});

test("a backup copy that fails its check is reported and exits 1", (t) => {
  const root = tempRoot(t);
  const data = join(root, "data");
  const backups = join(root, "backups");
  mkdirSync(data);
  mkdirSync(backups);
  const db = new DatabaseSync(join(data, "record.sqlite"));
  try {
    // An empty file that claims the current schema: it opens without a migration and has no tables,
    // so the copy's check fails. (It used to claim 9, which only worked while the newest migration
    // made a table of its own and touched no other.)
    db.exec(`PRAGMA user_version = ${MIGRATIONS.length}`);
  } finally {
    db.close();
  }

  const result = runCli(BACKUP_CLI, [data, backups]);
  assert.equal(result.status, 1);
  assert.equal(result.stderr, "");
  assert.match(
    result.stdout,
    /^backed up: record-\d{8}-\d{4}\.sqlite, \d+ KB, check FAILED: \d+ problem\(s\)\n$/,
  );
  const files = readdirSync(backups);
  assert.equal(files.length, 1);
  assert.match(files[0], /^record-\d{8}-\d{4}\.sqlite$/);
  assertNoLeak(result, root);
});

// Fault: wrong argument types and a bad date threw TypeError or RangeError.
test("backupRecord refuses wrong types, missing fields and a bad date plainly", (t) => {
  const root = tempRoot(t);
  const data = join(root, "data");
  const backups = join(root, "backups");
  mkdirSync(data);
  mkdirSync(backups);

  const badPaths: unknown[] = [
    undefined, null, 42, true, {}, [], "", "   ", Symbol("path"), () => "path",
    { toString: () => join(root, "other") },
  ];
  for (const bad of badPaths) {
    assert.throws(
      () => backupRecord(bad as string, backups, FIXED_NOW),
      plainError(/data folder must be text/),
    );
    assert.throws(
      () => backupRecord(data, bad as string, FIXED_NOW),
      plainError(/backup folder must be text/),
    );
  }

  const badDates: unknown[] = [
    undefined, null, 0, 42, "2026-12-15T09:00:00Z", {}, [], new Date("not a date"),
    () => FIXED_NOW,
  ];
  for (const bad of badDates) {
    assert.throws(
      () => backupRecord(data, backups, bad as Date),
      plainError(/time must be a valid date/),
    );
  }

  const loose = backupRecord as (...args: unknown[]) => unknown;
  assert.throws(() => loose(), plainError(/data folder must be text/));
  assert.throws(() => loose(data), plainError(/backup folder must be text/));
  assert.throws(() => loose(data, backups), plainError(/time must be a valid date/));
  assert.deepEqual(readdirSync(backups), []);
});

// Fault: wrong argument types and a bad date threw TypeError or RangeError.
test("restoreRecord refuses wrong types, missing fields and a bad date plainly", (t) => {
  const root = tempRoot(t);
  const target = join(root, "data");
  const backup = join(root, "copy.sqlite");
  mkdirSync(target);
  writeFileSync(backup, "not checked yet");

  const badPaths: unknown[] = [
    undefined, null, 42, true, {}, [], "", "   ", Symbol("path"), () => "path",
    { toString: () => backup },
  ];
  for (const bad of badPaths) {
    assert.throws(
      () => restoreRecord(bad as string, target, FIXED_NOW),
      plainError(/backup file must be text/),
    );
    assert.throws(
      () => restoreRecord(backup, bad as string, FIXED_NOW),
      plainError(/data folder must be text/),
    );
  }

  const badDates: unknown[] = [
    undefined, null, 0, 42, "2026-12-15T09:00:00Z", {}, [], new Date("not a date"),
    () => FIXED_NOW,
  ];
  for (const bad of badDates) {
    assert.throws(
      () => restoreRecord(backup, target, bad as Date),
      plainError(/time must be a valid date/),
    );
  }

  const loose = restoreRecord as (...args: unknown[]) => unknown;
  assert.throws(() => loose(), plainError(/backup file must be text/));
  assert.throws(() => loose(backup), plainError(/data folder must be text/));
  assert.throws(() => loose(backup, target), plainError(/time must be a valid date/));
  assert.deepEqual(readdirSync(target), []);
});

test("restoring a missing file, wrong suffix or missing data folder is refused plainly", (t) => {
  const root = tempRoot(t);
  const source = join(root, "source");
  const backups = join(root, "backups");
  const target = join(root, "target");
  mkdirSync(source);
  mkdirSync(backups);
  mkdirSync(target);
  makeSimpleRecord(source);
  const backup = makeBackup(source, backups);

  const missingFile = runCli(RESTORE_CLI, [join(root, "missing.sqlite"), target]);
  assert.equal(missingFile.status, 1);
  assert.equal(missingFile.stdout, "");
  assert.match(missingFile.stderr, /^The backup file does not exist\.\n$/);
  assertNoLeak(missingFile, root);

  const notes = join(root, "notes.txt");
  writeFileSync(notes, "plain text");
  const wrongSuffix = runCli(RESTORE_CLI, [notes, target]);
  assert.equal(wrongSuffix.status, 1);
  assert.equal(wrongSuffix.stdout, "");
  assert.match(wrongSuffix.stderr, /^The backup file must end in \.sqlite\.\n$/);
  assertNoLeak(wrongSuffix, root);

  const folderBackup = join(root, "folder.sqlite");
  mkdirSync(folderBackup);
  const backupIsFolder = runCli(RESTORE_CLI, [folderBackup, target]);
  assert.equal(backupIsFolder.status, 1);
  assert.equal(backupIsFolder.stdout, "");
  assert.match(backupIsFolder.stderr, /^The backup file does not exist\.\n$/);
  assertNoLeak(backupIsFolder, root);

  const missingData = runCli(RESTORE_CLI, [backup, join(root, "missing-folder")]);
  assert.equal(missingData.status, 1);
  assert.equal(missingData.stdout, "");
  assert.match(missingData.stderr, /^The data folder does not exist\.\n$/);
  assertNoLeak(missingData, root);

  const dataIsFile = join(root, "data-file");
  writeFileSync(dataIsFile, "not a folder");
  const fileData = runCli(RESTORE_CLI, [backup, dataIsFile]);
  assert.equal(fileData.status, 1);
  assert.equal(fileData.stdout, "");
  assert.match(fileData.stderr, /^The data folder does not exist\.\n$/);
  assertNoLeak(fileData, root);

  const emptyBackupArg = runCli(RESTORE_CLI, ["", target]);
  assert.equal(emptyBackupArg.status, 1);
  assert.equal(emptyBackupArg.stdout, "");
  assert.match(emptyBackupArg.stderr, /^The backup file must be text\.\n$/);
  assertNoLeak(emptyBackupArg, root);

  const emptyDataArg = runCli(RESTORE_CLI, [backup, ""]);
  assert.equal(emptyDataArg.status, 1);
  assert.equal(emptyDataArg.stdout, "");
  assert.match(emptyDataArg.stderr, /^The data folder must be text\.\n$/);
  assertNoLeak(emptyDataArg, root);

  const emptyBackupData = runCli(BACKUP_CLI, ["", target]);
  assert.equal(emptyBackupData.status, 1);
  assert.equal(emptyBackupData.stdout, "");
  assert.match(emptyBackupData.stderr, /^The data folder must be text\.\n$/);
  assertNoLeak(emptyBackupData, root);
  assert.deepEqual(readdirSync(target), []);
});

test("restoring into a data folder inside a repository changes nothing", (t) => {
  const root = tempRoot(t);
  const source = join(root, "source");
  const backups = join(root, "backups");
  const repo = join(root, "repo");
  const target = join(repo, "data");
  mkdirSync(source);
  mkdirSync(backups);
  mkdirSync(target, { recursive: true });
  mkdirSync(join(repo, ".git"));
  makeSimpleRecord(source, "Use oak flooring.");
  makeSimpleRecord(target, "Use pine flooring.");
  const backup = makeBackup(source, backups);

  const result = runCli(RESTORE_CLI, [backup, target]);
  assert.equal(result.status, 1);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /^The data folder must be outside every repository\.\n$/);
  assert.deepEqual(readdirSync(target), ["record.sqlite"]);
  assert.deepEqual(recordTexts(join(target, "record.sqlite")), ["Use pine flooring."]);
  assertNoLeak(result, root);
});

test("restoring over a record that is in use is refused and changes nothing", (t) => {
  const root = tempRoot(t);
  const source = join(root, "source");
  const backups = join(root, "backups");
  const target = join(root, "target");
  mkdirSync(source);
  mkdirSync(backups);
  mkdirSync(target);
  makeSimpleRecord(source, "Use oak flooring.");
  makeSimpleRecord(target, "Use pine flooring.");
  const backup = makeBackup(source, backups);

  const open = new RecordStore({ path: join(target, "record.sqlite") });
  try {
    assert.equal(existsSync(join(target, "record.sqlite-wal")), true);
    const result = runCli(RESTORE_CLI, [backup, target]);
    assert.equal(result.status, 1);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /^Stop the server first\.\n$/);
    assertNoLeak(result, root);
  } finally {
    open.close();
  }
  assert.deepEqual(recordTexts(join(target, "record.sqlite")), ["Use pine flooring."]);
  assert.deepEqual(readdirSync(target).filter((name) => name.includes("before-restore")), []);
});

test("restoring a file that is not a backup or is empty is refused and leaves the record untouched", (t) => {
  const root = tempRoot(t);
  const target = join(root, "target");
  mkdirSync(target);
  makeSimpleRecord(target, "Use pine flooring.");
  const dataFile = join(target, "record.sqlite");
  const before = readFileSync(dataFile);

  const bogus = join(root, "bogus.sqlite");
  writeFileSync(bogus, "this is not a database");
  const notBackup = runCli(RESTORE_CLI, [bogus, target]);
  assert.equal(notBackup.status, 1);
  assert.equal(notBackup.stderr, "");
  assert.match(notBackup.stdout, /^check FAILED: 1 problem\(s\)\n$/);
  assert.deepEqual(readFileSync(dataFile), before);
  assert.deepEqual(readdirSync(target), ["record.sqlite"]);
  assertNoLeak(notBackup, root);

  const empty = join(root, "empty.sqlite");
  writeFileSync(empty, "");
  const emptyRun = runCli(RESTORE_CLI, [empty, target]);
  assert.equal(emptyRun.status, 1);
  assert.equal(emptyRun.stderr, "");
  assert.match(emptyRun.stdout, /^check FAILED: [1-9]\d* problem\(s\)\n$/);
  assert.deepEqual(readFileSync(dataFile), before);
  assert.deepEqual(readdirSync(target), ["record.sqlite"]);
  assertNoLeak(emptyRun, root);
});

test("restoring a newer schema or a shape missing tables is refused and leaves the record untouched", (t) => {
  const root = tempRoot(t);
  const target = join(root, "target");
  mkdirSync(target);
  makeSimpleRecord(target, "Use pine flooring.");
  const dataFile = join(target, "record.sqlite");
  const before = readFileSync(dataFile);

  const newer = join(root, "newer.sqlite");
  const newerDb = new DatabaseSync(newer);
  try {
    newerDb.exec("PRAGMA user_version = 99");
  } finally {
    newerDb.close();
  }
  const newerRun = runCli(RESTORE_CLI, [newer, target]);
  assert.equal(newerRun.status, 1);
  assert.equal(newerRun.stderr, "");
  assert.match(newerRun.stdout, /^check FAILED: [1-9]\d* problem\(s\)\n$/);
  assert.deepEqual(readFileSync(dataFile), before);
  assert.deepEqual(readdirSync(target), ["record.sqlite"]);
  assertNoLeak(newerRun, root);

  const shape = join(root, "shape.sqlite");
  const shapeDb = new DatabaseSync(shape);
  try {
    shapeDb.exec(`
      PRAGMA user_version = 9;
      CREATE TABLE projects (id INTEGER PRIMARY KEY, name TEXT NOT NULL);
    `);
  } finally {
    shapeDb.close();
  }
  const shapeRun = runCli(RESTORE_CLI, [shape, target]);
  assert.equal(shapeRun.status, 1);
  assert.equal(shapeRun.stderr, "");
  assert.match(shapeRun.stdout, /^check FAILED: [1-9]\d* problem\(s\)\n$/);
  assert.deepEqual(readFileSync(dataFile), before);
  assert.deepEqual(readdirSync(target), ["record.sqlite"]);
  assertNoLeak(shapeRun, root);
});

test("restoring over an existing record keeps the old record beside the new one", (t) => {
  const root = tempRoot(t);
  const source = join(root, "source");
  const backups = join(root, "backups");
  const target = join(root, "target");
  mkdirSync(source);
  mkdirSync(backups);
  mkdirSync(target);
  makeSimpleRecord(source, "Use oak flooring.");
  makeSimpleRecord(target, "Use pine flooring.");
  const backup = makeBackup(source, backups);

  const result = runCli(RESTORE_CLI, [backup, target]);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, "");
  const match = /^restored, check ok, old record kept as (record-before-restore-\d{8}-\d{4}\.sqlite)\n$/.exec(
    result.stdout,
  );
  assert.ok(match, result.stdout);
  const kept = match[1];
  assert.equal(existsSync(join(target, kept)), true);
  assert.deepEqual(recordTexts(join(target, "record.sqlite")), ["Use oak flooring."]);
  assert.deepEqual(recordTexts(join(target, kept)), ["Use pine flooring."]);
  assert.equal(statSync(join(target, "record.sqlite")).mode & 0o777, 0o600);
  assertNoLeak(result, root);
});

test("restoring into an empty folder writes a checked record with owner-only mode", (t) => {
  const root = tempRoot(t);
  const source = join(root, "source");
  const backups = join(root, "backups");
  const target = join(root, "target");
  mkdirSync(source);
  mkdirSync(backups);
  mkdirSync(target);
  makeSimpleRecord(source, "Use oak flooring.");
  const backup = makeBackup(source, backups);

  const result = runCli(RESTORE_CLI, [backup, target]);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, "");
  assert.equal(result.stdout, "restored, check ok\n");
  assert.equal(statSync(join(target, "record.sqlite")).mode & 0o777, 0o600);
  assert.deepEqual(recordTexts(join(target, "record.sqlite")), ["Use oak flooring."]);
  assert.deepEqual(readdirSync(target), ["record.sqlite"]);
  assertNoLeak(result, root);
});

// Fault: an unwritable data folder surfaced a raw filesystem error instead of a plain one.
test("restoring into a folder that cannot be written is refused plainly and changes nothing", (t) => {
  const root = tempRoot(t);
  const source = join(root, "source");
  const backups = join(root, "backups");
  mkdirSync(source);
  mkdirSync(backups);
  makeSimpleRecord(source, "Use oak flooring.");
  const backup = makeBackup(source, backups);

  if ((process.getuid?.() ?? -1) !== 0) {
    const emptyTarget = join(root, "empty-target");
    mkdirSync(emptyTarget);
    chmodSync(emptyTarget, 0o500);
    try {
      const result = runCli(RESTORE_CLI, [backup, emptyTarget]);
      assert.equal(result.status, 1);
      assert.equal(result.stdout, "");
      assert.match(result.stderr, /^The restored record could not be written\.\n$/);
      assert.deepEqual(readdirSync(emptyTarget), []);
      assertNoLeak(result, root);
    } finally {
      chmodSync(emptyTarget, 0o700);
    }

    const oldTarget = join(root, "old-target");
    mkdirSync(oldTarget);
    makeSimpleRecord(oldTarget, "Use pine flooring.");
    const oldBytes = readFileSync(join(oldTarget, "record.sqlite"));
    chmodSync(oldTarget, 0o500);
    try {
      const result = runCli(RESTORE_CLI, [backup, oldTarget]);
      assert.equal(result.status, 1);
      assert.equal(result.stdout, "");
      assert.match(result.stderr, /^The old record could not be moved aside\.\n$/);
      assert.deepEqual(readdirSync(oldTarget), ["record.sqlite"]);
      assert.deepEqual(readFileSync(join(oldTarget, "record.sqlite")), oldBytes);
      assertNoLeak(result, root);
    } finally {
      chmodSync(oldTarget, 0o700);
    }
    assert.deepEqual(recordTexts(join(oldTarget, "record.sqlite")), ["Use pine flooring."]);
  }
});

test("an existing kept-record name is refused and both files are left alone", (t) => {
  const root = tempRoot(t);
  const source = join(root, "source");
  const backups = join(root, "backups");
  const target = join(root, "target");
  mkdirSync(source);
  mkdirSync(backups);
  mkdirSync(target);
  makeSimpleRecord(source, "Use oak flooring.");
  makeSimpleRecord(target, "Use pine flooring.");
  const backup = makeBackup(source, backups);

  const now = new Date();
  const keptNow = timedName("record-before-restore", now);
  const keptNext = timedName("record-before-restore", new Date(now.getTime() + 60_000));
  writeFileSync(join(target, keptNow), "already kept");
  writeFileSync(join(target, keptNext), "also already kept");

  const result = runCli(RESTORE_CLI, [backup, target]);
  assert.equal(result.status, 1);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /already exists\. Move it before restoring\./);
  assert.deepEqual(recordTexts(join(target, "record.sqlite")), ["Use pine flooring."]);
  assert.equal(readFileSync(join(target, keptNow), "utf8"), "already kept");
  assert.equal(readFileSync(join(target, keptNext), "utf8"), "also already kept");
  assertNoLeak(result, root);
});

test("a backup file name at the largest length restores and one longer is refused plainly", (t) => {
  const root = tempRoot(t);
  const source = join(root, "source");
  const backups = join(root, "backups");
  const names = join(root, "names");
  mkdirSync(source);
  mkdirSync(backups);
  mkdirSync(names);
  makeSimpleRecord(source, "Use oak flooring.");
  const backup = makeBackup(source, backups);

  const longestName = `${"b".repeat(255 - ".sqlite".length)}.sqlite`;
  assert.equal(longestName.length, 255);
  const longest = join(names, longestName);
  copyFileSync(backup, longest);
  const goodTarget = join(root, "good-target");
  mkdirSync(goodTarget);
  const good = runCli(RESTORE_CLI, [longest, goodTarget]);
  assert.equal(good.status, 0, good.stderr);
  assert.equal(good.stderr, "");
  assert.equal(good.stdout, "restored, check ok\n");
  assert.deepEqual(recordTexts(join(goodTarget, "record.sqlite")), ["Use oak flooring."]);
  assertNoLeak(good, root);

  const tooLongName = `${"b".repeat(256 - ".sqlite".length)}.sqlite`;
  assert.equal(tooLongName.length, 256);
  const badTarget = join(root, "bad-target");
  mkdirSync(badTarget);
  const bad = runCli(RESTORE_CLI, [join(names, tooLongName), badTarget]);
  assert.equal(bad.status, 1);
  assert.equal(bad.stdout, "");
  assert.match(bad.stderr, /^The backup file does not exist\.\n$/);
  assert.deepEqual(readdirSync(badTarget), []);
  assertNoLeak(bad, root);
});

test("quotes, emoji, non-English letters and key-like names round-trip through both commands", (t) => {
  const root = tempRoot(t);
  const source = join(root, "source");
  const backups = join(root, "backups");
  const target = join(root, "target");
  mkdirSync(source);
  mkdirSync(backups);
  mkdirSync(target);

  const rec = new RecordStore({ path: join(source, "record.sqlite") });
  try {
    const unicodeProject = rec.addProject("Café \"Garden\" 日本");
    const sourceId = rec.addSource({
      kind: "conversation",
      title: "Talk on 15th — Привет 🚀",
      locator: "thread/7#m2",
      content: "quoted content",
    });
    const fancy =
      "It's \"quoted\": 🚀 café, 日本語, العربية, Привет, Ελληνικά\nsecond line";
    rec.save({
      kind: "fact",
      text: fancy,
      origin: "said",
      sourceId,
      projectId: unicodeProject,
    });
    const keyNames = ["__proto__", "toString", "constructor", "hasOwnProperty"];
    for (const name of keyNames) {
      const project = rec.addProject(name);
      rec.save({
        kind: "note",
        text: `Note for ${name}`,
        origin: "said",
        sourceId,
        projectId: project,
      });
    }
    rec.save({ kind: "note", text: "Minimal row", origin: "said", sourceId });
  } finally {
    rec.close();
  }

  const { run: backupRun, file } = backupViaCli(source, backups);
  assertNoLeak(backupRun, root);
  const restoreRun = runCli(RESTORE_CLI, [file, target]);
  assert.equal(restoreRun.status, 0, restoreRun.stderr);
  assert.equal(restoreRun.stderr, "");
  assert.equal(restoreRun.stdout, "restored, check ok\n");
  assertNoLeak(restoreRun, root);

  const db = new DatabaseSync(join(target, "record.sqlite"), { readOnly: true });
  try {
    const projects = (db.prepare("SELECT name FROM projects ORDER BY name").all() as {
      name: string;
    }[]).map((row) => String(row.name));
    assert.deepEqual(
      projects,
      ["Café \"Garden\" 日本", "__proto__", "toString", "constructor", "hasOwnProperty"].sort(),
    );

    const fancyRow = db.prepare(
      "SELECT r.text AS text, p.name AS project_name, s.title AS source_title " +
        "FROM records r JOIN sources s ON s.id = r.source_id " +
        "LEFT JOIN projects p ON p.id = r.project_id WHERE r.text = ?",
    ).get("It's \"quoted\": 🚀 café, 日本語, العربية, Привет, Ελληνικά\nsecond line") as {
      text: string;
      project_name: string | null;
      source_title: string;
    };
    assert.equal(
      fancyRow.text,
      "It's \"quoted\": 🚀 café, 日本語, العربية, Привет, Ελληνικά\nsecond line",
    );
    assert.equal(fancyRow.project_name, "Café \"Garden\" 日本");
    assert.equal(fancyRow.source_title, "Talk on 15th — Привет 🚀");

    const minimal = db.prepare(
      "SELECT r.project_id AS project_id, r.passage AS passage, r.event_date AS event_date, " +
        "p.name AS project_name FROM records r LEFT JOIN projects p ON p.id = r.project_id " +
        "WHERE r.text = 'Minimal row'",
    ).get() as {
      project_id: number | null;
      passage: string | null;
      event_date: string | null;
      project_name: string | null;
    };
    assert.equal(minimal.project_id, null);
    assert.equal(minimal.passage, null);
    assert.equal(minimal.event_date, null);
    assert.equal(minimal.project_name, null);

    const count = db.prepare("SELECT count(*) AS n FROM records").get() as { n: number };
    assert.equal(Number(count.n), 6);
  } finally {
    db.close();
  }
});

test("the largest allowed record text round-trips and one character more is refused", (t) => {
  const root = tempRoot(t);
  const source = join(root, "source");
  const backups = join(root, "backups");
  const target = join(root, "target");
  mkdirSync(source);
  mkdirSync(backups);
  mkdirSync(target);

  const longest = "word ".repeat(4000);
  assert.equal(longest.length, 20_000);
  const rec = new RecordStore({ path: join(source, "record.sqlite") });
  try {
    const sourceId = rec.addSource({ kind: "person", title: "The owner" });
    assert.throws(
      () => rec.save({
        kind: "note",
        text: `${longest}x`,
        origin: "said",
        sourceId,
      }),
      /CHECK|constraint|length/i,
    );
    rec.save({ kind: "note", text: longest, origin: "said", sourceId });
  } finally {
    rec.close();
  }

  const { file } = backupViaCli(source, backups);
  const restoreRun = runCli(RESTORE_CLI, [file, target]);
  assert.equal(restoreRun.status, 0, restoreRun.stderr);
  assert.equal(restoreRun.stderr, "");
  assert.deepEqual(recordTexts(join(target, "record.sqlite")), [longest]);
});

test("repeated backups and restores give the same answer and never overwrite", (t) => {
  const root = tempRoot(t);
  const source = join(root, "source");
  const firstBackups = join(root, "backups-one");
  const secondBackups = join(root, "backups-two");
  mkdirSync(source);
  mkdirSync(firstBackups);
  mkdirSync(secondBackups);
  makeSimpleRecord(source, "Use oak flooring.");

  const first = backupRecord(source, firstBackups, FIXED_NOW);
  const second = backupRecord(source, secondBackups, FIXED_NOW);
  assert.equal(first.ok, true);
  assert.equal(second.ok, true);
  assert.deepEqual(first.problems, []);
  assert.deepEqual(second.problems, []);
  assert.equal(first.bytes, second.bytes);
  assert.deepEqual(recordTexts(first.file), recordTexts(second.file));

  const before = readFileSync(first.file);
  assert.throws(
    () => backupRecord(source, firstBackups, FIXED_NOW),
    plainError(/already exists/),
  );
  assert.deepEqual(readFileSync(first.file), before);

  const firstTarget = join(root, "target-one");
  const secondTarget = join(root, "target-two");
  mkdirSync(firstTarget);
  mkdirSync(secondTarget);
  const firstRestore = runCli(RESTORE_CLI, [first.file, firstTarget]);
  const secondRestore = runCli(RESTORE_CLI, [first.file, secondTarget]);
  assert.equal(firstRestore.status, 0, firstRestore.stderr);
  assert.equal(secondRestore.status, 0, secondRestore.stderr);
  assert.equal(firstRestore.stdout, "restored, check ok\n");
  assert.equal(secondRestore.stdout, "restored, check ok\n");
  assert.equal(firstRestore.stderr, "");
  assert.equal(secondRestore.stderr, "");
  assert.deepEqual(
    recordTexts(join(firstTarget, "record.sqlite")),
    recordTexts(join(secondTarget, "record.sqlite")),
  );
  assertNoLeak(firstRestore, root);
  assertNoLeak(secondRestore, root);
});

test("an empty record backs up and restores to an empty sound record", (t) => {
  const root = tempRoot(t);
  const source = join(root, "source");
  const backups = join(root, "backups");
  const target = join(root, "target");
  mkdirSync(source);
  mkdirSync(backups);
  mkdirSync(target);
  const rec = new RecordStore({ path: join(source, "record.sqlite") });
  rec.close();

  const { run: backupRun, file } = backupViaCli(source, backups);
  assertNoLeak(backupRun, root);
  const restoreRun = runCli(RESTORE_CLI, [file, target]);
  assert.equal(restoreRun.status, 0, restoreRun.stderr);
  assert.equal(restoreRun.stderr, "");
  assert.equal(restoreRun.stdout, "restored, check ok\n");

  const db = new DatabaseSync(join(target, "record.sqlite"), { readOnly: true });
  try {
    for (const table of ["projects", "sources", "records"]) {
      const row = db.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number };
      assert.equal(Number(row.n), 0);
    }
  } finally {
    db.close();
  }
  assert.equal(statSync(join(target, "record.sqlite")).mode & 0o777, 0o600);
  assertNoLeak(restoreRun, root);
});
