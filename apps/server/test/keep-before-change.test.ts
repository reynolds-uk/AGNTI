import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { startServer } from "../src/http/server.ts";
import { backupRecord } from "../src/record/backup-cli.ts";
import { keepBeforeChange, storedAs } from "../src/record/keep-before-change.ts";
import { MIGRATIONS } from "../src/record/schema.ts";

const OLD = MIGRATIONS.length - 1;
function older(dir: string): string {
  const file = join(dir, "record.sqlite");
  const db = new DatabaseSync(file);
  for (const step of MIGRATIONS.slice(0, OLD)) db.exec(step);
  db.exec(`PRAGMA user_version = ${OLD}`);
  db.close();
  return file;
}
const versionOf = (file: string): number => { const db = new DatabaseSync(file, { readOnly: true }); try { return storedAs(db); } finally { db.close(); } };
const copies = (dir: string): string[] => readdirSync(dir).filter((n) => n.startsWith("record-before-update-"));
const here = (): string => mkdtempSync(join(tmpdir(), "agnti-keep-"));

test("an older record is copied as it was before this AGNTI changes it, and a current one is not", async () => {
  const dir = here();
  try {
    const file = older(dir);
    const first = await startServer({ dataDir: dir, port: 0 });
    await first.close();
    assert.equal(versionOf(file), MIGRATIONS.length);
    const [copy, ...more] = copies(dir);
    assert.deepEqual(more, []);
    assert.equal(versionOf(join(dir, copy)), OLD, "the copy is of the record before the change");
    assert.equal(statSync(join(dir, copy)).mode & 0o777, 0o600);
    const again = await startServer({ dataDir: dir, port: 0 });
    await again.close();
    assert.equal(copies(dir).length, 1);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("a start that fails again and again keeps one copy, and a new record needs none", () => {
  const dir = here();
  try {
    assert.equal(keepBeforeChange(join(dir, "record.sqlite")), null);
    const file = older(dir);
    const name = keepBeforeChange(file);
    assert.ok(name);
    assert.equal(keepBeforeChange(file), name);
    assert.equal(versionOf(file), OLD, "copying changes nothing");
    for (let i = 1; i <= 20; i++) {
      // What a change that fails does: it begins, and is taken back.
      const db = new DatabaseSync(file);
      db.exec("BEGIN IMMEDIATE; CREATE TABLE nearly (a); ROLLBACK");
      db.close();
      assert.equal(keepBeforeChange(file, new Date(Date.now() + i * 3_600_000)), name);
    }
    assert.equal(copies(dir).length, 1);
    // The older AGNTI was used again since, and wrote something: that is copied too, however soon.
    const db = new DatabaseSync(file);
    db.exec("CREATE TABLE more (a)");
    db.close();
    const next = keepBeforeChange(file, new Date(Date.now() + 60_000));
    assert.notEqual(next, name);
    // A copy that is not whole is never relied on.
    writeFileSync(join(dir, next!), "broken");
    const third = keepBeforeChange(file, new Date(Date.now() + 120_000));
    assert.ok(third !== null && third !== next);
    assert.equal(versionOf(join(dir, third)), OLD);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("the backup command copies an older record and leaves it as it is", () => {
  const dir = here();
  const to = here();
  try {
    const file = older(dir);
    const made = backupRecord(dir, to, new Date());
    assert.deepEqual([made.ok, made.problems], [true, []]);
    assert.equal(versionOf(made.file), OLD);
    assert.equal(versionOf(file), OLD);
  } finally { rmSync(dir, { recursive: true, force: true }); rmSync(to, { recursive: true, force: true }); }
});
