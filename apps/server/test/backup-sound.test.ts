import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { RecordStore } from "../src/index.ts";
import { backupTo } from "../src/record/backup.ts";
import { checkRecord } from "../src/record/integrity.ts";

function clock() {
  let t = Date.parse("2026-12-16T09:00:00Z");
  return () => new Date((t += 60_000)).toISOString();
}

test("a backup is a sound record", () => {
  const dir = mkdtempSync(join(tmpdir(), "agnti-backup-sound-"));
  const backupDir = mkdtempSync(join(tmpdir(), "agnti-backup-out-"));
  try {
    const rec = new RecordStore({ path: join(dir, "record.sqlite"), now: clock() });
    const project = rec.addProject("Garden Room", "personal");
    const chat = rec.addSource({
      kind: "conversation", title: "Chat with Robin, 14th December",
      locator: "thread/42#m7", content: "Robin: let's use cedar cladding, not larch.",
    });
    rec.save({
      kind: "decision", text: "Use cedar cladding for the garden room, not larch.",
      origin: "said", sourceId: chat, projectId: project,
      passage: "let's use cedar cladding, not larch",
    });
    rec.save({
      kind: "commitment", text: "Order the cedar cladding by Friday.",
      origin: "said", sourceId: chat, projectId: project,
      passage: "let's use cedar cladding, not larch",
    });
    rec.save({
      kind: "fact", text: "The garden room faces south.",
      origin: "said", sourceId: chat, projectId: project,
      passage: "let's use cedar cladding, not larch",
    });

    const originalVersion = rec.schemaVersion();
    const file = join(backupDir, "backup.sqlite");
    const result = backupTo(rec.db, file);
    assert.ok(result.bytes > 0);

    const copy = new DatabaseSync(file);
    try {
      assert.equal(checkRecord(copy).ok, true);
      const count = copy.prepare("SELECT count(*) AS n FROM records").get() as { n: number };
      assert.equal(Number(count.n), 3);
      const version = copy.prepare("PRAGMA user_version").get() as { user_version: number };
      assert.equal(Number(version.user_version), originalVersion);

      copy.exec("PRAGMA user_version = 1");
      assert.equal(checkRecord(copy).ok, false);
    } finally {
      copy.close();
    }
    rec.db.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
    rmSync(backupDir, { recursive: true, force: true });
  }
});
