import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { RecordStore } from "../src/record/record.ts";
import { importPack } from "../src/packs/import.ts";
import { listPacks } from "../src/packs/list.ts";

function clock(start = Date.parse("2026-01-01T00:00:00.000Z")): () => string {
  let at = start;
  return () => new Date((at += 1000)).toISOString();
}

function open(now: () => string = clock()): RecordStore {
  return new RecordStore({ path: ":memory:", now });
}

function fakeStore(rows: unknown): RecordStore {
  return {
    db: {
      prepare: () => ({ all: () => rows }),
    },
  } as unknown as RecordStore;
}

test("an empty record lists no packs", () => {
  const store = open();
  try {
    assert.deepEqual(listPacks(store), []);
  } finally {
    store.close();
  }
});

test("an empty pack with no files is refused and adds nothing to the list", () => {
  const store = open();
  try {
    assert.throws(
      () =>
        importPack(store, {
          name: "Empty Folder",
          project: null,
          life: "personal",
          confidential: false,
          files: [],
        }),
      /1 to 500 files/,
    );
    assert.deepEqual(listPacks(store), []);
  } finally {
    store.close();
  }
});

test("sources that are not packs are left out even when their titles contain slashes", () => {
  const store = open();
  try {
    for (const kind of ["conversation", "file", "web", "job", "person"] as const) {
      const sourceId = store.addSource({ kind, title: `${kind}/notes.md` });
      store.save({
        kind: "note",
        text: `A note from ${kind}`,
        origin: "said",
        sourceId,
      });
    }
    assert.deepEqual(listPacks(store), []);
  } finally {
    store.close();
  }
});

test("a pack file with no items is listed with zero items", () => {
  const fixed = "2026-05-01T10:00:00.000Z";
  const store = open(() => fixed);
  try {
    store.addSource({ kind: "pack", title: "Quiet Pack/notes.md" });
    assert.deepEqual(listPacks(store), [
      { name: "Quiet Pack", files: 1, items: 0, lastImported: fixed },
    ]);
  } finally {
    store.close();
  }
});

test("a source title without a slash is listed by that title", () => {
  const fixed = "2026-05-01T10:00:00.000Z";
  const store = open(() => fixed);
  try {
    store.addSource({ kind: "pack", title: "Lonely Pack" });
    assert.deepEqual(listPacks(store), [
      { name: "Lonely Pack", files: 1, items: 0, lastImported: fixed },
    ]);
  } finally {
    store.close();
  }
});

test("a taken-back item and a superseded item are not counted", () => {
  const store = open();
  try {
    const sourceId = store.addSource({ kind: "pack", title: "Count Pack/notes.md" });
    store.save({ kind: "fact", text: "First fact", origin: "said", sourceId });
    store.save({ kind: "fact", text: "Second fact", origin: "said", sourceId });
    store.save({ kind: "fact", text: "Third fact", origin: "said", sourceId });

    const first = store.search("First")[0].item;
    const second = store.search("Second")[0].item;
    store.supersede(first.id, {
      kind: "fact",
      text: "Replacement fact",
      origin: "said",
      sourceId,
    });
    assert.equal(store.retract(second.id, 60), true);

    assert.deepEqual(
      listPacks(store).map(({ name, files, items }) => ({ name, files, items })),
      [{ name: "Count Pack", files: 1, items: 2 }],
    );
  } finally {
    store.close();
  }
});

test("a pack whose only item was taken back stays listed with zero items", () => {
  const store = open();
  try {
    importPack(store, {
      name: "Gone Item",
      project: null,
      life: "work",
      confidential: false,
      files: [
        {
          path: "notes.md",
          fingerprint: "gone-v1",
          items: [{ line: 1, kind: "note", text: "Temporary note" }],
        },
      ],
    });
    const item = store.search("Temporary")[0].item;
    assert.equal(store.retract(item.id, 60), true);

    const packs = listPacks(store);
    assert.equal(packs.length, 1);
    assert.equal(packs[0].name, "Gone Item");
    assert.equal(packs[0].files, 1);
    assert.equal(packs[0].items, 0);
  } finally {
    store.close();
  }
});

test("quotes, emoji and non-English letters in a pack name and file path stay whole", () => {
  const store = open();
  try {
    const name = 'Café "Handbook" 🚀 日本語 Привет';
    importPack(store, {
      name,
      project: null,
      life: "personal",
      confidential: false,
      files: [
        {
          path: 'notes/Задача "1".md',
          fingerprint: "cafe-v1",
          items: [{ line: 1, kind: "note", text: "Первый пункт" }],
        },
        {
          path: "facts/🚀 facts.md",
          fingerprint: "rocket-v1",
          items: [{ line: 2, kind: "fact", text: "Café crème" }],
        },
      ],
    });

    const packs = listPacks(store);
    assert.equal(packs.length, 1);
    assert.equal(packs[0].name, name);
    assert.equal(packs[0].files, 2);
    assert.equal(packs[0].items, 2);
  } finally {
    store.close();
  }
});

// Fault: a pack name containing a slash was cut at the first slash, splitting or misnaming the pack.
test("pack names containing slashes stay whole when the files have items", () => {
  const store = open();
  try {
    importPack(store, {
      name: "Q1/2026 Plan",
      project: null,
      life: "work",
      confidential: false,
      files: [
        {
          path: "notes.md",
          fingerprint: "plan-notes-v1",
          items: [{ line: 1, kind: "note", text: "Plan note" }],
        },
        {
          path: "facts/day.md",
          fingerprint: "plan-facts-v1",
          items: [{ line: 1, kind: "fact", text: "Plan fact" }],
        },
      ],
    });

    const packs = listPacks(store);
    assert.equal(packs.length, 1);
    assert.equal(packs[0].name, "Q1/2026 Plan");
    assert.equal(packs[0].files, 2);
    assert.equal(packs[0].items, 2);
  } finally {
    store.close();
  }
});

test("a path-like pack name is listed as plain words without opening anything", () => {
  const store = open();
  try {
    const name = "../outside/linked";
    importPack(store, {
      name,
      project: null,
      life: "work",
      confidential: false,
      files: [
        {
          path: "notes.md",
          fingerprint: "path-like-v1",
          items: [{ line: 1, kind: "note", text: "Inside note" }],
        },
      ],
    });
    const packs = listPacks(store);
    assert.equal(packs.length, 1);
    assert.equal(packs[0].name, name);
    assert.equal(packs[0].items, 1);
  } finally {
    store.close();
  }
});

test("pack names such as toString and __proto__ are listed normally and pollute nothing", () => {
  const store = open();
  try {
    const names = ["__proto__", "toString", "constructor", "hasOwnProperty"];
    for (const name of names) {
      importPack(store, {
        name,
        project: null,
        life: "work",
        confidential: false,
        files: [
          {
            path: "notes.md",
            fingerprint: `${name}-v1`,
            items: [{ line: 1, kind: "note", text: `Note for ${name}` }],
          },
        ],
      });
    }

    const packs = listPacks(store);
    assert.deepEqual(packs.map((pack) => pack.name).sort(), [...names].sort());
    for (const pack of packs) {
      assert.equal(pack.files, 1);
      assert.equal(pack.items, 1);
    }
    assert.equal(({} as Record<string, unknown>).polluted, undefined);
    assert.equal(Object.getPrototypeOf(packs[0]), Object.prototype);
  } finally {
    store.close();
  }
});

test("a pack name of 80 characters is listed whole and one past 80 is still plain text", () => {
  const store = open();
  try {
    const fits = "p".repeat(80);
    const longer = "q".repeat(81);
    importPack(store, {
      name: fits,
      project: null,
      life: "work",
      confidential: false,
      files: [
        {
          path: "notes.md",
          fingerprint: "length-v1",
          items: [{ line: 1, kind: "note", text: "Length note" }],
        },
      ],
    });
    assert.throws(
      () =>
        importPack(store, {
          name: longer,
          project: null,
          life: "work",
          confidential: false,
          files: [
            {
              path: "notes.md",
              fingerprint: "length-long-v1",
              items: [{ line: 1, kind: "note", text: "Length note" }],
            },
          ],
        }),
      /1 to 80 characters/,
    );
    store.addSource({ kind: "pack", title: `${longer}/notes.md` });
    const names = listPacks(store).map((pack) => pack.name);
    assert.ok(names.includes(fits));
    assert.ok(names.includes(longer));
  } finally {
    store.close();
  }
});

test("a source title of exactly 500 characters is listed and one past it is refused", () => {
  const store = open();
  try {
    const longest = "t".repeat(500);
    store.addSource({ kind: "pack", title: longest });
    assert.equal(listPacks(store).some((pack) => pack.name === longest), true);

    assert.throws(
      () => store.addSource({ kind: "pack", title: "u".repeat(501) }),
      /CHECK constraint failed|constraint/i,
    );
    assert.equal(listPacks(store).length, 1);
  } finally {
    store.close();
  }
});

test("packs last imported at the same moment are ordered by name", () => {
  const fixed = "2026-02-02T02:02:02.000Z";
  const store = open(() => fixed);
  try {
    for (const name of ["Zebra", "Alpha", "Mango"]) {
      importPack(store, {
        name,
        project: null,
        life: "work",
        confidential: false,
        files: [
          {
            path: "notes.md",
            fingerprint: `${name}-v1`,
            items: [{ line: 1, kind: "note", text: `Note for ${name}` }],
          },
        ],
      });
    }
    assert.deepEqual(
      listPacks(store).map((pack) => pack.name),
      ["Alpha", "Mango", "Zebra"],
    );
  } finally {
    store.close();
  }
});

test("three hundred packs are all listed with their own counts newest first", () => {
  const store = open();
  try {
    store.db.exec("BEGIN");
    try {
      for (let i = 0; i < 300; i++) {
        const sourceId = store.addSource({
          kind: "pack",
          title: `Pack ${String(i).padStart(3, "0")}/notes.md`,
        });
        if (i % 2 === 0) {
          store.save({
            kind: "note",
            text: `Item ${i}`,
            origin: "said",
            sourceId,
            passage: "notes.md:1",
          });
        }
      }
      store.db.exec("COMMIT");
    } catch (error) {
      store.db.exec("ROLLBACK");
      throw error;
    }

    const packs = listPacks(store);
    assert.equal(packs.length, 300);
    assert.equal(new Set(packs.map((pack) => pack.name)).size, 300);
    assert.equal(packs.filter((pack) => pack.items === 1).length, 150);
    assert.deepEqual(
      packs.slice(0, 3).map((pack) => pack.name),
      ["Pack 299", "Pack 298", "Pack 297"],
    );
  } finally {
    store.close();
  }
});

test("repeated list calls give the same answer and leave the record unchanged", () => {
  const store = open();
  try {
    importPack(store, {
      name: "Repeat Pack",
      project: null,
      life: "work",
      confidential: false,
      files: [
        {
          path: "notes.md",
          fingerprint: "repeat-v1",
          items: [{ line: 1, kind: "note", text: "Repeat note" }],
        },
      ],
    });

    const first = listPacks(store);
    const second = listPacks(store);
    assert.deepEqual(second, first);

    first[0].name = "Changed";
    first[0].files = 99;
    assert.deepEqual(listPacks(store), second);

    const count = store.db.prepare("SELECT COUNT(*) AS n FROM sources").get() as {
      n: number;
    };
    assert.equal(Number(count.n), 1);
  } finally {
    store.close();
  }
});

test("files loaded in separate runs under the same pack name are summed", () => {
  const store = open();
  try {
    importPack(store, {
      name: "Shared Pack",
      project: null,
      life: "work",
      confidential: false,
      files: [
        {
          path: "one.md",
          fingerprint: "shared-one-v1",
          items: [{ line: 1, kind: "note", text: "First file" }],
        },
      ],
    });
    importPack(store, {
      name: "Shared Pack",
      project: null,
      life: "work",
      confidential: false,
      files: [
        {
          path: "two.md",
          fingerprint: "shared-two-v1",
          items: [
            { line: 1, kind: "fact", text: "Second file fact" },
            { line: 2, kind: "note", text: "Second file note" },
          ],
        },
      ],
    });

    const packs = listPacks(store);
    assert.equal(packs.length, 1);
    assert.equal(packs[0].name, "Shared Pack");
    assert.equal(packs[0].files, 2);
    assert.equal(packs[0].items, 3);
  } finally {
    store.close();
  }
});

test("re-importing the same file leaves its counts and import time unchanged", () => {
  const store = open();
  try {
    const pack = {
      name: "Again Pack",
      project: null,
      life: "work" as const,
      confidential: false,
      files: [
        {
          path: "notes.md",
          fingerprint: "again-v1",
          items: [{ line: 1, kind: "note", text: "Same note" }],
        },
      ],
    };
    importPack(store, pack);
    const before = listPacks(store);
    importPack(store, pack);
    assert.deepEqual(listPacks(store), before);
  } finally {
    store.close();
  }
});

// Fault: malformed rows gave NaN and undefined text, and a hostile getter could throw out of the list.
test("malformed and missing row fields give safe plain values while good packs stay listed", () => {
  const good = {
    name: "Good Pack",
    files: 2,
    items: 3,
    lastImported: "2026-01-02T00:00:00.000Z",
  };
  const hostile = {
    get name(): string {
      throw new Error("cannot read");
    },
  };
  const blocked = new Proxy(
    {},
    {
      get() {
        throw new Error("blocked");
      },
    },
  );
  const rows = [
    good,
    null,
    42,
    {},
    { name: 42, files: 1, items: 1, lastImported: "2026-01-03T00:00:00.000Z" },
    { name: "Partial Pack", files: "two", items: -1, lastImported: 7 },
    hostile,
    blocked,
  ];

  assert.deepEqual(listPacks(fakeStore(rows)), [
    { name: "Good Pack", files: 2, items: 3, lastImported: "2026-01-02T00:00:00.000Z" },
    { name: "Partial Pack", files: 0, items: 0, lastImported: "" },
  ]);
});

test("rows that are not a list give an empty pack list", () => {
  for (const rows of [null, undefined, 42, "rows", {}, { length: 1 }]) {
    assert.deepEqual(listPacks(fakeStore(rows)), []);
  }
});

// Fault: a wrong store or statement shape threw a raw TypeError instead of a plain error.
test("wrong record shapes are refused with a plain error", () => {
  const revoked = Proxy.revocable({}, {});
  revoked.revoke();
  const badStores: unknown[] = [
    null,
    undefined,
    42,
    true,
    "store",
    [],
    {},
    { db: null },
    { db: {} },
    { db: { prepare: 42 } },
    new String("store"),
    () => store,
    revoked.proxy,
    {
      get db(): never {
        throw new Error("cannot read");
      },
    },
  ];
  for (const bad of badStores) {
    assert.throws(
      () => listPacks(bad as RecordStore),
      (error: unknown) =>
        error instanceof Error && error.message === "the record is not available",
    );
  }

  const badStatement = { db: { prepare: () => ({}) } } as unknown as RecordStore;
  assert.throws(
    () => listPacks(badStatement),
    (error: unknown) =>
      error instanceof Error && error.message === "the record is not available",
  );
});

test("a closed record and an unmigrated record give plain errors", () => {
  const store = open();
  store.close();
  assert.throws(
    () => listPacks(store),
    (error: unknown) => error instanceof Error && !(error instanceof TypeError),
  );

  const db = new DatabaseSync(":memory:");
  try {
    assert.throws(
      () => listPacks({ db } as unknown as RecordStore),
      (error: unknown) => error instanceof Error && /no such table/.test(error.message),
    );
  } finally {
    db.close();
  }
});
