import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { exportPack } from "../src/packs/export.ts";
import { RecordStore } from "../src/record/record.ts";

function withTemp(fn: (root: string) => void): void {
  const root = mkdtempSync(join(tmpdir(), "agnti-export-pack-"));
  try {
    fn(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function openStore(root: string): RecordStore {
  return new RecordStore({ path: join(root, "record.db"), now: () => "2026-01-01T00:00:00.000Z" });
}

test("exports a project with items of each kind", () => {
  withTemp((root) => {
    const store = openStore(root);
    try {
      const projectId = store.addProject("Garden", "personal");
      const sourceId = store.addSource({ kind: "person", title: "The owner" });
      store.save({ kind: "note", text: "First line\nSecond line", origin: "said", sourceId, projectId });
      store.save({ kind: "decision", text: "Build raised beds", origin: "said", sourceId, projectId });
      store.save({ kind: "fact", text: "The soil is clay", origin: "said", sourceId, projectId });
      store.save({ kind: "commitment", text: "Order seeds by spring", origin: "said", sourceId, projectId });

      const dir = join(root, "export");
      const result = exportPack(store, "Garden", dir, { includeConfidential: false });

      assert.deepEqual(result, { files: 5, items: 4 });
      const pack = JSON.parse(readFileSync(join(dir, "pack.json"), "utf8"));
      assert.equal(pack.packVersion, 1);
      assert.equal(pack.name, "Garden");
      assert.equal(pack.life, "personal");
      assert.equal(pack.confidential, false);
      assert.equal(readFileSync(join(dir, "notes.md"), "utf8"), "- First line\n  Second line\n");
      assert.equal(readFileSync(join(dir, "decisions.md"), "utf8"), "- Build raised beds\n");
      assert.equal(readFileSync(join(dir, "facts.md"), "utf8"), "- The soil is clay\n");
      assert.equal(readFileSync(join(dir, "promises.md"), "utf8"), "- Order seeds by spring\n");
    } finally {
      store.close();
    }
  });
});

test("leaves out taken-back, superseded and other-project items", () => {
  withTemp((root) => {
    const store = openStore(root);
    try {
      const projectId = store.addProject("Garden");
      const otherId = store.addProject("Kitchen");
      const sourceId = store.addSource({ kind: "person", title: "The owner" });
      const takenBack = store.save({
        kind: "note", text: "Taken back", origin: "said", sourceId, projectId,
      });
      assert.equal(store.retract(takenBack.id, 60), true);
      const old = store.save({
        kind: "fact", text: "Old fact", origin: "said", sourceId, projectId,
      });
      store.supersede(old.id, {
        kind: "fact", text: "New fact", origin: "said", sourceId, projectId,
      });
      store.save({ kind: "note", text: "Elsewhere", origin: "said", sourceId, projectId: otherId });

      const dir = join(root, "export");
      const result = exportPack(store, "Garden", dir, { includeConfidential: false });

      assert.deepEqual(result, { files: 5, items: 1 });
      assert.equal(readFileSync(join(dir, "notes.md"), "utf8"), "");
      assert.equal(readFileSync(join(dir, "facts.md"), "utf8"), "- New fact\n");
    } finally {
      store.close();
    }
  });
});

test("includes confidential items only when asked", () => {
  withTemp((root) => {
    const store = openStore(root);
    try {
      const projectId = store.addProject("Garden");
      const sourceId = store.addSource({ kind: "person", title: "The owner" });
      store.save({ kind: "note", text: "Open note", origin: "said", sourceId, projectId });
      store.save({
        kind: "note", text: "Private note", origin: "said", sourceId, projectId, confidential: true,
      });

      const plainDir = join(root, "plain");
      const plain = exportPack(store, "Garden", plainDir, { includeConfidential: false });
      assert.deepEqual(plain, { files: 5, items: 1 });
      assert.equal(JSON.parse(readFileSync(join(plainDir, "pack.json"), "utf8")).confidential, false);
      assert.equal(readFileSync(join(plainDir, "notes.md"), "utf8"), "- Open note\n");

      const fullDir = join(root, "full");
      const full = exportPack(store, "Garden", fullDir, { includeConfidential: true });
      assert.deepEqual(full, { files: 5, items: 2 });
      assert.equal(JSON.parse(readFileSync(join(fullDir, "pack.json"), "utf8")).confidential, true);
      assert.equal(readFileSync(join(fullDir, "notes.md"), "utf8"), "- Open note\n- Private note\n");
    } finally {
      store.close();
    }
  });
});

test("refuses a non-empty folder and a folder inside a git working copy", () => {
  withTemp((root) => {
    const store = openStore(root);
    try {
      const projectId = store.addProject("Garden");
      const sourceId = store.addSource({ kind: "person", title: "The owner" });
      store.save({ kind: "note", text: "A note", origin: "said", sourceId, projectId });

      const nonEmpty = join(root, "non-empty");
      mkdirSync(nonEmpty);
      writeFileSync(join(nonEmpty, "keep.txt"), "keep");
      assert.throws(() => exportPack(store, "Garden", nonEmpty, { includeConfidential: false }));

      const repo = join(root, "repo");
      mkdirSync(join(repo, ".git"), { recursive: true });
      const insideRepo = join(repo, "export");
      assert.throws(() => exportPack(store, "Garden", insideRepo, { includeConfidential: false }));
    } finally {
      store.close();
    }
  });
});

test("writes every file with mode 600", () => {
  withTemp((root) => {
    const store = openStore(root);
    try {
      const projectId = store.addProject("Garden");
      const sourceId = store.addSource({ kind: "person", title: "The owner" });
      store.save({ kind: "note", text: "A note", origin: "said", sourceId, projectId });

      const dir = join(root, "export");
      exportPack(store, "Garden", dir, { includeConfidential: false });

      for (const name of ["pack.json", "notes.md", "decisions.md", "facts.md", "promises.md"]) {
        assert.equal(statSync(join(dir, name)).mode & 0o777, 0o600, name);
      }
    } finally {
      store.close();
    }
  });
});
