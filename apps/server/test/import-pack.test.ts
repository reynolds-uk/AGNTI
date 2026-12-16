import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RecordStore } from "../src/record/record.ts";
import { importPack } from "../src/packs/import.ts";
import type { Pack } from "../src/packs/import.ts";

function openRecord(t: { after: (fn: () => void) => void }): RecordStore {
  const dir = mkdtempSync(join(tmpdir(), "agnti-import-pack-"));
  const store = new RecordStore({ path: join(dir, "record.sqlite") });
  t.after(() => {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  });
  return store;
}

function samplePack(overrides: Partial<Pack> = {}): Pack {
  return {
    name: "Garden Room",
    project: "Garden Room",
    life: "personal",
    confidential: false,
    files: [
      {
        path: "notes.md",
        fingerprint: "fingerprint-notes-v1",
        items: [
          { line: 3, kind: "decision", text: "Use cedar cladding for the garden room." },
          { line: 7, kind: "fact", text: "The room faces south." },
        ],
      },
      {
        path: "todo.md",
        fingerprint: "fingerprint-todo-v1",
        items: [
          { line: 1, kind: "commitment", text: "Order the cedar cladding by Friday." },
        ],
      },
    ],
    ...overrides,
  };
}

function count(store: RecordStore, table: "projects" | "sources" | "records"): number {
  return Number((store.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n);
}

test("a two-file pack imports and search finds an item with its source title", (t) => {
  const store = openRecord(t);
  const task = samplePack();
  const result = importPack(store, task);

  assert.deepEqual(result, { files: 2, items: 3, skipped: 0 });
  assert.deepEqual(store.listProjects(), [
    { id: 1, name: "Garden Room", life: "personal" },
  ]);
  assert.equal(count(store, "sources"), 2);
  assert.equal(count(store, "records"), 3);

  const hits = store.search("cedar cladding");
  assert.equal(hits.length, 2);
  const decision = hits.find((hit) => hit.item.kind === "decision")!.item;
  assert.equal(decision.text, "Use cedar cladding for the garden room.");
  assert.equal(decision.origin, "said");
  assert.equal(decision.passage, "notes.md:3");
  assert.equal(decision.projectId, 1);
  assert.equal(decision.source.kind, "pack");
  assert.equal(decision.source.title, "Garden Room/notes.md");
  assert.ok(decision.source.contentHash);
  assert.equal(decision.confidential, false);
});

test("importing the same pack again skips both files", (t) => {
  const store = openRecord(t);
  const task = samplePack();
  importPack(store, task);

  const second = importPack(store, task);
  assert.deepEqual(second, { files: 0, items: 0, skipped: 2 });
  assert.equal(count(store, "projects"), 1);
  assert.equal(count(store, "sources"), 2);
  assert.equal(count(store, "records"), 3);
});

test("a changed file is imported again while an unchanged file is skipped", (t) => {
  const store = openRecord(t);
  importPack(store, samplePack());

  const changed = samplePack();
  changed.files[0].fingerprint = "fingerprint-notes-v2";
  changed.files[0].items = [
    { line: 4, kind: "decision", text: "Use larch cladding for the garden room." },
  ];

  const result = importPack(store, changed);
  assert.deepEqual(result, { files: 1, items: 1, skipped: 1 });
  assert.equal(count(store, "sources"), 3);
  assert.equal(count(store, "records"), 4);
  assert.equal(store.search("larch").length, 1);
  assert.equal(store.search("cedar").length, 2);
});

test("an existing project is found by name and an unknown kind becomes a note", (t) => {
  const store = openRecord(t);
  const existingId = store.addProject("Garden Room", "work");
  const task = samplePack({
    life: "personal",
    files: [
      {
        path: "ideas.md",
        fingerprint: "fingerprint-ideas-v1",
        items: [
          { line: 9, kind: "wish", text: "Add a bench by the window." },
        ],
      },
    ],
  });

  const result = importPack(store, task);
  assert.deepEqual(result, { files: 1, items: 1, skipped: 0 });
  assert.deepEqual(store.listProjects(), [
    { id: existingId, name: "Garden Room", life: "work" },
  ]);
  const found = store.search("bench by the window")[0].item;
  assert.equal(found.kind, "note");
  assert.equal(found.projectId, existingId);
});

test("confidential is kept from the pack", (t) => {
  const store = openRecord(t);
  const task = samplePack({ confidential: true });
  importPack(store, task);

  const hidden = store.search("cedar cladding");
  assert.equal(hidden.length, 0);
  const hits = store.search("cedar cladding", { includeConfidential: true });
  assert.equal(hits.length, 2);
  for (const hit of hits) assert.equal(hit.item.confidential, true);
});

test("an error part-way leaves nothing behind", (t) => {
  const store = openRecord(t);
  const task = samplePack({
    files: [
      {
        path: "first.md",
        fingerprint: "fingerprint-first",
        items: [{ line: 1, kind: "fact", text: "The first file is saved." }],
      },
      {
        path: "broken.md",
        fingerprint: "fingerprint-broken",
        items: [{ line: 2, kind: "fact", text: "" }],
      },
    ],
  });

  assert.throws(() => importPack(store, task));
  assert.equal(count(store, "projects"), 0);
  assert.equal(count(store, "sources"), 0);
  assert.equal(count(store, "records"), 0);
  assert.equal(store.search("first file").length, 0);

  // The failed transaction was rolled back cleanly, so a good import still works.
  const good = importPack(store, samplePack());
  assert.deepEqual(good, { files: 2, items: 3, skipped: 0 });
});
