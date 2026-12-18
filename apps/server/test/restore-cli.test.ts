import { test } from "node:test";
import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { backupRecord } from "../src/record/backup-cli.ts";
import { restoreRecord } from "../src/record/restore-cli.ts";
import { RecordStore } from "../src/index.ts";

function makeRecord(dataDir: string, text: string): void {
  const rec = new RecordStore({ path: join(dataDir, "record.sqlite") });
  try {
    const chat = rec.addSource({
      kind: "conversation",
      title: "Chat note",
      locator: "thread/1#m1",
      content: text,
    });
    rec.save({
      kind: "decision",
      text,
      origin: "said",
      sourceId: chat,
      passage: text,
    });
  } finally {
    rec.close();
  }
}

function decisionTexts(file: string): string[] {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const rows = db.prepare("SELECT text FROM records ORDER BY id").all() as { text: string }[];
    return rows.map((row) => String(row.text));
  } finally {
    db.close();
  }
}

const tempRoot = () => mkdtempSync(join(tmpdir(), "agnti-restore-"));

test("restores a backup into an empty folder with file mode 600", () => {
  const root = tempRoot();
  try {
    const source = join(root, "source");
    const backups = join(root, "backups");
    const target = join(root, "data");
    mkdirSync(source);
    mkdirSync(backups);
    mkdirSync(target);
    makeRecord(source, "Use oak flooring.");

    const backup = backupRecord(source, backups, new Date("2026-12-15T09:00:00Z"));
    assert.equal(backup.ok, true);

    const result = restoreRecord(backup.file, target, new Date("2026-12-16T10:00:00Z"));
    assert.deepEqual(result, { ok: true, kept: null, problems: [] });

    const restored = join(target, "record.sqlite");
    assert.equal(existsSync(restored), true);
    assert.equal(statSync(restored).mode & 0o777, 0o600);
    assert.deepEqual(decisionTexts(restored), ["Use oak flooring."]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("restoring over an existing record renames it and keeps it beside the new one", () => {
  const root = tempRoot();
  try {
    const source = join(root, "source");
    const backups = join(root, "backups");
    const target = join(root, "data");
    mkdirSync(source);
    mkdirSync(backups);
    mkdirSync(target);
    makeRecord(source, "Use oak flooring.");
    makeRecord(target, "Use pine flooring.");

    const backup = backupRecord(source, backups, new Date("2026-12-15T09:00:00Z"));
    assert.equal(backup.ok, true);

    const now = new Date("2026-12-15T09:00:00Z");
    const result = restoreRecord(backup.file, target, now);
    const expectedKept = "record-before-restore-20261215-0900.sqlite";
    assert.deepEqual(result, { ok: true, kept: expectedKept, problems: [] });

    const keptFile = join(target, expectedKept);
    assert.equal(existsSync(keptFile), true);
    assert.deepEqual(decisionTexts(join(target, "record.sqlite")), ["Use oak flooring."]);
    assert.deepEqual(decisionTexts(keptFile), ["Use pine flooring."]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("refuses while the record is open, shown by a -wal file", () => {
  const root = tempRoot();
  try {
    const source = join(root, "source");
    const backups = join(root, "backups");
    const target = join(root, "data");
    mkdirSync(source);
    mkdirSync(backups);
    mkdirSync(target);
    makeRecord(source, "Use oak flooring.");
    const backup = backupRecord(source, backups, new Date("2026-12-15T09:00:00Z"));
    writeFileSync(join(target, "record.sqlite-wal"), "");

    assert.throws(
      () => restoreRecord(backup.file, target, new Date("2026-12-16T10:00:00Z")),
      /Stop the server first/,
    );
    assert.equal(existsSync(join(target, "record.sqlite")), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("refuses a data folder inside a repository", () => {
  const root = tempRoot();
  try {
    const source = join(root, "source");
    const backups = join(root, "backups");
    mkdirSync(source);
    mkdirSync(backups);
    makeRecord(source, "Use oak flooring.");
    const backup = backupRecord(source, backups, new Date("2026-12-15T09:00:00Z"));

    const repo = join(root, "repo");
    const target = join(repo, "data");
    mkdirSync(repo);
    mkdirSync(join(repo, ".git"));
    mkdirSync(target);

    assert.throws(
      () => restoreRecord(backup.file, target, new Date("2026-12-16T10:00:00Z")),
      /must be outside every repository/,
    );
    assert.equal(existsSync(join(target, "record.sqlite")), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a backup that is not a database is refused and leaves the data folder unchanged", () => {
  const root = tempRoot();
  try {
    const target = join(root, "data");
    mkdirSync(target);
    const bogus = join(root, "bogus.sqlite");
    writeFileSync(bogus, "this is not a database");

    let threw = false;
    let result: ReturnType<typeof restoreRecord> | null = null;
    try {
      result = restoreRecord(bogus, target, new Date("2026-12-16T10:00:00Z"));
    } catch {
      threw = true;
    }
    assert.ok(threw || (result !== null && result.ok === false));
    assert.deepEqual(readdirSync(target), []);

    const badExtension = join(root, "notes.txt");
    writeFileSync(badExtension, "text");
    assert.throws(() => restoreRecord(badExtension, target, new Date("2026-12-16T10:00:00Z")));
    assert.deepEqual(readdirSync(target), []);
    assert.equal(readFileSync(bogus, "utf8"), "this is not a database");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
