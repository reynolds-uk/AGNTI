import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, truncateSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RecordStore } from "../src/record/record.ts";
import { importPack } from "../src/packs/import.ts";
import { readPack } from "../src/packs/read-pack.ts";
import type { Pack, PackFile, PackFileItem } from "../src/packs/import.ts";

function openRecord(t: { after: (fn: () => void) => void }): RecordStore {
  const dir = mkdtempSync(join(tmpdir(), "agnti-import-edges-"));
  const store = new RecordStore({ path: join(dir, "record.sqlite") });
  t.after(() => {
    try {
      store.close();
    } catch {
      // Some tests close the record themselves.
    }
    rmSync(dir, { recursive: true, force: true });
  });
  return store;
}

function makeDir(t: { after: (fn: () => void) => void }): string {
  const dir = mkdtempSync(join(tmpdir(), "agnti-import-pack-dir-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function item(overrides: Partial<PackFileItem> = {}): PackFileItem {
  return { line: 1, kind: "note", text: "A plain item.", ...overrides };
}

function file(overrides: Partial<PackFile> = {}): PackFile {
  return {
    path: "notes.md",
    fingerprint: "fingerprint-notes-v1",
    items: [item()],
    ...overrides,
  };
}

function pack(overrides: Partial<Pack> = {}): Pack {
  return {
    name: "Edge Pack",
    project: null,
    life: "personal",
    confidential: false,
    files: [file()],
    ...overrides,
  };
}

function count(store: RecordStore, table: "projects" | "sources" | "records"): number {
  return Number(
    (store.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n,
  );
}

function plainError(pattern: RegExp): (error: unknown) => boolean {
  return (error) => {
    if (!(error instanceof Error) || error instanceof TypeError) return false;
    return pattern.test(error.message);
  };
}

// Fault: a null, empty or non-object pack threw a TypeError instead of a plain error.
test("empty input and non-object packs are refused with a plain error and write nothing", (t) => {
  const store = openRecord(t);
  const cases: [unknown, RegExp][] = [
    [null, /pack must be an object/],
    [undefined, /pack must be an object/],
    ["a pack", /pack must be an object/],
    [42, /pack must be an object/],
    [[], /pack must be an object/],
    [{}, /pack name must be text/],
    [{ toString: () => "a pack" }, /pack name must be text/],
    [
      { name: "Empty", project: null, life: "work", confidential: false, files: [] },
      /1 to 500 files/,
    ],
  ];
  for (const [value, expected] of cases) {
    assert.throws(() => importPack(store, value as Pack), plainError(expected));
  }
  assert.equal(count(store, "projects"), 0);
  assert.equal(count(store, "sources"), 0);
  assert.equal(count(store, "records"), 0);
});

test("a pack missing any required field is refused plainly and writes nothing", (t) => {
  const store = openRecord(t);
  const withMissingTop = (key: keyof Pack): unknown => {
    const value = { ...pack() } as Record<string, unknown>;
    delete value[key];
    return value;
  };
  for (const key of ["name", "project", "life", "confidential", "files"] as const) {
    assert.throws(
      () => importPack(store, withMissingTop(key) as Pack),
      plainError(/pack /),
    );
  }

  const missingFileField = (key: keyof PackFile): Pack => {
    const one = { ...file() } as Record<string, unknown>;
    delete one[key];
    return pack({ files: [one as unknown as PackFile] });
  };
  for (const key of ["path", "fingerprint", "items"] as const) {
    assert.throws(() => importPack(store, missingFileField(key)), plainError(/file 1/));
  }

  const missingItemField = (key: keyof PackFileItem): Pack => {
    const one = { ...item() } as Record<string, unknown>;
    delete one[key];
    return pack({ files: [file({ items: [one as unknown as PackFileItem] })] });
  };
  for (const key of ["line", "kind", "text"] as const) {
    assert.throws(() => importPack(store, missingItemField(key)), plainError(/item 1/));
  }

  assert.equal(count(store, "projects"), 0);
  assert.equal(count(store, "sources"), 0);
  assert.equal(count(store, "records"), 0);
});

// Fault: wrong field types and shapes threw TypeErrors or reached the database as raw errors.
test("wrong types and wrong shapes at every level are refused plainly", (t) => {
  const store = openRecord(t);
  const badPacks: [unknown, RegExp][] = [
    [pack({ name: 42 as unknown as string }), /pack name must be text/],
    [pack({ name: "   " }), /pack name must be 1 to 80 characters/],
    [pack({ project: 7 as unknown as string }), /pack project must be text or null/],
    [pack({ project: "   " }), /pack project must be 1 to 80 characters/],
    [pack({ life: "school" as unknown as Pack["life"] }), /life must be "work" or "personal"/],
    [pack({ confidential: "true" as unknown as boolean }), /confidential must be true or false/],
    [pack({ files: {} as unknown as PackFile[] }), /pack files must be a list/],
    [pack({ files: [null as unknown as PackFile] }), /file 1 must be an object/],
    [pack({ files: [[] as unknown as PackFile] }), /file 1 must be an object/],
    [pack({ files: [file({ path: 3 as unknown as string })] }), /path must be text/],
    [pack({ files: [file({ fingerprint: 3 as unknown as string })] }), /fingerprint must be text/],
    [pack({ files: [file({ items: {} as unknown as PackFileItem[] })] }), /items must be a list/],
    [pack({ files: [file({ items: [null as unknown as PackFileItem] })] }), /item 1 must be an object/],
    [pack({ files: [file({ items: [[] as unknown as PackFileItem] })] }), /item 1 must be an object/],
    [pack({ files: [file({ items: [item({ kind: 3 as unknown as string })] })] }), /kind must be text/],
    [pack({ files: [file({ items: [item({ text: 3 as unknown as string })] })] }), /text must be text/],
  ];
  for (const [value, expected] of badPacks) {
    assert.throws(() => importPack(store, value as Pack), plainError(expected));
  }
  assert.equal(count(store, "projects"), 0);
  assert.equal(count(store, "sources"), 0);
  assert.equal(count(store, "records"), 0);
});

test("a pack name and project of 80 characters are accepted and one past is refused", (t) => {
  const store = openRecord(t);
  const longName = "n".repeat(80);
  const first = importPack(store, pack({ name: longName }));
  assert.deepEqual(first, { files: 1, items: 1, skipped: 0 });
  assert.equal(store.get(1)?.source.title, `${longName}/notes.md`);

  assert.throws(
    () => importPack(store, pack({ name: "n".repeat(81), files: [file({ path: "other.md" })] })),
    plainError(/pack name must be 1 to 80 characters/),
  );

  const longProject = "p".repeat(80);
  const second = importPack(
    store,
    pack({
      name: "Project Pack",
      project: longProject,
      files: [file({ path: "project.md", fingerprint: "fp-project" })],
    }),
  );
  assert.deepEqual(second, { files: 1, items: 1, skipped: 0 });
  assert.ok(store.listProjects().some((project) => project.name === longProject));

  assert.throws(
    () =>
      importPack(
        store,
        pack({
          name: "Long Project",
          project: "p".repeat(81),
          files: [file({ path: "long.md", fingerprint: "fp-long-project" })],
        }),
      ),
    plainError(/pack project must be 1 to 80 characters/),
  );
  assert.equal(count(store, "projects"), 1);
  assert.equal(count(store, "records"), 2);
});

test("a pack with 500 files is imported and one with 501 files is refused", (t) => {
  const store = openRecord(t);
  const many = (n: number): Pack =>
    pack({
      files: Array.from({ length: n }, (_, i) =>
        file({
          path: `file-${i}.md`,
          fingerprint: `fp-${i}`,
          items: [item({ line: i + 1, text: `Item ${i}` })],
        }),
      ),
    });

  assert.deepEqual(importPack(store, many(500)), { files: 500, items: 500, skipped: 0 });
  assert.equal(count(store, "sources"), 500);
  assert.equal(count(store, "records"), 500);

  assert.throws(() => importPack(store, many(501)), plainError(/1 to 500 files/));
  assert.equal(count(store, "sources"), 500);
  assert.equal(count(store, "records"), 500);
});

test("item text of 20,000 characters is saved whole and one past is refused", (t) => {
  const store = openRecord(t);
  const longest = "w".repeat(20_000);
  const result = importPack(
    store,
    pack({ files: [file({ items: [item({ text: longest })] })] }),
  );
  assert.deepEqual(result, { files: 1, items: 1, skipped: 0 });
  assert.equal(store.get(1)?.text, longest);
  assert.equal(store.get(1)?.text.length, 20_000);

  assert.throws(
    () =>
      importPack(
        store,
        pack({
          files: [
            file({
              path: "too-long.md",
              fingerprint: "fp-too-long",
              items: [item({ text: "w".repeat(20_001) })],
            }),
          ],
        }),
      ),
    plainError(/at most 20000 characters/),
  );
  assert.equal(count(store, "records"), 1);
});

test("a file path of 200 characters is accepted and one past is refused", (t) => {
  const store = openRecord(t);
  const longest = `${"a".repeat(197)}.md`;
  assert.equal(longest.length, 200);
  assert.deepEqual(
    importPack(store, pack({ files: [file({ path: longest })] })),
    { files: 1, items: 1, skipped: 0 },
  );

  assert.throws(
    () =>
      importPack(
        store,
        pack({
          files: [file({ path: `${"a".repeat(198)}.md`, fingerprint: "fp-long-path" })],
        }),
      ),
    plainError(/at most 200 characters/),
  );
  assert.equal(count(store, "sources"), 1);
});

test("file paths that are empty, absolute, escaping or not markdown are refused", (t) => {
  const store = openRecord(t);
  const badPaths = [
    ["", /path must not be empty/],
    ["   ", /path must not be empty/],
    ["/abs.md", /must not start with/],
    ["a\\b.md", /must not contain/],
    ["../outside.md", /must not contain "\.\."/],
    ["notes.txt", /must end with "\.md"/],
  ] as [string, RegExp][];
  for (const [path, expected] of badPaths) {
    assert.throws(
      () => importPack(store, pack({ files: [file({ path })] })),
      plainError(expected),
    );
  }
  assert.throws(
    () =>
      importPack(
        store,
        pack({
          files: [
            file({ path: "same.md", fingerprint: "fp-one" }),
            file({ path: "same.md", fingerprint: "fp-two" }),
          ],
        }),
      ),
    plainError(/appears more than once/),
  );
  assert.equal(count(store, "sources"), 0);
});

// Fault: bad line numbers and fingerprints were passed on to SQLite instead of refused plainly.
test("line numbers must be whole numbers of 1 or more and fingerprints must be text", (t) => {
  const store = openRecord(t);
  for (const line of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, "1"]) {
    assert.throws(
      () =>
        importPack(
          store,
          pack({ files: [file({ items: [item({ line: line as unknown as number })] })] }),
        ),
      plainError(/line must be a whole number of 1 or more/),
    );
  }
  for (const fingerprint of [42, null, undefined, ""]) {
    assert.throws(
      () =>
        importPack(
          store,
          pack({ files: [file({ fingerprint: fingerprint as unknown as string })] }),
        ),
      plainError(/fingerprint/),
    );
  }
  assert.equal(count(store, "records"), 0);
});

test("a file with zero items still becomes a source and is skipped on the second import", (t) => {
  const store = openRecord(t);
  const empty = pack({ files: [file({ items: [] })] });
  assert.deepEqual(importPack(store, empty), { files: 1, items: 0, skipped: 0 });
  assert.equal(count(store, "sources"), 1);
  assert.equal(count(store, "records"), 0);
  assert.deepEqual(importPack(store, empty), { files: 0, items: 0, skipped: 1 });
  assert.equal(count(store, "sources"), 1);
});

test("quotes, emoji and non-English letters in names, paths and text are kept exactly", (t) => {
  const store = openRecord(t);
  const name = 'Équipe "North" 🚀';
  const project = "日本 project — Привет";
  const path = "notes-café-日本語.md";
  const text = 'He said "café" — 日本語 Привет 🙂 and it\'s fine';
  const result = importPack(
    store,
    pack({
      name,
      project,
      life: "work",
      files: [file({ path, fingerprint: "fp-é-🚀", items: [item({ text })] })],
    }),
  );
  assert.deepEqual(result, { files: 1, items: 1, skipped: 0 });
  const hits = store.search("café");
  assert.equal(hits.length, 1);
  assert.equal(hits[0].item.text, text);
  assert.equal(hits[0].item.source.title, `${name}/${path}`);
  assert.equal(hits[0].item.passage, `${path}:1`);
  assert.ok(store.listProjects().some((entry) => entry.name === project));
});

test("names such as toString and __proto__ as keys stay plain and pollute nothing", (t) => {
  const store = openRecord(t);
  const first = importPack(
    store,
    pack({
      name: "__proto__",
      project: "toString",
      files: [
        file({
          path: "constructor.md",
          fingerprint: "__proto__",
          items: [item({ kind: "toString", text: "toString __proto__ constructor" })],
        }),
      ],
    }),
  );
  assert.deepEqual(first, { files: 1, items: 1, skipped: 0 });
  const second = importPack(
    store,
    pack({
      name: "toString",
      project: "__proto__",
      files: [
        file({
          path: "__proto__.md",
          fingerprint: "toString",
          items: [item({ text: "A safe second item." })],
        }),
      ],
    }),
  );
  assert.deepEqual(second, { files: 1, items: 1, skipped: 0 });

  assert.deepEqual(
    store.listProjects().map((project) => project.name).sort(),
    ["__proto__", "toString"],
  );
  const hit = store.search("toString __proto__ constructor")[0];
  assert.equal(hit.item.text, "toString __proto__ constructor");
  assert.equal(hit.item.source.title, "__proto__/constructor.md");
  assert.equal(hit.item.kind, "note");
  assert.equal(({} as Record<string, unknown>).polluted, undefined);
  assert.equal(Object.getPrototypeOf({}), Object.prototype);
});

test("an unknown kind becomes a note while an empty kind is refused plainly", (t) => {
  const store = openRecord(t);
  const result = importPack(
    store,
    pack({ files: [file({ items: [item({ kind: "wish" })] })] }),
  );
  assert.deepEqual(result, { files: 1, items: 1, skipped: 0 });
  assert.equal(store.get(1)?.kind, "note");

  for (const kind of ["", "   "]) {
    assert.throws(
      () =>
        importPack(
          store,
          pack({
            files: [
              file({
                path: "bad-kind.md",
                fingerprint: "fp-bad-kind",
                items: [item({ kind })],
              }),
            ],
          }),
        ),
      plainError(/kind must not be empty/),
    );
  }
  assert.equal(count(store, "records"), 1);
});

test("the same pack imported twice writes no doubles and gives the same counts again", (t) => {
  const store = openRecord(t);
  const task = pack({
    name: "Garden Room",
    project: "Garden Room",
    files: [
      file({
        path: "notes.md",
        fingerprint: "fp-notes",
        items: [
          item({ line: 2, kind: "decision", text: "Use cedar cladding." }),
          item({ line: 5, kind: "fact", text: "The room faces south." }),
        ],
      }),
      file({
        path: "todo.md",
        fingerprint: "fp-todo",
        items: [item({ kind: "commitment", text: "Order the cladding." })],
      }),
    ],
  });

  assert.deepEqual(importPack(store, task), { files: 2, items: 3, skipped: 0 });
  assert.deepEqual(importPack(store, task), { files: 0, items: 0, skipped: 2 });
  assert.deepEqual(importPack(store, task), { files: 0, items: 0, skipped: 2 });
  assert.equal(count(store, "projects"), 1);
  assert.equal(count(store, "sources"), 2);
  assert.equal(count(store, "records"), 3);
});

test("repeated calls with the same bad pack give the same plain error and change nothing", (t) => {
  const store = openRecord(t);
  const bad = pack({ name: "x".repeat(81) });
  const first = (() => {
    try {
      importPack(store, bad);
    } catch (error) {
      return error;
    }
    return null;
  })();
  const second = (() => {
    try {
      importPack(store, bad);
    } catch (error) {
      return error;
    }
    return null;
  })();
  assert.ok(first instanceof Error && !(first instanceof TypeError));
  assert.ok(second instanceof Error && !(second instanceof TypeError));
  assert.equal(first.message, second.message);
  assert.equal(count(store, "sources"), 0);
  assert.equal(count(store, "records"), 0);
});

test("a pack with a broken pack.json is refused when read", (t) => {
  const dir = makeDir(t);
  writeFileSync(join(dir, "pack.json"), "{ not json");
  assert.throws(() => readPack(dir), plainError(/pack\.json is not valid JSON/));
});

test("a pack with no pack.json is refused when read", (t) => {
  const dir = makeDir(t);
  assert.throws(() => readPack(dir), plainError(/no readable pack\.json/));
});

test("a pack whose pack.json is 50 MB is refused plainly", (t) => {
  const dir = makeDir(t);
  const manifest = join(dir, "pack.json");
  writeFileSync(manifest, "");
  truncateSync(manifest, 50 * 1024 * 1024);
  assert.throws(() => readPack(dir), plainError(/pack\.json is not valid JSON/));
});

test("a path inside the pack that points outside it is refused when read", (t) => {
  const root = makeDir(t);
  const dir = join(root, "pack");
  mkdirSync(dir);
  writeFileSync(join(root, "outside.md"), "- Outside item\n");
  writeFileSync(
    join(dir, "pack.json"),
    JSON.stringify({
      name: "Escaping Pack",
      project: null,
      life: "personal",
      confidential: false,
      files: [{ path: "../outside.md", kind: "note" }],
    }),
  );
  assert.throws(() => readPack(dir), plainError(/outside/));
});

test("an import stopped halfway leaves none of the pack in the record", (t) => {
  const store = openRecord(t);
  const task = pack({
    name: "Halfway Pack",
    project: "Halfway Project",
    files: [
      file({
        path: "first.md",
        fingerprint: "fp-first",
        items: [item({ text: "The first file is saved." })],
      }),
      file({
        path: "second.md",
        fingerprint: "fp-second",
        items: [item({ text: "The second file stops." })],
      }),
    ],
  });

  const originalSave = store.save.bind(store);
  let saves = 0;
  store.save = (input) => {
    saves++;
    if (saves === 2) throw new Error("the record stopped halfway");
    return originalSave(input);
  };
  try {
    assert.throws(
      () => importPack(store, task),
      plainError(/could not be saved to the record/),
    );
  } finally {
    store.save = originalSave;
  }
  assert.equal(saves, 2);
  assert.equal(count(store, "projects"), 0);
  assert.equal(count(store, "sources"), 0);
  assert.equal(count(store, "records"), 0);
  assert.equal(store.search("first file is saved").length, 0);

  assert.deepEqual(importPack(store, task), { files: 2, items: 2, skipped: 0 });
});

// Fault: a missing, wrong or closed record threw a TypeError or raw database error.
test("a missing, wrong or closed record gives a plain error and never a TypeError", (t) => {
  const store = openRecord(t);
  const revoked = Proxy.revocable({}, {});
  revoked.revoke();
  const badStores: unknown[] = [
    null,
    undefined,
    42,
    "record",
    {},
    { db: null },
    { db: {} },
    { db: { exec() {}, prepare() {} } },
    revoked.proxy,
  ];
  for (const bad of badStores) {
    assert.throws(
      () => importPack(bad as RecordStore, pack()),
      plainError(/record is not available/),
    );
  }

  const dir = mkdtempSync(join(tmpdir(), "agnti-import-closed-"));
  try {
    const closed = new RecordStore({ path: join(dir, "record.sqlite") });
    closed.close();
    assert.throws(() => importPack(closed, pack()), plainError(/could not be saved to the record/));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  assert.equal(count(store, "records"), 0);
});
