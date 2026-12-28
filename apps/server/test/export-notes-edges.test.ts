import { test } from "node:test";
import assert from "node:assert/strict";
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
import { RecordStore } from "../src/index.ts";
import { exportAll, noteStem } from "../src/record/export-all.ts";

const PROPERTY = /^([a-z][a-z0-9-]*):(?: (.*))?$/;
const WIKILINK = /\[\[([^\]]+)\]\]/g;

function clock() {
  let t = Date.parse("2026-12-15T09:00:00Z");
  return () => new Date((t += 60_000)).toISOString();
}

function tempRoot(t: { after: (fn: () => void) => void }): string {
  const root = mkdtempSync(join(tmpdir(), "agnti-export-notes-edges-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

function makeStore(root: string): { data: string; store: RecordStore } {
  const data = join(root, "data");
  mkdirSync(data, { recursive: true });
  const store = new RecordStore({ path: join(data, "record.sqlite"), now: clock() });
  return { data, store };
}

function readJson(file: string): { format: number; schema: number; items: Record<string, unknown>[] } {
  return JSON.parse(readFileSync(file, "utf8")) as {
    format: number;
    schema: number;
    items: Record<string, unknown>[];
  };
}

function hasControl(text: string): boolean {
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    if (code < 0x20 || (code >= 0x7f && code <= 0x9f) || code === 0x2028 || code === 0x2029) return true;
  }
  return false;
}

/** A strict plain-YAML front-matter parser, with a prototype-free property bag. */
function frontMatter(content: string): {
  props: Record<string, string>;
  body: string;
  raw: string;
} {
  assert.ok(content.startsWith("---\n"), "the file must start with a front-matter delimiter");
  const end = content.indexOf("\n---\n", 4);
  assert.ok(end > 4, "the front-matter block must close with ---");
  const raw = content.slice(4, end);
  const props = Object.create(null) as Record<string, string>;
  for (const line of raw.split("\n")) {
    const match = PROPERTY.exec(line);
    assert.ok(match, `not a plain YAML property: ${line}`);
    const [, key, text = ""] = match;
    assert.equal(Object.hasOwn(props, key), false, `duplicate property ${key}`);
    let value: string;
    if (text.startsWith('"')) {
      assert.ok(text.endsWith('"') && text.length >= 2, `unterminated quoted value: ${line}`);
      value = JSON.parse(text) as string;
    } else {
      assert.ok(!/:(?:\s|$)|[#\[\]{}]/.test(text), `plain scalar needs quotes: ${line}`);
      assert.ok(text.trim() === text, `plain scalar needs quotes: ${line}`);
      assert.ok(!hasControl(text), `plain scalar has a control character: ${line}`);
      value = text;
    }
    props[key] = value;
  }
  assert.deepEqual(
    Object.keys(props).sort(),
    ["agnti-id", "kind", "project", "said", "source", "status"],
  );
  return { props, body: content.slice(end + 5), raw };
}

function noteFiles(out: string, folder: string): string[] {
  const dir = join(out, folder);
  assert.equal(statSync(dir).isDirectory(), true, `missing folder ${folder}`);
  return readdirSync(dir).filter((name) => name.endsWith(".md")).sort();
}

function findNote(out: string, id: number): {
  folder: string;
  name: string;
  props: Record<string, string>;
  body: string;
  raw: string;
} {
  for (const folder of readdirSync(out)) {
    if (!statSync(join(out, folder)).isDirectory()) continue;
    for (const name of noteFiles(out, folder)) {
      const note = frontMatter(readFileSync(join(out, folder, name), "utf8"));
      if (Number(note.props["agnti-id"]) === id) return { folder, name, ...note };
    }
  }
  assert.fail(`no note for item ${id}`);
}

function linksIn(body: string): string[] {
  return [...body.matchAll(WIKILINK)].map((match) => match[1]);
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

test("an empty record exports no notes, two empty folders and an empty record.json", (t) => {
  const root = tempRoot(t);
  const { store } = makeStore(root);
  try {
    const schema = store.schemaVersion();
    const out = join(root, "out");
    const result = exportAll(store, out, { as: "notes" });
    assert.deepEqual(result.files, ["record.json", "settings.json"]);
    assert.equal(result.items, 0);
    assert.equal(result.confidentialLeftOut, 0);
    assert.equal(result.format, 1);
    assert.equal(result.schema, schema);
    assert.deepEqual(readdirSync(out).sort(), ["no-project", "record.json", "settings.json"]);
    assert.deepEqual(readdirSync(join(out, "no-project")), []);
    assert.deepEqual(readJson(join(out, "record.json")), { format: 1, schema, items: [] });
    assert.equal(statSync(join(out, "record.json")).mode & 0o777, 0o600);
    assert.equal(noteStem("", 7), "item-7");
  } finally {
    store.close();
  }
});

test("the largest allowed text, source title and project name export whole and one past each is refused", (t) => {
  const root = tempRoot(t);
  const { store } = makeStore(root);
  try {
    const projectName = "p".repeat(200);
    const sourceTitle = "s".repeat(500);
    const text = "x".repeat(20000);
    const project = store.addProject(projectName);
    const source = store.addSource({ kind: "web", title: sourceTitle });
    const saved = store.save({
      kind: "note",
      text,
      origin: "said",
      sourceId: source,
      projectId: project,
    });

    const out = join(root, "out");
    const result = exportAll(store, out, { as: "notes" });
    assert.equal(result.items, 1);
    assert.ok(readdirSync(out).includes(projectName));
    const note = findNote(out, saved.id);
    assert.equal(note.body, text);
    assert.equal(note.body.length, 20000);
    assert.equal(note.props.project, projectName);
    assert.equal(note.props.source, sourceTitle);
    assert.ok(note.name.length < 150, note.name);
    assert.ok(note.name.endsWith(`-${saved.id}.md`), note.name);
    const json = readJson(join(out, "record.json"));
    assert.equal((json.items[0].text as string).length, 20000);
    assert.equal((json.items[0].source as { title: string }).title, sourceTitle);

    assert.throws(() => store.addProject("p".repeat(201)), /CHECK constraint failed/);
    assert.throws(
      () => store.addSource({ kind: "web", title: "s".repeat(501) }),
      /CHECK constraint failed/,
    );
    assert.throws(
      () => store.save({
        kind: "note",
        text: "x".repeat(20001),
        origin: "said",
        sourceId: source,
      }),
      /CHECK constraint failed/,
    );
  } finally {
    store.close();
  }
});

test("a wrong or missing export folder path is refused with a plain error", (t) => {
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
    ];
    for (const bad of badFolders) {
      assert.throws(
        () => exportAll(store, bad as never, { as: "notes" }),
        (error: unknown) => {
          assert.ok(error instanceof Error);
          assert.match(error.message, /The export folder/);
          return true;
        },
      );
    }
    assert.deepEqual(readdirSync(root), ["data"]);
  } finally {
    store.close();
  }
});

test("a wrong record or export shape is refused with a plain error and writes nothing", (t) => {
  const root = tempRoot(t);
  const { store } = makeStore(root);
  try {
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
        () => exportAll(badStores[index] as never, out, { as: "notes" }),
        /The record is not open\.$/,
      );
      assert.equal(existsSync(out), false);
    }
    const badShapes: unknown[] = ["pdf", "", "Notes", "record ", 1, true, {}, []];
    for (let index = 0; index < badShapes.length; index++) {
      const out = join(root, `out-shape-${index}`);
      assert.throws(
        () => exportAll(store, out, { as: badShapes[index] as never }),
        /The export shape must be record or notes\.$/,
      );
      assert.equal(existsSync(out), false);
    }
  } finally {
    store.close();
  }
});

test("missing optional options and fields default safely", (t) => {
  const root = tempRoot(t);
  const { store } = makeStore(root);
  try {
    const project = store.addProject("Plain Project");
    const source = store.addSource({ kind: "conversation", title: "Plain talk" });
    const saved = store.save({
      kind: "note",
      text: "A plain note.",
      origin: "said",
      sourceId: source,
      projectId: project,
    });

    const notesOut = join(root, "notes");
    const notes = exportAll(store, notesOut, { as: "notes" });
    assert.equal(notes.items, 1);
    assert.equal(notes.confidentialLeftOut, 0);
    const note = findNote(notesOut, saved.id);
    assert.equal(note.props.kind, "note");
    assert.equal(note.props.project, "Plain Project");
    assert.equal(note.props.source, "Plain talk");
    assert.equal(note.props.status, "current");
    assert.ok(!Number.isNaN(Date.parse(note.props.said)));
    assert.equal(note.body, "A plain note.");

    const item = readJson(join(notesOut, "record.json")).items[0];
    assert.equal(item.passage, null);
    assert.equal(item.eventDate, null);
    assert.equal(item.validUntil, null);
    assert.equal(item.lastChecked, null);
    assert.equal(item.retractedAt, null);
    assert.equal(item.supersededBy, null);
    assert.equal(item.confidential, false);
    const sourceJson = item.source as Record<string, unknown>;
    assert.equal(sourceJson.title, "Plain talk");
    assert.equal(sourceJson.locator, null);
    assert.equal(sourceJson.contentHash, null);
    assert.equal(sourceJson.sourceDate, null);

    const defaultOut = join(root, "default");
    const defaultResult = exportAll(store, defaultOut);
    assert.deepEqual(defaultResult.files, ["Plain Project.md", "no-project.md", "record.json", "settings.json"]);
    assert.equal(existsSync(join(defaultOut, "no-project.md")), true);
  } finally {
    store.close();
  }
});

// Fault: a source with a null title was written out as the word "null".
test("a source with no title exports an empty source value without breaking the note", (t) => {
  const root = tempRoot(t);
  const { store } = makeStore(root);
  try {
    const source = store.addSource({ kind: "conversation", title: "Temporary title" });
    store.db.exec("PRAGMA ignore_check_constraints = ON");
    try {
      store.db.prepare("UPDATE sources SET title = '' WHERE id = ?").run(source);
    } finally {
      store.db.exec("PRAGMA ignore_check_constraints = OFF");
    }
    const saved = store.save({
      kind: "note",
      text: "A note with an untitled source.",
      origin: "said",
      sourceId: source,
    });

    const out = join(root, "out");
    exportAll(store, out, { as: "notes" });
    const note = findNote(out, saved.id);
    assert.equal(note.props.source, "");
    assert.ok(note.raw.includes('source: ""'), note.raw);
    assert.equal(note.body, "A note with an untitled source.");

    const recordOut = join(root, "record-out");
    exportAll(store, recordOut);
    assert.ok(readFileSync(join(recordOut, "no-project.md"), "utf8").includes("A note with an untitled source."));

    const fake = {
      prepare(sql: string) {
        if (sql.includes("PRAGMA user_version")) return { get: () => ({ user_version: 8 }) };
        if (sql.includes("FROM projects")) return { all: () => [] };
        if (sql.includes("FROM records r JOIN sources s")) {
          return {
            all: () => [{
              id: 1,
              project_id: null,
              kind: "note",
              text: "Null title source.",
              origin: "said",
              passage: null,
              event_date: null,
              valid_from: "2026-12-15T09:00:00.000Z",
              valid_until: null,
              last_checked: null,
              imported_at: "2026-12-15T09:00:00.000Z",
              superseded_by: null,
              confidential: 0,
              retracted_at: null,
              source_id: 1,
              source_kind: "conversation",
              source_title: null,
              source_locator: null,
              source_hash: null,
              source_date: null,
              source_imported_at: "2026-12-15T09:00:00.000Z",
            }],
          };
        }
        if (sql.includes("COUNT(*)")) return { get: () => ({ n: 0 }) };
        throw new Error("unexpected query");
      },
    };
    const fakeOut = join(root, "fake-out");
    const fakeResult = exportAll(fake as never, fakeOut, { as: "notes" });
    assert.equal(fakeResult.items, 1);
    const fakeNote = findNote(fakeOut, 1);
    assert.equal(fakeNote.props.source, "");
    assert.equal(fakeNote.body, "Null title source.");
  } finally {
    store.close();
  }
});

test("text with quotes, emoji and non-English letters stays exact in a valid note", (t) => {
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
    exportAll(store, out, { as: "notes" });
    const note = findNote(out, saved.id);
    assert.equal(note.body, text);
    assert.equal(note.props.project, projectName);
    assert.equal(note.props.source, sourceTitle);
    assert.equal(note.props.kind, "fact");
    assert.equal(note.props.status, "current");
    assert.equal(note.folder.includes('"'), false);
    assert.equal(note.folder.includes("#"), false);
  } finally {
    store.close();
  }
});

test("names such as toString and __proto__ as project, source and text keys stay distinct", (t) => {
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
        text: `${name} key text.`,
        origin: "said",
        sourceId: source,
        projectId: project,
      });
      ids.push(saved.id);
    }

    const out = join(root, "out");
    const result = exportAll(store, out, { as: "notes" });
    assert.equal(result.items, 3);
    assert.deepEqual(readdirSync(out).sort(), ["__proto__", "constructor", "no-project", "record.json", "settings.json", "toString"]);

    for (let index = 0; index < names.length; index++) {
      const note = findNote(out, ids[index]);
      assert.equal(note.folder, names[index]);
      assert.equal(note.props.project, names[index]);
      assert.equal(note.props.source, names[index]);
      assert.equal(note.body, `${names[index]} key text.`);
      assert.equal(noteFiles(out, names[index]).length, 1);
    }
    const items = readJson(join(out, "record.json")).items;
    assert.deepEqual(
      items.map((item) => [item.text, (item.source as { title: string }).title]),
      names.map((name) => [`${name} key text.`, name]),
    );
  } finally {
    store.close();
  }
});

test("repeated calls produce the same result and identical files", (t) => {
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
    const result1 = exportAll(store, out1, { as: "notes" });
    const result2 = exportAll(store, out2, { as: "notes" });
    assert.equal(result1.folder, out1);
    assert.equal(result2.folder, out2);
    assert.deepEqual({ ...result1, folder: "" }, { ...result2, folder: "" });
    assert.deepEqual(tree(out1), tree(out2));
    assert.equal(noteStem("Same opening words here", 4), noteStem("Same opening words here", 4));
  } finally {
    store.close();
  }
});

test("text that is only a wikilink, only ---, or starts with a # gets a safe named note", (t) => {
  const root = tempRoot(t);
  const { store } = makeStore(root);
  try {
    const source = store.addSource({ kind: "conversation", title: "A talk" });
    const texts = ["[[Some Note]]", "---", "# heading"];
    const saved = texts.map((text) => store.save({
      kind: "note",
      text,
      origin: "said",
      sourceId: source,
    }));
    assert.equal(noteStem("[[Some Note]]", 9), "Some-Note-9");
    assert.equal(noteStem("---", 9), "item-9");
    assert.equal(noteStem("# heading", 9), "heading-9");

    const out = join(root, "out");
    exportAll(store, out, { as: "notes" });
    const names = noteFiles(out, "no-project");
    assert.equal(names.length, 3);
    assert.equal(new Set(names).size, 3);
    for (let index = 0; index < saved.length; index++) {
      const note = findNote(out, saved[index].id);
      assert.equal(note.body, texts[index]);
      assert.equal(note.name, `${noteStem(texts[index], saved[index].id)}.md`);
      assert.ok(!note.name.startsWith("."));
      assert.ok(!/[<>:"/\\|?*]/.test(note.name), note.name);
    }
  } finally {
    store.close();
  }
});

test("text with a tab, a null character or a lone surrogate is written safely", (t) => {
  const root = tempRoot(t);
  const { store } = makeStore(root);
  try {
    const source = store.addSource({ kind: "conversation", title: "A talk" });
    const tabText = `tab${String.fromCharCode(9)}here`;
    const nullText = `null${String.fromCharCode(0)}char`;
    const expectedNullText = "nullchar";
    const surrogateInput = `lone${String.fromCharCode(0xd800)}surrogate`;
    const savedTexts = [tabText, nullText, surrogateInput];
    const ids = savedTexts.map((text) => store.save({
      kind: "note",
      text,
      origin: "said",
      sourceId: source,
    }).id);
    const stored = ids.map((id) => store.get(id)!.text);
    assert.equal(stored[0], tabText);
    assert.equal(stored[1], expectedNullText);
    assert.ok(stored[2].includes(String.fromCharCode(0xfffd)), JSON.stringify(stored[2]));

    const out = join(root, "out");
    const result = exportAll(store, out, { as: "notes" });
    assert.equal(result.items, 3);
    for (let index = 0; index < ids.length; index++) {
      const note = findNote(out, ids[index]);
      assert.equal(note.body, stored[index]);
      assert.equal(hasControl(note.name), false);
      assert.equal(note.name.includes(String.fromCharCode(0)), false);
      assert.equal(note.name.includes(String.fromCharCode(9)), false);
    }
    const items = readJson(join(out, "record.json")).items;
    assert.deepEqual(items.map((item) => item.text), stored);
  } finally {
    store.close();
  }
});

test("5,000 items in one project export as 5,000 distinct notes in seconds", (t) => {
  const root = tempRoot(t);
  const { store } = makeStore(root);
  try {
    const project = store.addProject("Big Project");
    const source = store.addSource({ kind: "conversation", title: "Bulk talk" });
    const stamp = "2026-12-15T09:00:00.000Z";
    const insert = store.db.prepare(
      `INSERT INTO records (project_id, kind, text, origin, source_id, valid_from, imported_at, confidential)
       VALUES (?, 'note', ?, 'said', ?, ?, ?, 0)`,
    );
    store.db.exec("BEGIN");
    try {
      for (let i = 0; i < 5000; i++) {
        insert.run(project, `Item number ${i} in the big project.`, source, stamp, stamp);
      }
      store.db.exec("COMMIT");
    } catch (error) {
      store.db.exec("ROLLBACK");
      throw error;
    }

    const out = join(root, "out");
    const started = Date.now();
    const result = exportAll(store, out, { as: "notes" });
    const elapsed = Date.now() - started;
    assert.equal(result.items, 5000);
    assert.equal(result.files.length, 5002);
    const names = noteFiles(out, "Big Project");
    assert.equal(names.length, 5000);
    assert.equal(new Set(names.map((name) => name.toLowerCase())).size, 5000);
    assert.ok(elapsed < 30000, `the export took ${elapsed}ms`);
    assert.equal(findNote(out, 1).body, "Item number 0 in the big project.");
    assert.equal(findNote(out, 5000).body, "Item number 4999 in the big project.");
    assert.equal(readJson(join(out, "record.json")).items.length, 5000);
  } finally {
    store.close();
  }
});

test("a chain of five supersedes links each note to the next and back", (t) => {
  const root = tempRoot(t);
  const { store } = makeStore(root);
  try {
    const project = store.addProject("Garden Room");
    const source = store.addSource({ kind: "conversation", title: "A talk" });
    const ids: number[] = [];
    let current = store.save({
      kind: "commitment",
      text: "Step 1.",
      origin: "said",
      sourceId: source,
      projectId: project,
    });
    ids.push(current.id);
    for (let step = 2; step <= 5; step++) {
      current = store.supersede(current.id, {
        kind: "commitment",
        text: `Step ${step}.`,
        origin: "said",
        sourceId: source,
        projectId: project,
      });
      ids.push(current.id);
    }
    assert.equal(ids.length, 5);

    const out = join(root, "out");
    exportAll(store, out, { as: "notes" });
    const notes = ids.map((id) => findNote(out, id));
    for (let index = 0; index < notes.length; index++) {
      assert.equal(notes[index].props.status, index === 4 ? "current" : "superseded");
      const expectedLinks: string[] = [];
      if (index < 4) expectedLinks.push(notes[index + 1].name);
      if (index > 0) expectedLinks.push(notes[index - 1].name);
      assert.deepEqual(linksIn(notes[index].body), expectedLinks, `links for step ${index + 1}`);
      assert.equal(notes[index].body.startsWith(`Step ${index + 1}.`), true);
      for (const link of linksIn(notes[index].body)) {
        assert.ok(existsSync(join(out, notes[index].folder, link)), `broken link ${link}`);
      }
    }
  } finally {
    store.close();
  }
});

test("a superseding item in another project links across folders", (t) => {
  const root = tempRoot(t);
  const { store } = makeStore(root);
  try {
    const firstProject = store.addProject("First Project");
    const secondProject = store.addProject("Second Project");
    const source = store.addSource({ kind: "conversation", title: "A talk" });
    const older = store.save({
      kind: "decision",
      text: "Old choice.",
      origin: "said",
      sourceId: source,
      projectId: firstProject,
    });
    const newer = store.supersede(older.id, {
      kind: "decision",
      text: "New choice.",
      origin: "said",
      sourceId: source,
      projectId: secondProject,
    });

    const out = join(root, "out");
    exportAll(store, out, { as: "notes" });
    const oldNote = findNote(out, older.id);
    const newNote = findNote(out, newer.id);
    assert.equal(oldNote.folder, "First Project");
    assert.equal(newNote.folder, "Second Project");
    assert.equal(oldNote.props.status, "superseded");
    assert.equal(newNote.props.status, "current");
    assert.deepEqual(linksIn(oldNote.body), [newNote.name]);
    assert.deepEqual(linksIn(newNote.body), [oldNote.name]);
    assert.equal(existsSync(join(out, newNote.folder, newNote.name)), true);
    assert.equal(existsSync(join(out, oldNote.folder, oldNote.name)), true);
  } finally {
    store.close();
  }
});

// Fault: dates and titles with line breaks or control characters could break the YAML front matter.
test("front matter quotes dates and titles that could break YAML", (t) => {
  const root = tempRoot(t);
  const { store } = makeStore(root);
  try {
    const newline = String.fromCharCode(10);
    const lineSeparator = String.fromCharCode(0x2028);
    const nul = String.fromCharCode(0);
    const projectName = `Pro:ject${newline}#tag "quoted"`;
    const sourceTitle = `Line one${newline}---${newline}source: fake #'"${lineSeparator}${nul}`;
    const expectedSourceTitle = sourceTitle.replace(nul, "");
    const eventDate = `not a date${newline}status: fake #${lineSeparator}`;
    const project = store.addProject(projectName);
    const source = store.addSource({ kind: "file", title: sourceTitle });
    const saved = store.save({
      kind: "note",
      text: "Text after the front matter.",
      origin: "said",
      sourceId: source,
      projectId: project,
      eventDate,
    });

    const out = join(root, "out");
    exportAll(store, out, { as: "notes" });
    const note = findNote(out, saved.id);
    assert.equal(note.props.project, projectName);
    assert.equal(note.props.source, expectedSourceTitle);
    assert.equal(note.props.said, eventDate);
    assert.equal(note.props.kind, "note");
    assert.equal(note.props.status, "current");
    assert.equal(note.body, "Text after the front matter.");
    assert.equal(note.raw.includes(`${newline}status: fake`), false);
    assert.equal(note.raw.includes(lineSeparator), false);
  } finally {
    store.close();
  }
});

test("a file or non-empty export target is refused and left untouched", (t) => {
  const root = tempRoot(t);
  const { store } = makeStore(root);
  try {
    const fileTarget = join(root, "already-a-file");
    writeFileSync(fileTarget, "plain file", "utf8");
    assert.throws(() => exportAll(store, fileTarget, { as: "notes" }), /The export folder is not a folder\.$/);
    assert.equal(readFileSync(fileTarget, "utf8"), "plain file");

    const nonEmpty = join(root, "non-empty");
    mkdirSync(nonEmpty);
    writeFileSync(join(nonEmpty, "keep.txt"), "keep me", "utf8");
    assert.throws(() => exportAll(store, nonEmpty, { as: "notes" }), /The export folder is not empty\.$/);
    assert.deepEqual(readdirSync(nonEmpty), ["keep.txt"]);
    assert.equal(readFileSync(join(nonEmpty, "keep.txt"), "utf8"), "keep me");
  } finally {
    store.close();
  }
});

// Fault: a database error beginning with "The " was passed through instead of a plain refusal.
test("a table-less, closed or failing record gives the plain read error and writes nothing", (t) => {
  const root = tempRoot(t);

  const memory = new DatabaseSync(":memory:");
  try {
    const out = join(root, "no-tables");
    assert.throws(
      () => exportAll(memory, out, { as: "notes" }),
      /The record could not be read\.$/,
    );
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
    () => exportAll(failing as never, failingOut, { as: "notes" }),
    (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.equal(error.message, "The record could not be read.");
      return true;
    },
  );
  assert.equal(existsSync(failingOut), false);

  const closingRoot = join(root, "closed");
  mkdirSync(closingRoot);
  const closing = new RecordStore({
    path: join(closingRoot, "record.sqlite"),
    now: clock(),
  });
  closing.close();
  const closedOut = join(root, "closed-out");
  assert.throws(
    () => exportAll(closing, closedOut, { as: "notes" }),
    /The record could not be read\.$/,
  );
  assert.equal(existsSync(closedOut), false);
});

test("a target that cannot be written or read is refused with a plain error", (t) => {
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

    const blocker = join(root, "blocker");
    writeFileSync(blocker, "not a folder", "utf8");
    const blockedOut = join(blocker, "out");
    assert.throws(
      () => exportAll(store, blockedOut, { as: "notes" }),
      /The export folder cannot be written\.$/,
    );
    assert.equal(existsSync(blockedOut), false);

    const canEnforcePermissions = typeof process.getuid === "function" && process.getuid() !== 0;
    if (canEnforcePermissions) {
      const lockedParent = join(root, "locked-parent");
      mkdirSync(lockedParent);
      chmodSync(lockedParent, 0o000);
      try {
        assert.throws(
          () => exportAll(store, join(lockedParent, "out"), { as: "notes" }),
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
          () => exportAll(store, lockedTarget, { as: "notes" }),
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
          () => exportAll(store, readonlyOut, { as: "notes" }),
          /The export folder cannot be written\.$/,
        );
        assert.deepEqual(readdirSync(readonlyOut), []);
      } finally {
        chmodSync(readonlyOut, 0o700);
      }
    }
  } finally {
    store.close();
  }
});
