import { test } from "node:test";
import assert from "node:assert/strict";
import { RecordStore } from "../src/record/record.ts";
import { importPack } from "../src/packs/import.ts";
import { listPacks } from "../src/packs/list.ts";

function clock(start = Date.parse("2026-01-01T00:00:00.000Z")): () => string {
  let at = start;
  return () => new Date((at += 1000)).toISOString();
}

test("empty record lists no packs", () => {
  const store = new RecordStore({ path: ":memory:", now: clock() });
  try {
    assert.deepEqual(listPacks(store), []);
  } finally {
    store.close();
  }
});

test("imported packs list with file and item counts, newest first", () => {
  const store = new RecordStore({ path: ":memory:", now: clock() });
  try {
    importPack(store, {
      name: "Field Handbook",
      project: null,
      life: "work",
      confidential: false,
      files: [
        {
          path: "facts.md",
          fingerprint: "facts-v1",
          items: [
            { line: 1, kind: "fact", text: "The workshop opens at nine." },
            { line: 2, kind: "decision", text: "Use the side door." },
          ],
        },
        {
          path: "notes.md",
          fingerprint: "notes-v1",
          items: [{ line: 1, kind: "note", text: "Bring a torch." }],
        },
      ],
    });

    importPack(store, {
      name: "Safety Cards",
      project: null,
      life: "work",
      confidential: false,
      files: [
        {
          path: "cards.md",
          fingerprint: "cards-v1",
          items: [{ line: 1, kind: "commitment", text: "Wear gloves." }],
        },
      ],
    });

    const packs = listPacks(store);
    assert.deepEqual(
      packs.map(({ name, files, items }) => ({ name, files, items })),
      [
        { name: "Safety Cards", files: 1, items: 1 },
        { name: "Field Handbook", files: 2, items: 3 },
      ],
    );
    assert.ok(packs[0].lastImported > packs[1].lastImported);
  } finally {
    store.close();
  }
});

test("a taken-back item is not counted", () => {
  const store = new RecordStore({ path: ":memory:", now: clock() });
  try {
    importPack(store, {
      name: "Workshop Guide",
      project: null,
      life: "work",
      confidential: false,
      files: [
        {
          path: "guide.md",
          fingerprint: "guide-v1",
          items: [
            { line: 1, kind: "fact", text: "The bench is oak." },
            { line: 2, kind: "fact", text: "The vice is brass." },
          ],
        },
      ],
    });

    const takenBack = store.search("brass")[0].item;
    assert.equal(store.retract(takenBack.id, 60), true);

    const packs = listPacks(store);
    assert.equal(packs.length, 1);
    assert.equal(packs[0].name, "Workshop Guide");
    assert.equal(packs[0].files, 1);
    assert.equal(packs[0].items, 1);
  } finally {
    store.close();
  }
});
