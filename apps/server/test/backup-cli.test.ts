import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { backupRecord } from "../src/record/backup-cli.ts";
import { RecordStore } from "../src/index.ts";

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

const tempRoot = () => mkdtempSync(join(tmpdir(), "agnti-backup-"));

test("backs up the record into a new file and checks the copy", () => {
  const root = tempRoot();
  try {
    const dataDir = join(root, "data");
    const destDir = join(root, "backups");
    mkdirSync(dataDir);
    mkdirSync(destDir);
    makeRecord(dataDir);

    const now = new Date("2026-12-15T09:00:00Z");
    const result = backupRecord(dataDir, destDir, now);

    assert.equal(existsSync(result.file), true);
    assert.match(result.file.split(/[\\/]/).pop() ?? "", /^record-\d{8}-\d{4}\.sqlite$/);
    assert.equal(result.ok, true);
    assert.deepEqual(result.problems, []);
    assert.ok(result.bytes > 0);

    assert.throws(() => backupRecord(dataDir, destDir, now), /already exists/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a missing data folder throws", () => {
  const root = tempRoot();
  try {
    const destDir = join(root, "backups");
    mkdirSync(destDir);

    assert.throws(() =>
      backupRecord(join(root, "missing"), destDir, new Date("2026-12-15T09:00:00Z")),
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
