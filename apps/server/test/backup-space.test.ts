import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { backupRecord, enoughSpace } from "../src/record/backup-cli.ts";
import { RecordStore } from "../src/index.ts";

const tempRoot = () => mkdtempSync(join(tmpdir(), "agnti-backup-space-"));

function makeRecord(dataDir: string): void {
  const rec = new RecordStore({ path: join(dataDir, "record.sqlite") });
  try {
    const project = rec.addProject("Garden Room", "personal");
    const chat = rec.addSource({
      kind: "conversation",
      title: "Chat with Robin, 14th December",
      locator: "thread/42#m7",
      content: "Robin: let's use cedar cladding, not larch.",
    });
    rec.save({
      kind: "decision",
      text: "Use cedar cladding for the garden room, not larch.",
      origin: "said",
      sourceId: chat,
      projectId: project,
      passage: "let's use cedar cladding, not larch",
    });
  } finally {
    rec.close();
  }
}

test("enoughSpace wants twice the record size", () => {
  assert.equal(enoughSpace(100, 200), true);
  assert.equal(enoughSpace(100, 199), false);
  assert.equal(enoughSpace(0, 0), true);
});

test("backupRecord still works into a temporary folder with free space", () => {
  const root = tempRoot();
  try {
    const dataDir = join(root, "data");
    const destDir = join(root, "backups");
    mkdirSync(dataDir);
    mkdirSync(destDir);
    makeRecord(dataDir);

    const result = backupRecord(dataDir, destDir, new Date("2026-12-15T09:00:00Z"));

    assert.equal(existsSync(result.file), true);
    assert.equal(result.ok, true);
    assert.deepEqual(result.problems, []);
    assert.ok(result.bytes > 0);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
