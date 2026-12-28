// T87-03: a second reader on loading a pack into the record: break paths, sizes,
// repeats and failures halfway through.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RecordStore } from "../src/record/record.ts";
import { importPack } from "../src/packs/import.ts";
import type { Pack, PackFile, PackFileItem } from "../src/packs/import.ts";
import { readPack } from "../src/packs/read-pack.ts";
import { runPackCli } from "../src/packs/cli.ts";

type TestContext = { after: (fn: () => void) => void };

function makeDir(t: TestContext, prefix = "agnti-import-second-"): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function openRecord(t: TestContext): RecordStore {
  const dir = makeDir(t, "agnti-import-second-record-");
  const store = new RecordStore({
    path: join(dir, "record.sqlite"),
    now: () => "2026-12-27T09:00:00.000Z",
  });
  t.after(() => {
    try {
      store.close();
    } catch {
      // A test may have closed it already.
    }
  });
  return store;
}

function writeManifest(dir: string, files: { path: string; kind: string }[]): void {
  writeFileSync(
    join(dir, "pack.json"),
    JSON.stringify({
      packVersion: 1,
      name: "Second Reader Pack",
      life: "personal",
      confidential: false,
      files,
    }),
  );
}

function count(store: RecordStore, table: "projects" | "sources" | "records"): number {
  return Number((store.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n);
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
    name: "Second Reader Pack",
    project: null,
    life: "personal",
    confidential: false,
    files: [file()],
    ...overrides,
  };
}

function plainRefusal(error: unknown): boolean {
  return error instanceof Error && !(error instanceof TypeError);
}

test("escaping paths by absolute path, .., backslash, drive letter and null are refused when read", (t) => {
  const base = makeDir(t);
  const outside = join(base, "outside.md");
  writeFileSync(outside, "- Outside item\n");

  const cases: { name: string; path: string; setup?: (dir: string) => void }[] = [
    { name: "absolute", path: outside },
    { name: "dotdot", path: "../outside.md", setup: (dir) => mkdirSync(join(dir, "sub")) },
    { name: "nested dotdot", path: "sub/../../outside.md" },
    { name: "backslash", path: "..\\outside.md" },
    { name: "drive letter", path: "C:/outside.md" },
    { name: "null", path: `a${String.fromCharCode(0)}b.md` },
  ];

  for (const one of cases) {
    const dir = join(base, one.name.replaceAll(" ", "-"));
    mkdirSync(dir);
    one.setup?.(dir);
    writeFileSync(join(dir, "notes.md"), "- Inside item\n");
    writeManifest(dir, [{ path: one.path, kind: "note" }]);
    assert.throws(() => readPack(dir), plainRefusal, one.name);
  }
});

// Flagged: readPack resolves paths and checks only containment, so a manifest path that starts with "/", contains ".." or a backslash, or starts with a drive letter is accepted when it names a file inside the pack.
test("paths with an absolute form, .., a backslash or a drive letter are refused even inside the pack", { skip: "Flagged: readPack resolves paths and checks only containment, so a manifest path that starts with \"/\", contains \"..\" or a backslash, or starts with a drive letter is accepted when it names a file inside the pack." }, (t) => {
  const base = makeDir(t);

  const make = (
    label: string,
    openPath: (dir: string) => string,
    path: (dir: string) => string,
    setup?: (dir: string) => void,
  ) => {
    const dir = join(base, label);
    mkdirSync(dir);
    const file = join(dir, openPath(dir));
    mkdirSync(join(file, ".."), { recursive: true });
    writeFileSync(file, "- Inside item\n");
    setup?.(dir);
    writeManifest(dir, [{ path: path(dir), kind: "note" }]);
    assert.throws(() => readPack(dir), plainRefusal, label);
  };

  make("absolute-inside", () => "notes.md", (dir) => join(realpathSync(dir), "notes.md"));
  make(
    "dotdot-inside",
    () => "notes.md",
    () => "sub/../notes.md",
    (dir) => mkdirSync(join(dir, "sub")),
  );
  make("backslash-inside", () => "a\\b.md", () => "a\\b.md");
  make("drive-inside", () => "C:/evil.md", () => "C:/evil.md");
});

test("a file link inside the pack that points outside is refused when read", (t) => {
  const base = makeDir(t);
  const dir = join(base, "pack");
  mkdirSync(dir);
  const outside = join(base, "outside.md");
  writeFileSync(outside, "- Outside item\n");
  symlinkSync(outside, join(dir, "link.md"));
  writeManifest(dir, [{ path: "link.md", kind: "note" }]);

  assert.throws(() => readPack(dir), /symbolic link/);
});

test("a folder link inside the pack that points outside is refused when read", (t) => {
  const base = makeDir(t);
  const dir = join(base, "pack");
  const outsideDir = join(base, "outside");
  mkdirSync(dir);
  mkdirSync(outsideDir);
  writeFileSync(join(outsideDir, "notes.md"), "- Outside item\n");
  symlinkSync(outsideDir, join(dir, "linkdir"), "dir");
  writeManifest(dir, [{ path: "linkdir/notes.md", kind: "note" }]);

  assert.throws(() => readPack(dir), plainRefusal);
  assert.throws(() => readPack(dir), /outside/);
});

test("a folder named with a .md ending is refused as not a regular file", (t) => {
  const dir = makeDir(t);
  mkdirSync(join(dir, "looks-like.md"));
  writeManifest(dir, [{ path: "looks-like.md", kind: "note" }]);

  assert.throws(() => readPack(dir), /not a regular file: looks-like\.md/);
});

// Flagged: readPack keeps duplicates by raw path string, so notes.md and ./notes.md list the same file twice and both are read.
test("the same file listed twice under two spellings is refused when read", { skip: "Flagged: readPack keeps duplicates by raw path string, so notes.md and ./notes.md list the same file twice and both are read." }, (t) => {
  const dir = makeDir(t);
  writeFileSync(join(dir, "notes.md"), "- One item\n");
  writeManifest(dir, [
    { path: "notes.md", kind: "note" },
    { path: "./notes.md", kind: "note" },
  ]);

  assert.throws(() => readPack(dir), plainRefusal);
});

test("20,000 items in one file are all read and all imported", (t) => {
  const dir = makeDir(t);
  const lines: string[] = [];
  for (let i = 1; i <= 20_000; i++) lines.push(`- Item number ${i}`);
  writeFileSync(join(dir, "many.md"), `${lines.join("\n")}\n`);
  writeManifest(dir, [{ path: "many.md", kind: "note" }]);

  const read = readPack(dir);
  assert.equal(read.files.length, 1);
  assert.equal(read.files[0].items.length, 20_000);
  assert.deepEqual(read.files[0].items[0], {
    file: "many.md",
    line: 1,
    kind: "note",
    text: "Item number 1",
  });
  assert.deepEqual(read.files[0].items[19_999], {
    file: "many.md",
    line: 20_000,
    kind: "note",
    text: "Item number 20000",
  });

  const store = openRecord(t);
  assert.deepEqual(importPack(store, read), { files: 1, items: 20_000, skipped: 0 });
  assert.equal(count(store, "records"), 20_000);
  assert.equal(count(store, "sources"), 1);
  const row = store.db.prepare("SELECT text, passage FROM records WHERE id = 20000").get() as {
    text: string;
    passage: string;
  };
  assert.deepEqual({ ...row }, { text: "Item number 20000", passage: "many.md:20000" });
});

// Flagged: readPack reads pack.json whole with no size limit, so a 10 MB manifest is parsed and accepted.
test("a pack.json of 10 MB is refused plainly when read", { skip: "Flagged: readPack reads pack.json whole with no size limit, so a 10 MB manifest is parsed and accepted." }, (t) => {
  const dir = makeDir(t);
  writeFileSync(join(dir, "notes.md"), "- One item\n");
  const manifest = JSON.stringify({
    packVersion: 1,
    name: "Large Manifest",
    project: null,
    life: "personal",
    confidential: false,
    files: [{ path: "notes.md", kind: "note" }],
  });
  const size = 10 * 1024 * 1024;
  writeFileSync(join(dir, "pack.json"), manifest + " ".repeat(size - manifest.length));

  assert.throws(() => readPack(dir), plainRefusal);
});

test("loading the same pack folder twice writes no doubles", (t) => {
  const dir = makeDir(t);
  writeFileSync(join(dir, "notes.md"), "- One item\n- Two item\n");
  writeFileSync(join(dir, "todo.md"), "- A promise\n");
  writeManifest(dir, [
    { path: "notes.md", kind: "note" },
    { path: "todo.md", kind: "commitment" },
  ]);

  const store = openRecord(t);
  const first = readPack(dir);
  assert.deepEqual(importPack(store, first), { files: 2, items: 3, skipped: 0 });
  const second = readPack(dir);
  assert.deepEqual(importPack(store, second), { files: 0, items: 0, skipped: 2 });
  assert.equal(count(store, "projects"), 0);
  assert.equal(count(store, "sources"), 2);
  assert.equal(count(store, "records"), 3);
});

test("changing one file on disk loads only that file and keeps the earlier source and items", (t) => {
  const dir = makeDir(t);
  writeFileSync(join(dir, "notes.md"), "- Old cedar item\n");
  writeFileSync(join(dir, "todo.md"), "- Unchanged promise\n");
  writeManifest(dir, [
    { path: "notes.md", kind: "note" },
    { path: "todo.md", kind: "commitment" },
  ]);

  const store = openRecord(t);
  assert.deepEqual(importPack(store, readPack(dir)), { files: 2, items: 2, skipped: 0 });

  writeFileSync(join(dir, "notes.md"), "- New larch item\n- Another larch item\n");
  assert.deepEqual(importPack(store, readPack(dir)), { files: 1, items: 2, skipped: 1 });
  assert.equal(count(store, "sources"), 3);
  assert.equal(count(store, "records"), 4);
  assert.equal(store.search("larch").length, 2);
  assert.equal(store.search("unchanged promise").length, 1);
  assert.equal(store.search("cedar").length, 1);
  assert.equal(store.search("cedar")[0].item.source.title, "Second Reader Pack/notes.md");
});

test("a third file that cannot be read stops the load and writes no record", (t) => {
  const base = makeDir(t);
  const packDir = join(base, "pack");
  const dataDir = join(base, "data");
  mkdirSync(packDir);
  for (const name of ["one.md", "two.md", "three.md"]) {
    writeFileSync(join(packDir, name), `- ${name} item\n`);
  }
  const third = join(packDir, "three.md");
  chmodSync(third, 0o000);
  t.after(() => {
    try {
      chmodSync(third, 0o600);
    } catch {
      // The folder may already be gone.
    }
  });
  writeManifest(packDir, [
    { path: "one.md", kind: "note" },
    { path: "two.md", kind: "note" },
    { path: "three.md", kind: "note" },
  ]);

  assert.throws(
    () => runPackCli(packDir, dataDir),
    /refused: pack file cannot be read/,
  );
  assert.equal(existsSync(join(dataDir, "record.sqlite")), false);
  assert.equal(existsSync(dataDir), false);
});

test("a failure while saving the third file rolls back the first two and keeps the existing record", (t) => {
  const store = openRecord(t);
  const existingProject = store.addProject("Existing Project", "work");
  const existingSource = store.addSource({
    kind: "pack",
    title: "Existing Pack/notes.md",
    content: "existing-fingerprint",
  });
  store.save({
    kind: "fact",
    text: "The existing item stays.",
    origin: "said",
    sourceId: existingSource,
    projectId: existingProject,
  });

  const task = pack({
    name: "Third File Pack",
    project: "New Project",
    files: [
      file({
        path: "one.md",
        fingerprint: "fp-one",
        items: [item({ text: "First file item." })],
      }),
      file({
        path: "two.md",
        fingerprint: "fp-two",
        items: [item({ text: "Second file item." })],
      }),
      file({
        path: "three.md",
        fingerprint: "fp-three",
        items: [item({ text: "Third file item." })],
      }),
    ],
  });

  const originalAddSource = store.addSource.bind(store);
  let added = 0;
  store.addSource = (input) => {
    added++;
    if (added === 3) throw new Error("the third file cannot be saved");
    return originalAddSource(input);
  };
  try {
    assert.throws(() => importPack(store, task), /could not be saved to the record/);
  } finally {
    store.addSource = originalAddSource;
  }

  assert.equal(added, 3);
  assert.equal(count(store, "projects"), 1);
  assert.equal(count(store, "sources"), 1);
  assert.equal(count(store, "records"), 1);
  assert.deepEqual(store.listProjects(), [
    { id: existingProject, name: "Existing Project", life: "work" },
  ]);
  assert.equal(store.search("First").length, 0);
  assert.equal(store.search("Second").length, 0);
  assert.equal(store.search("Third").length, 0);
  assert.equal(store.search("existing item stays").length, 1);

  assert.deepEqual(importPack(store, task), { files: 3, items: 3, skipped: 0 });
  assert.equal(count(store, "projects"), 2);
  assert.equal(count(store, "sources"), 4);
  assert.equal(count(store, "records"), 4);
});

test("every item of a confidential pack is confidential in the record", (t) => {
  const store = openRecord(t);
  assert.deepEqual(
    importPack(
      store,
      pack({
        name: "Private Pack",
        project: "Private Project",
        confidential: true,
        files: [
          file({
            path: "facts.md",
            fingerprint: "fp-facts",
            items: [item({ kind: "fact", text: "Alpha secret fact." })],
          }),
          file({
            path: "decisions.md",
            fingerprint: "fp-decisions",
            items: [
              item({ line: 2, kind: "decision", text: "Beta secret decision." }),
              item({ line: 4, kind: "commitment", text: "Gamma secret promise." }),
            ],
          }),
        ],
      }),
    ),
    { files: 2, items: 3, skipped: 0 },
  );

  const row = store.db
    .prepare("SELECT COUNT(*) AS total, SUM(confidential) AS hidden FROM records")
    .get() as { total: number; hidden: number };
  assert.deepEqual({ ...row }, { total: 3, hidden: 3 });
  for (const word of ["Alpha", "Beta", "Gamma"]) {
    assert.equal(store.search(`${word} secret`).length, 0);
    const hits = store.search(`${word} secret`, { includeConfidential: true });
    assert.equal(hits.length, 1);
    assert.equal(hits[0].item.confidential, true);
  }

  const project = store.listProjects().find((entry) => entry.name === "Private Project")!;
  const visible = store.listProjectItems(project.id);
  assert.equal(visible.length, 0);
  const all = store.listProjectItems(project.id, { includeConfidential: true });
  assert.equal(all.length, 3);
  assert.ok(all.every((entry) => entry.confidential));
  const summary = store.getProject(project.id)!;
  assert.equal(summary.total, 0);
});
