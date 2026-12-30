import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { RecordStore } from "../src/index.ts";
import { exportAll, plainDate, safeFileStem } from "../src/record/export-all.ts";

// The days and hours below are those of London, wherever this runs.
process.env.TZ = "Europe/London";

const EXPORT_URL = new URL("../src/record/export-all.ts", import.meta.url).href;

function clock() {
  let t = Date.parse("2026-12-15T09:00:00Z");
  return () => new Date((t += 60_000)).toISOString();
}

function tempRoot(t: { after: (fn: () => void) => void }): string {
  const root = mkdtempSync(join(tmpdir(), "agnti-export-all-edges-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

function makeStore(root: string): { data: string; store: RecordStore } {
  const data = join(root, "data");
  mkdirSync(data, { recursive: true });
  return {
    data,
    store: new RecordStore({ path: join(data, "record.sqlite"), now: clock() }),
  };
}

function readJson(file: string): {
  format: number;
  schema: number;
  items: Record<string, unknown>[];
} {
  return JSON.parse(readFileSync(file, "utf8")) as {
    format: number;
    schema: number;
    items: Record<string, unknown>[];
  };
}

function tree(dir: string, prefix = ""): Record<string, string> {
  const out = Object.create(null) as Record<string, string>;
  const entries = readdirSync(dir, { withFileTypes: true })
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  for (const entry of entries) {
    const rel = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
    if (entry.isDirectory()) {
      Object.assign(out, tree(join(dir, entry.name), rel));
    } else {
      out[rel] = readFileSync(join(dir, entry.name), "utf8");
    }
  }
  return out;
}

function projectPages(out: string): string[] {
  return readdirSync(out)
    .filter((name) => name.endsWith(".md") && name !== "no-project.md")
    .sort();
}

test("an empty record exports a loose page and an empty record.json", (t) => {
  const root = tempRoot(t);
  const { data, store } = makeStore(root);
  const schema = store.schemaVersion();
  store.close();
  const out = join(root, "out");
  const db = new DatabaseSync(join(data, "record.sqlite"), { readOnly: true });
  let result;
  try {
    result = exportAll(db, out);
  } finally {
    db.close();
  }
  assert.equal(result.folder, out);
  assert.deepEqual(result.files, ["no-project.md", "record.json", "settings.json"]);
  assert.equal(result.items, 0);
  assert.equal(result.confidentialLeftOut, 0);
  assert.equal(result.format, 1);
  assert.equal(result.schema, schema);
  assert.equal(
    readFileSync(join(out, "no-project.md"), "utf8"),
    "# No project\n\nItems: 0\n\nNo items without a project.\n",
  );
  assert.deepEqual(readJson(join(out, "record.json")), { format: 1, schema, items: [] });
  assert.equal(statSync(join(out, "no-project.md")).mode & 0o777, 0o600);
  assert.equal(statSync(join(out, "record.json")).mode & 0o777, 0o600);
});

test("the largest allowed project name, source title, text and passage export whole and one past each is refused", (t) => {
  const root = tempRoot(t);
  const { store } = makeStore(root);
  try {
    const projectName = "p".repeat(200);
    const sourceTitle = "s".repeat(500);
    const text = "x".repeat(20000);
    const passage = "q".repeat(5000);
    const project = store.addProject(projectName);
    const source = store.addSource({ kind: "web", title: sourceTitle });
    const saved = store.save({
      kind: "note",
      text,
      origin: "said",
      sourceId: source,
      passage,
      projectId: project,
    });

    const out = join(root, "out");
    const result = exportAll(store, out);
    assert.equal(result.items, 1);
    assert.ok(result.files.includes(`${projectName}.md`));
    const page = readFileSync(join(out, `${projectName}.md`), "utf8");
    assert.ok(page.startsWith(`# ${projectName}\n\n`));
    assert.ok(page.includes(text));
    assert.ok(page.includes(sourceTitle));
    assert.ok(page.includes(passage));
    const json = readJson(join(out, "record.json"));
    assert.equal(json.items.length, 1);
    assert.equal(json.items[0].id, saved.id);
    assert.equal(json.items[0].text, text);
    assert.equal((json.items[0].source as { title: string }).title, sourceTitle);

    assert.throws(() => store.addProject("p".repeat(201)), /CHECK constraint failed/);
    assert.throws(
      () => store.addSource({ kind: "web", title: "s".repeat(501) }),
      /CHECK constraint failed/,
    );
    assert.throws(
      () => store.save({ kind: "note", text: "x".repeat(20001), origin: "said", sourceId: source }),
      /CHECK constraint failed/,
    );
    assert.throws(
      () => store.save({
        kind: "note",
        text: "At the passage limit.",
        origin: "said",
        sourceId: source,
        passage: "q".repeat(5001),
      }),
      /CHECK constraint failed/,
    );
  } finally {
    store.close();
  }
});

test("a wrong export folder, record or shape is refused with a plain error and writes nothing", (t) => {
  const root = tempRoot(t);
  const { store } = makeStore(root);
  try {
    const badFolders: unknown[] = [
      undefined,
      null,
      42,
      true,
      {},
      [],
      "",
      "   ",
      `bad${String.fromCharCode(0)}path`,
      new String("a folder"),
      Symbol("folder"),
    ];
    for (const bad of badFolders) {
      assert.throws(
        () => exportAll(store, bad as never),
        (error: unknown) => {
          assert.ok(error instanceof Error);
          assert.match(error.message, /The export folder/);
          return true;
        },
      );
    }

    const badStores: unknown[] = [
      undefined,
      null,
      42,
      "record",
      {},
      [],
      { db: null },
      { db: {} },
      { db: { prepare: 1 } },
    ];
    for (let index = 0; index < badStores.length; index++) {
      const out = join(root, `out-store-${index}`);
      assert.throws(
        () => exportAll(badStores[index] as never, out),
        /The record is not open\.$/,
      );
      assert.equal(existsSync(out), false);
    }

    const badShapes: unknown[] = ["pdf", "", "Notes", "record ", 1, true, {}, [], Symbol("shape")];
    for (let index = 0; index < badShapes.length; index++) {
      const out = join(root, `out-shape-${index}`);
      assert.throws(
        () => exportAll(store, out, { as: badShapes[index] as never }),
        /The export shape must be record or notes\.$/,
      );
      assert.equal(existsSync(out), false);
    }
    assert.deepEqual(readdirSync(root), ["data"]);
  } finally {
    store.close();
  }
});

test("missing or null options default to the record shape with the same files", (t) => {
  const root = tempRoot(t);
  const { store } = makeStore(root);
  try {
    const source = store.addSource({ kind: "conversation", title: "A talk" });
    const project = store.addProject("Plain Project");
    store.save({
      kind: "note",
      text: "A plain note.",
      origin: "said",
      sourceId: source,
      projectId: project,
    });
    store.save({ kind: "fact", text: "A loose fact.", origin: "said", sourceId: source });

    const baselineOut = join(root, "out-baseline");
    const baseline = exportAll(store, baselineOut, undefined as never);
    assert.deepEqual(baseline.files, ["Plain Project.md", "no-project.md", "record.json", "settings.json"]);
    assert.equal(baseline.items, 2);
    const expectedTree = tree(baselineOut);

    const options: unknown[] = [
      null,
      {},
      { includeConfidential: undefined, as: undefined },
      { includeConfidential: false },
      42,
      "record",
      [],
    ];
    for (let index = 0; index < options.length; index++) {
      const out = join(root, `out-option-${index}`);
      const result = exportAll(store, out, options[index] as never);
      assert.equal(result.items, baseline.items);
      assert.deepEqual(result.files, baseline.files);
      assert.deepEqual(tree(out), expectedTree);
    }
  } finally {
    store.close();
  }
});

// Fault: a record row missing fields exported "undefined" and dropped keys from record.json.
test("rows with missing fields default to safe plain values and never throw", (t) => {
  const root = tempRoot(t);
  const fake = {
    prepare(sql: string) {
      if (sql.includes("PRAGMA user_version")) return { get: () => ({ user_version: 8 }) };
      if (sql.includes("FROM projects")) {
        return { all: () => [{ id: 1, name: "Project", life: "work" }] };
      }
      if (sql.includes("FROM records r JOIN sources s")) {
        return {
          all: () => [
            {
              id: 1,
              project_id: 1,
              kind: "note",
              text: "Complete row.",
              origin: "said",
              valid_from: "2026-12-15T09:00:00.000Z",
              imported_at: "2026-12-15T09:00:00.000Z",
              source_id: 1,
              source_kind: "conversation",
              source_title: "Talk",
              source_imported_at: "2026-12-15T09:00:00.000Z",
            },
            { id: 2 },
          ],
        };
      }
      if (sql.includes("COUNT(*)")) return { get: () => ({ n: 0 }) };
      throw new Error("unexpected query");
    },
  };
  const out = join(root, "out");
  const result = exportAll(fake as never, out);
  assert.equal(result.items, 2);
  const page = readFileSync(join(out, "Project.md"), "utf8");
  assert.ok(page.includes("Complete row."));
  assert.ok(!page.includes("undefined"));
  assert.ok(!page.includes("NaN"));
  const json = readJson(join(out, "record.json"));
  assert.equal(json.items.length, 2);
  const missing = json.items[1];
  const expectedKeys = [
    "confidential", "eventDate", "id", "importedAt", "kind", "lastChecked",
    "origin", "passage", "projectId", "retractedAt", "source", "supersededBy",
    "text", "validFrom", "validUntil",
  ];
  assert.deepEqual(Object.keys(missing).sort(), expectedKeys);
  assert.equal(missing.id, 2);
  assert.equal(missing.kind, "note");
  assert.equal(missing.text, "");
  assert.equal(missing.origin, "said");
  assert.equal(missing.projectId, null);
  assert.equal(missing.validFrom, "");
  assert.equal(missing.importedAt, "");
  assert.equal(missing.eventDate, null);
  assert.equal(missing.passage, null);
  assert.equal(missing.supersededBy, null);
  assert.equal(missing.retractedAt, null);
  assert.equal(missing.confidential, false);
  const source = missing.source as Record<string, unknown>;
  assert.deepEqual(
    Object.keys(source).sort(),
    ["contentHash", "id", "importedAt", "kind", "locator", "sourceDate", "title"],
  );
  assert.equal(source.id, 0);
  assert.equal(source.kind, "conversation");
  assert.equal(source.title, "");
  assert.equal(source.locator, null);
  assert.equal(source.contentHash, null);
  assert.equal(source.sourceDate, null);
  assert.equal(source.importedAt, "");
});

test("text with quotes, emoji and non-English letters stays exact in the page and record.json", (t) => {
  const root = tempRoot(t);
  const { store } = makeStore(root);
  try {
    const projectName = 'Café "Garden" 日本語 #1';
    const sourceTitle = 'Diary: "café" 明日 #1';
    const text = 'She said "café" 🌿 日本語 — it\'s "fine".';
    const project = store.addProject(projectName);
    const source = store.addSource({ kind: "file", title: sourceTitle });
    const saved = store.save({
      kind: "fact",
      text,
      origin: "said",
      sourceId: source,
      projectId: project,
    });
    const out = join(root, "out");
    exportAll(store, out);
    const files = projectPages(out);
    assert.equal(files.length, 1);
    assert.ok(!/[<>:"/\\|?*]/.test(files[0]));
    const page = readFileSync(join(out, files[0]), "utf8");
    assert.ok(page.startsWith(`# ${projectName}\n\n`));
    assert.ok(page.includes(text));
    assert.ok(page.includes(sourceTitle));
    const item = readJson(join(out, "record.json")).items[0];
    assert.equal(item.id, saved.id);
    assert.equal(item.text, text);
    assert.equal((item.source as { title: string }).title, sourceTitle);
  } finally {
    store.close();
  }
});

test("names such as toString, __proto__ and constructor stay distinct project files and sources", (t) => {
  const root = tempRoot(t);
  const { store } = makeStore(root);
  try {
    const names = ["toString", "__proto__", "constructor"];
    const ids: number[] = [];
    for (const name of names) {
      const project = store.addProject(name);
      const source = store.addSource({ kind: "conversation", title: name });
      const saved = store.save({
        kind: "note",
        text: `${name} key marker.`,
        origin: "said",
        sourceId: source,
        projectId: project,
      });
      ids.push(saved.id);
    }
    const out = join(root, "out");
    const result = exportAll(store, out);
    assert.equal(result.items, 3);
    assert.deepEqual(readdirSync(out).sort(), [
      "__proto__.md",
      "constructor.md",
      "no-project.md",
      "record.json",
      "settings.json",
      "toString.md",
    ]);
    for (let index = 0; index < names.length; index++) {
      const name = names[index];
      const page = readFileSync(join(out, `${name}.md`), "utf8");
      assert.ok(page.includes(`# ${name}\n`));
      assert.ok(page.includes(`${name} key marker.`));
      for (const other of names) {
        if (other !== name) assert.ok(!page.includes(`${other} key marker.`), name);
      }
      const item = readJson(join(out, "record.json")).items.find((entry) => entry.id === ids[index])!;
      assert.equal(item.text, `${name} key marker.`);
      assert.equal((item.source as { title: string }).title, name);
    }
  } finally {
    store.close();
  }
});

test("repeated exports give the same answer and identical files", (t) => {
  const root = tempRoot(t);
  const { store } = makeStore(root);
  try {
    const project = store.addProject("Garden Room");
    const source = store.addSource({ kind: "conversation", title: "A talk" });
    const first = store.save({
      kind: "commitment",
      text: "Send the quote by Friday.",
      origin: "said",
      sourceId: source,
      projectId: project,
    });
    const second = store.supersede(first.id, {
      kind: "commitment",
      text: "Send the quote by Monday.",
      origin: "said",
      sourceId: source,
      projectId: project,
    });
    assert.equal(store.retract(second.id, 3600), true);

    const out1 = join(root, "out-one");
    const out2 = join(root, "out-two");
    const out3 = join(root, "out-three");
    const result1 = exportAll(store, out1);
    const result2 = exportAll(store, out2);
    const result3 = exportAll(store, out3);
    assert.equal(result1.folder, out1);
    assert.equal(result2.folder, out2);
    assert.deepEqual({ ...result1, folder: "" }, { ...result2, folder: "" });
    assert.deepEqual({ ...result1, folder: "" }, { ...result3, folder: "" });
    assert.deepEqual(tree(out1), tree(out2));
    assert.deepEqual(tree(out2), tree(out3));
  } finally {
    store.close();
  }
});

test("20,000 items export in seconds with flat memory", (t) => {
  const root = tempRoot(t);
  const { data, store } = makeStore(root);
  const project = store.addProject("Big Project");
  const source = store.addSource({ kind: "conversation", title: "Bulk talk" });
  const stamp = "2026-12-15T09:00:00.000Z";
  const insert = store.db.prepare(
    `INSERT INTO records (project_id, kind, text, origin, source_id, valid_from, imported_at, confidential)
     VALUES (?, 'note', ?, 'said', ?, ?, ?, 0)`,
  );
  store.db.exec("BEGIN");
  try {
    for (let i = 0; i < 20000; i++) {
      insert.run(project, `Item number ${i} in the big project.`, source, stamp, stamp);
    }
    store.db.exec("COMMIT");
  } catch (error) {
    store.db.exec("ROLLBACK");
    throw error;
  }
  store.close();

  const out = join(root, "out");
  const recordFile = join(data, "record.sqlite");
  const script = `
    import { DatabaseSync } from "node:sqlite";
    import { exportAll } from ${JSON.stringify(EXPORT_URL)};
    global.gc();
    const before = process.memoryUsage().heapUsed;
    const db = new DatabaseSync(${JSON.stringify(recordFile)}, { readOnly: true });
    const started = Date.now();
    let result;
    try {
      result = exportAll(db, ${JSON.stringify(out)});
    } finally {
      db.close();
    }
    const elapsed = Date.now() - started;
    global.gc();
    const growth = process.memoryUsage().heapUsed - before;
    console.log(JSON.stringify({
      items: result.items,
      files: result.files.length,
      elapsed,
      growth,
    }));
  `;
  const child = spawnSync(
    process.execPath,
    ["--expose-gc", "--no-warnings=ExperimentalWarning", "--input-type=module", "--eval", script],
    { encoding: "utf8" },
  );
  assert.equal(child.status, 0, child.stderr);
  const measured = JSON.parse(child.stdout.trim()) as {
    items: number;
    files: number;
    elapsed: number;
    growth: number;
  };
  assert.equal(measured.items, 20000);
  assert.equal(measured.files, 4);
  assert.ok(measured.elapsed < 15000, `the export took ${measured.elapsed}ms`);
  assert.ok(measured.growth < 32 * 1024 * 1024, `memory grew by ${measured.growth} bytes`);
  assert.deepEqual(projectPages(out), ["Big Project.md"]);
  const page = readFileSync(join(out, "Big Project.md"), "utf8");
  assert.ok(page.includes("Item number 0 in the big project."));
  assert.ok(page.includes("Item number 19999 in the big project."));
  const json = readJson(join(out, "record.json"));
  assert.equal(json.items.length, 20000);
});

// Fault: a lone carriage return or Unicode line separator inside text started a Markdown heading outside its item.
test("text holding Markdown headings, code fences and HTML stays inside its own item", (t) => {
  const root = tempRoot(t);
  const { store } = makeStore(root);
  try {
    const project = store.addProject("Markup Project");
    const source = store.addSource({ kind: "web", title: "A page" });
    const texts = [
      "Before text marker ONE.",
      "## Heading line\n# Another heading\n```js\nconst tag = \"<div>hello</div>\";\n```\n<pre>\n<div>block</div>\n</pre>\nAFTER marker TWO.",
      "CR line ONE\r## Hidden heading\rUnicode line\u2028# Hidden two\nLAST marker THREE.",
    ];
    for (const text of texts) {
      store.save({
        kind: "note",
        text,
        origin: "said",
        sourceId: source,
        projectId: project,
      });
    }
    const out = join(root, "out");
    exportAll(store, out);
    const page = readFileSync(join(out, "Markup Project.md"), "utf8");
    assert.ok(page.startsWith("# Markup Project\n\nLife: work\nItems: 3\n\n"));
    const lines = page.split(/\r\n|[\r\n\u0085\u2028\u2029]/);
    const headings = lines.filter((line) => line.startsWith("## "));
    assert.equal(headings.length, 3);
    for (const heading of headings) {
      assert.match(heading, /^## note — said the 15th of December 2026 — A page — current$/);
    }
    assert.ok(!lines.some((line) => line.startsWith("# Another") || line.startsWith("# Hidden")));
    const blocks = page.split(/\n(?=## )/);
    assert.equal(blocks.length, 4);
    assert.ok(blocks[1].includes("marker ONE") && !blocks[1].includes("marker TWO") && !blocks[1].includes("marker THREE"));
    assert.ok(blocks[2].includes("marker TWO") && !blocks[2].includes("marker ONE") && !blocks[2].includes("marker THREE"));
    assert.ok(blocks[3].includes("marker THREE") && !blocks[3].includes("marker ONE") && !blocks[3].includes("marker TWO"));
    for (const line of texts[1].split("\n")) {
      assert.ok(blocks[2].includes(line), line);
    }
  } finally {
    store.close();
  }
});

// Fault: project names and event dates holding line breaks broke Markdown headings.
test("project names and dates with line breaks stay on one line in the page", (t) => {
  const root = tempRoot(t);
  const { store } = makeStore(root);
  try {
    const project = store.addProject("Garden\n## Fake project");
    const source = store.addSource({ kind: "conversation", title: "Talk\r\n# fake source" });
    store.save({
      kind: "note",
      text: "A dated note.",
      origin: "said",
      sourceId: source,
      projectId: project,
      eventDate: "bad\ndate",
    });
    const out = join(root, "out");
    exportAll(store, out);
    const files = projectPages(out);
    assert.equal(files.length, 1);
    const page = readFileSync(join(out, files[0]), "utf8");
    assert.ok(page.startsWith("# Garden ## Fake project\n\nLife: work\nItems: 1\n\n"));
    const lines = page.split("\n");
    assert.equal(lines.filter((line) => line.startsWith("# ")).length, 1);
    const headings = lines.filter((line) => line.startsWith("## "));
    assert.equal(headings.length, 1);
    assert.match(headings[0], /^## note — said bad date — Talk # fake source — current$/);
    assert.equal(lines.filter((line) => line.startsWith("Said:")).length, 1);
    assert.ok(lines.includes("Said: bad date"));
    assert.ok(!lines.some((line) => line.startsWith("date ") || line.startsWith("## Fake")));
  } finally {
    store.close();
  }
});

// Fault: Windows reserved device names with an extension were exported under a name Windows refuses.
test("a project name that is reserved on Windows gets a safe file name with or without an extension", (t) => {
  const root = tempRoot(t);
  const { store } = makeStore(root);
  try {
    const names = ["CON", "prn", "AUX", "nul", "COM1", "LPT9", "con.txt", "COM1.tar.gz", "CON .txt"];
    const reserved = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
    names.forEach((name, index) => {
      const project = store.addProject(name);
      const source = store.addSource({ kind: "conversation", title: `Talk ${index}` });
      store.save({
        kind: "note",
        text: `Reserved marker ${index}.`,
        origin: "said",
        sourceId: source,
        projectId: project,
      });
    });
    for (const name of names.concat(["LPT1", "NUL..x"])) {
      const stem = safeFileStem(name);
      const base = stem.split(".")[0].replace(/[.\s]+$/u, "");
      assert.ok(stem.length > 0);
      assert.ok(!reserved.test(base), `${name} became ${stem}`);
    }

    const out = join(root, "out");
    const result = exportAll(store, out);
    assert.equal(result.items, names.length);
    const files = projectPages(out);
    assert.equal(files.length, names.length);
    for (const file of files) {
      const base = file.slice(0, -3).split(".")[0].replace(/[.\s]+$/u, "");
      assert.ok(!reserved.test(base), file);
    }
    for (let index = 0; index < names.length; index++) {
      const marker = `Reserved marker ${index}.`;
      const holders = files.filter((file) =>
        readFileSync(join(out, file), "utf8").includes(marker)
      );
      assert.equal(holders.length, 1, marker);
    }
  } finally {
    store.close();
  }
});

test("a target on a path with spaces exports into a new or existing empty folder", (t) => {
  const root = tempRoot(t);
  const { store } = makeStore(root);
  try {
    const source = store.addSource({ kind: "conversation", title: "A talk" });
    const project = store.addProject("Garden Room");
    store.save({
      kind: "note",
      text: "Words in a folder with spaces.",
      origin: "said",
      sourceId: source,
      projectId: project,
    });

    const fresh = join(root, "export folder", "nested with spaces", "my export");
    const freshResult = exportAll(store, fresh);
    assert.equal(freshResult.folder, fresh);
    assert.deepEqual(freshResult.files, ["Garden Room.md", "no-project.md", "record.json", "settings.json"]);
    assert.ok(readFileSync(join(fresh, "Garden Room.md"), "utf8").includes("Words in a folder with spaces."));
    assert.equal(statSync(join(fresh, "record.json")).mode & 0o777, 0o600);

    const existing = join(root, "already there empty");
    mkdirSync(existing);
    const existingResult = exportAll(store, existing);
    assert.equal(existingResult.folder, existing);
    assert.equal(existsSync(join(existing, "record.json")), true);
    assert.ok(readFileSync(join(existing, "no-project.md"), "utf8").startsWith("# No project\n"));
  } finally {
    store.close();
  }
});

// Fault: a write that failed halfway left a partial file looking complete.
test("an export stopped halfway leaves no partial file and cleans up", (t) => {
  const root = tempRoot(t);
  const { data, store } = makeStore(root);
  const first = store.addProject("First Project");
  const second = store.addProject("Second Project");
  const source = store.addSource({ kind: "conversation", title: "A talk" });
  store.save({
    kind: "note",
    text: "The first page is complete.",
    origin: "said",
    sourceId: source,
    projectId: first,
  });
  store.save({
    kind: "note",
    text: "HALFWAY STOP MARKER in the second page.",
    origin: "said",
    sourceId: source,
    projectId: second,
  });
  store.close();

  const out = join(root, "existing empty target");
  mkdirSync(out);
  const preloadFile = join(root, "preload.mjs");
  writeFileSync(
    preloadFile,
    `import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
const write = fs.writeFileSync;
fs.writeFileSync = function (file, data, options) {
  const text = typeof data === "string" ? data : "";
  if (text.includes("HALFWAY STOP MARKER")) {
    write(file, text.slice(0, Math.max(1, Math.floor(text.length / 2))), options);
    throw new Error("the disk filled up");
  }
  return write(file, data, options);
};
syncBuiltinESMExports();
`,
    "utf8",
  );
  const recordFile = join(data, "record.sqlite");
  const script = `
    import { DatabaseSync } from "node:sqlite";
    import { exportAll } from ${JSON.stringify(EXPORT_URL)};
    const db = new DatabaseSync(${JSON.stringify(recordFile)}, { readOnly: true });
    try {
      exportAll(db, ${JSON.stringify(out)});
      console.log("exported");
    } catch (error) {
      console.error(error instanceof Error ? error.message : String(error));
      process.exitCode = 1;
    } finally {
      db.close();
    }
  `;
  const child = spawnSync(
    process.execPath,
    [
      "--no-warnings=ExperimentalWarning",
      "--import",
      pathToFileURL(preloadFile).href,
      "--input-type=module",
      "--eval",
      script,
    ],
    { encoding: "utf8" },
  );
  assert.equal(child.status, 1);
  assert.equal(child.stdout, "");
  assert.equal(child.stderr.trim(), "The export folder cannot be written.");
  assert.deepEqual(readdirSync(out), []);
});

// Fault: reading the record in separate statements let a write during export appear in only half the export.
test("a record written to during the export is read from one consistent snapshot", (t) => {
  const root = tempRoot(t);
  const { data, store } = makeStore(root);
  const source = store.addSource({ kind: "conversation", title: "A talk" });
  store.save({ kind: "note", text: "Before the late write.", origin: "said", sourceId: source });
  store.close();

  const recordFile = join(data, "record.sqlite");
  const writer = new RecordStore({ path: recordFile, now: () => "2026-12-16T09:00:00.000Z" });
  const reader = new DatabaseSync(recordFile, { readOnly: true });
  try {
    let wrote = false;
    const wrapped = {
      prepare(sql: string) {
        const stmt = reader.prepare(sql);
        if (sql.includes("FROM projects")) {
          return {
            all(...args: unknown[]) {
              const rows = stmt.all(...args);
              if (!wrote) {
                wrote = true;
                const lateProject = writer.addProject("Late Project");
                writer.save({
                  kind: "note",
                  text: "Late item written during the export.",
                  origin: "said",
                  sourceId: source,
                  projectId: lateProject,
                });
              }
              return rows;
            },
          };
        }
        return stmt;
      },
      exec(sql: string) {
        return reader.exec(sql);
      },
      get isTransaction() {
        return reader.isTransaction;
      },
    };
    const out = join(root, "out");
    const result = exportAll(wrapped as never, out);
    assert.equal(wrote, true);
    assert.equal(result.items, 1);
    assert.deepEqual(result.files, ["no-project.md", "record.json", "settings.json"]);
    assert.ok(writer.listProjects().some((project) => project.name === "Late Project"));
    const page = readFileSync(join(out, "no-project.md"), "utf8");
    assert.ok(page.includes("Before the late write."));
    assert.ok(!page.includes("Late item written during the export."));
    const json = readFileSync(join(out, "record.json"), "utf8");
    assert.ok(!json.includes("Late item written during the export."));
    assert.equal(readJson(join(out, "record.json")).items.length, 1);
  } finally {
    reader.close();
    writer.close();
  }
});

test("a file target, a non-empty target and a blocked target are refused and left untouched", (t) => {
  const root = tempRoot(t);
  const { store } = makeStore(root);
  try {
    const source = store.addSource({ kind: "conversation", title: "A talk" });
    store.save({ kind: "note", text: "An item to export.", origin: "said", sourceId: source });

    const fileTarget = join(root, "already-a-file");
    writeFileSync(fileTarget, "plain file", "utf8");
    assert.throws(() => exportAll(store, fileTarget), /The export folder is not a folder\.$/);
    assert.equal(readFileSync(fileTarget, "utf8"), "plain file");

    const nonEmpty = join(root, "non-empty");
    mkdirSync(nonEmpty);
    writeFileSync(join(nonEmpty, "keep me.txt"), "keep me", "utf8");
    assert.throws(() => exportAll(store, nonEmpty), /The export folder is not empty\.$/);
    assert.deepEqual(readdirSync(nonEmpty), ["keep me.txt"]);
    assert.equal(readFileSync(join(nonEmpty, "keep me.txt"), "utf8"), "keep me");

    const blocker = join(root, "blocker");
    writeFileSync(blocker, "not a folder", "utf8");
    const blockedOut = join(blocker, "out");
    assert.throws(() => exportAll(store, blockedOut), /The export folder cannot be written\.$/);
    assert.equal(existsSync(blockedOut), false);
    assert.equal(readFileSync(blocker, "utf8"), "not a folder");
  } finally {
    store.close();
  }
});

test("a target that cannot be read or written gives a plain error", (t) => {
  const root = tempRoot(t);
  const { store } = makeStore(root);
  try {
    const source = store.addSource({ kind: "conversation", title: "A talk" });
    const project = store.addProject("Locked Project");
    store.save({
      kind: "note",
      text: "Needs a folder.",
      origin: "said",
      sourceId: source,
      projectId: project,
    });

    const canEnforcePermissions = typeof process.getuid === "function" && process.getuid() !== 0;
    if (!canEnforcePermissions) return;

    const lockedParent = join(root, "locked-parent");
    mkdirSync(lockedParent);
    chmodSync(lockedParent, 0o000);
    try {
      assert.throws(
        () => exportAll(store, join(lockedParent, "out")),
        /The export folder cannot be read\.$/,
      );
    } finally {
      chmodSync(lockedParent, 0o700);
    }

    const lockedTarget = join(root, "locked-target");
    mkdirSync(lockedTarget);
    chmodSync(lockedTarget, 0o000);
    try {
      assert.throws(
        () => exportAll(store, lockedTarget),
        /The export folder cannot be read\.$/,
      );
    } finally {
      chmodSync(lockedTarget, 0o700);
    }

    const readonlyOut = join(root, "readonly-out");
    mkdirSync(readonlyOut);
    chmodSync(readonlyOut, 0o500);
    try {
      assert.throws(
        () => exportAll(store, readonlyOut),
        /The export folder cannot be written\.$/,
      );
      assert.deepEqual(readdirSync(readonlyOut), []);
    } finally {
      chmodSync(readonlyOut, 0o700);
    }
  } finally {
    store.close();
  }
});

test("a missing, closed or failing record gives the plain read error and writes nothing", (t) => {
  const root = tempRoot(t);

  const memory = new DatabaseSync(":memory:");
  try {
    const out = join(root, "no-tables");
    assert.throws(() => exportAll(memory, out), /The record could not be read\.$/);
    assert.equal(existsSync(out), false);
  } finally {
    memory.close();
  }

  const failing = {
    prepare() {
      throw new Error("The internal path is somewhere on this machine.");
    },
  };
  const failingOut = join(root, "failing");
  assert.throws(
    () => exportAll(failing as never, failingOut),
    (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.equal(error.message, "The record could not be read.");
      return true;
    },
  );
  assert.equal(existsSync(failingOut), false);

  const badRows = {
    prepare(sql: string) {
      if (sql.includes("PRAGMA user_version")) return { get: () => ({ user_version: 8 }) };
      if (sql.includes("FROM projects")) return { all: () => [] };
      if (sql.includes("FROM records r JOIN sources s")) return { all: () => [null] };
      if (sql.includes("COUNT(*)")) return { get: () => ({ n: 0 }) };
      throw new Error("unexpected query");
    },
  };
  const badRowsOut = join(root, "bad-rows");
  assert.throws(() => exportAll(badRows as never, badRowsOut), /The record could not be read\.$/);
  assert.equal(existsSync(badRowsOut), false);

  const closingRoot = join(root, "closed");
  mkdirSync(closingRoot);
  const closing = new RecordStore({
    path: join(closingRoot, "record.sqlite"),
    now: clock(),
  });
  closing.close();
  const closedOut = join(root, "closed-out");
  assert.throws(() => exportAll(closing, closedOut), /The record could not be read\.$/);
  assert.equal(existsSync(closedOut), false);
});

test("an empty project page stays separate from loose items", (t) => {
  const root = tempRoot(t);
  const { store } = makeStore(root);
  try {
    const empty = store.addProject("Empty Project");
    const other = store.addProject("Other Project");
    const source = store.addSource({ kind: "conversation", title: "A talk" });
    store.save({
      kind: "note",
      text: "Other project item.",
      origin: "said",
      sourceId: source,
      projectId: other,
    });
    store.save({
      kind: "fact",
      text: "Loose item.",
      origin: "said",
      sourceId: source,
    });
    assert.ok(empty > 0);
    const out = join(root, "out");
    const result = exportAll(store, out);
    assert.deepEqual(result.files, [
      "Empty Project.md",
      "Other Project.md",
      "no-project.md",
      "record.json",
      "settings.json",
    ]);
    assert.equal(
      readFileSync(join(out, "Empty Project.md"), "utf8"),
      "# Empty Project\n\nLife: work\nItems: 0\n\nNo items in this project.\n",
    );
    const otherPage = readFileSync(join(out, "Other Project.md"), "utf8");
    assert.ok(otherPage.includes("Other project item."));
    assert.ok(!otherPage.includes("Loose item."));
    const loosePage = readFileSync(join(out, "no-project.md"), "utf8");
    assert.ok(loosePage.includes("Loose item."));
    assert.ok(!loosePage.includes("Other project item."));
    assert.equal(readJson(join(out, "record.json")).items.length, 2);
  } finally {
    store.close();
  }
});

test("confidential items are left out and counted, and included when asked", (t) => {
  const root = tempRoot(t);
  const { store } = makeStore(root);
  try {
    const source = store.addSource({ kind: "conversation", title: "A talk" });
    store.save({ kind: "fact", text: "Ordinary fact.", origin: "said", sourceId: source });
    store.save({
      kind: "fact",
      text: "Private gate code fact.",
      origin: "said",
      sourceId: source,
      confidential: true,
    });

    const plain = join(root, "plain");
    const plainResult = exportAll(store, plain);
    assert.equal(plainResult.items, 1);
    assert.equal(plainResult.confidentialLeftOut, 1);
    assert.ok(!readFileSync(join(plain, "no-project.md"), "utf8").includes("Private gate code"));
    assert.ok(!readFileSync(join(plain, "record.json"), "utf8").includes("Private gate code"));
    assert.ok(readFileSync(join(plain, "no-project.md"), "utf8").includes("Ordinary fact."));

    const all = join(root, "all");
    const allResult = exportAll(store, all, { includeConfidential: true });
    assert.equal(allResult.items, 2);
    assert.equal(allResult.confidentialLeftOut, 0);
    assert.ok(readFileSync(join(all, "no-project.md"), "utf8").includes("Private gate code fact."));
    assert.equal(readJson(join(all, "record.json")).items.length, 2);
  } finally {
    store.close();
  }
});

test("plainDate writes day ordinals and unknown for no date", () => {
  assert.equal(plainDate(null), "unknown date");
  assert.equal(plainDate(""), "unknown date");
  assert.equal(plainDate("2026-12-01T00:00:00.000Z"), "the 1st of December 2026");
  assert.equal(plainDate("2026-12-02T23:59:59.000Z"), "the 2nd of December 2026");
  assert.equal(plainDate("2026-12-03T12:00:00Z"), "the 3rd of December 2026");
  assert.equal(plainDate("2026-12-11T12:00:00Z"), "the 11th of December 2026");
  assert.equal(plainDate("2026-12-12T12:00:00Z"), "the 12th of December 2026");
  assert.equal(plainDate("2026-12-13T12:00:00Z"), "the 13th of December 2026");
  assert.equal(plainDate("2026-12-21T12:00:00Z"), "the 21st of December 2026");
  assert.equal(plainDate("2026-12-31T12:00:00Z"), "the 31st of December 2026");
  assert.equal(plainDate("not a date"), "not a date");
});
