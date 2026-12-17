import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { RecordStore } from "../src/index.ts";
import { backupTo } from "../src/record/backup.ts";

function clock() {
  let t = Date.parse("2026-12-16T09:00:00Z");
  return () => new Date((t += 60_000)).toISOString();
}

function open() {
  const dir = mkdtempSync(join(tmpdir(), "agnti-backup-"));
  const store = new RecordStore({ path: join(dir, "record.sqlite"), now: clock() });
  const done = () => {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  };
  return { dir, store, done };
}

test("a backup is a whole copy of the record and is never overwritten", () => {
  const { dir, store, done } = open();
  try {
    const project = store.addProject("Website");
    const source = store.addSource({ kind: "conversation", title: "A talk" });
    store.save({
      kind: "fact",
      text: "The launch is in March.",
      origin: "said",
      sourceId: source,
      projectId: project,
    });

    const file = join(dir, "copy.sqlite");
    const result = backupTo(store.db, file);
    assert.ok(result.bytes > 0);
    assert.equal(result.bytes, statSync(file).size);
    assert.equal(statSync(file).mode & 0o777, 0o600);

    const copy = new DatabaseSync(file);
    try {
      const row = copy.prepare("SELECT text FROM records").get() as { text?: string } | undefined;
      assert.equal(row?.text, "The launch is in March.");
    } finally {
      copy.close();
    }

    assert.throws(() => backupTo(store.db, file), /already exists/);
  } finally {
    done();
  }
});

test("a backup refuses a relative path", () => {
  const { store, done } = open();
  try {
    assert.throws(() => backupTo(store.db, join("copy", "record.sqlite")), /absolute/);
    assert.throws(() => backupTo(store.db, "record.sqlite"), /absolute/);
  } finally {
    done();
  }
});

test("a backup refuses a folder inside a git repository", () => {
  const { dir, store, done } = open();
  try {
    const repo = join(dir, "repo");
    const data = join(repo, "data");
    mkdirSync(data, { recursive: true });
    mkdirSync(join(repo, ".git"));
    assert.throws(() => backupTo(store.db, join(data, "copy.sqlite")), /git/);
  } finally {
    done();
  }
});

test("a backup works when the folder name holds a single quote", () => {
  const { dir, store, done } = open();
  try {
    const source = store.addSource({ kind: "conversation", title: "A talk" });
    store.save({
      kind: "fact",
      text: "Quotes do not stop a backup.",
      origin: "said",
      sourceId: source,
    });

    const folder = join(dir, "it's here");
    mkdirSync(folder);
    const file = join(folder, "copy.sqlite");
    const result = backupTo(store.db, file);
    assert.ok(result.bytes > 0);
    assert.equal(statSync(file).mode & 0o777, 0o600);

    const copy = new DatabaseSync(file);
    try {
      const row = copy.prepare("SELECT text FROM records").get() as { text?: string } | undefined;
      assert.equal(row?.text, "Quotes do not stop a backup.");
    } finally {
      copy.close();
    }
  } finally {
    done();
  }
});
