import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { RecordStore } from "../src/index.ts";
import { checkRecord } from "../src/record/integrity.ts";
import { TABLES } from "../src/record/schema.ts";

function clock() {
  let t = Date.parse("2026-12-16T09:00:00Z");
  return () => new Date((t += 60_000)).toISOString();
}

function open() {
  const dir = mkdtempSync(join(tmpdir(), "agnti-integrity-"));
  const store = new RecordStore({ path: join(dir, "record.sqlite"), now: clock() });
  const done = () => {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  };
  return { dir, store, done };
}

test("a fresh record is ok", () => {
  const { store, done } = open();
  try {
    const result = checkRecord(store.db);
    assert.equal(result.ok, true);
    assert.deepEqual(result.problems, []);
  } finally {
    done();
  }
});

test("a record with the wrong version is not ok", () => {
  const { store, done } = open();
  try {
    store.db.exec("PRAGMA user_version = 1");
    const result = checkRecord(store.db);
    assert.equal(result.ok, false);
    assert.ok(result.problems.some((line) => line.includes("version")));
  } finally {
    done();
  }
});

test("an empty database reports every table missing", () => {
  const dir = mkdtempSync(join(tmpdir(), "agnti-integrity-empty-"));
  const empty = new DatabaseSync(join(dir, "empty.sqlite"));
  try {
    const result = checkRecord(empty);
    assert.equal(result.ok, false);
    for (const table of TABLES) {
      assert.ok(
        result.problems.some((line) => line.includes(table)),
        `expected ${table} to be reported missing`,
      );
    }
  } finally {
    empty.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
