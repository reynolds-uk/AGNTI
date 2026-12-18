import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { RecordStore } from "../src/index.ts";

test("a record made by a newer AGNTI is refused", () => {
  const dir = mkdtempSync(join(tmpdir(), "agnti-record-newer-"));
  const path = join(dir, "record.sqlite");
  try {
    const rec = new RecordStore({ path });
    rec.close();

    const db = new DatabaseSync(path);
    db.exec("PRAGMA user_version = 99");
    db.close();

    assert.throws(() => new RecordStore({ path }), /newer AGNTI/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a record at the current version still opens", () => {
  const dir = mkdtempSync(join(tmpdir(), "agnti-record-current-"));
  const path = join(dir, "record.sqlite");
  try {
    const first = new RecordStore({ path });
    const version = first.schemaVersion();
    first.close();

    const again = new RecordStore({ path });
    assert.equal(again.schemaVersion(), version);
    again.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
