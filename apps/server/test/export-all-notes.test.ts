import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { RecordStore } from "../src/index.ts";
import { exportAll, noteStem } from "../src/record/export-all.ts";

const CLI = fileURLToPath(new URL("../src/record/export-all-cli.ts", import.meta.url));
const PROPERTY = /^([a-z][a-z0-9-]*):(?: (.*))?$/;
const WIKILINK = /\[\[([^\]]+)\]\]/g;

function clock() {
  let t = Date.parse("2026-12-15T09:00:00Z");
  return () => new Date((t += 60_000)).toISOString();
}

function tempRoot(t: { after: (fn: () => void) => void }): string {
  const root = mkdtempSync(join(tmpdir(), "agnti-export-notes-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

function makeStore(root: string, now = clock()): { data: string; store: RecordStore } {
  const data = join(root, "data");
  mkdirSync(data, { recursive: true });
  return { data, store: new RecordStore({ path: join(data, "record.sqlite"), now }) };
}

function runCli(
  args: string[],
  dataDir?: string,
): { status: number | null; stdout: string; stderr: string } {
  const env: NodeJS.ProcessEnv = { ...process.env };
  if (dataDir === undefined) delete env.AGNTI_DATA_DIR;
  else env.AGNTI_DATA_DIR = dataDir;
  const result = spawnSync(
    process.execPath,
    ["--no-warnings=ExperimentalWarning", CLI, ...args],
    { encoding: "utf8", env },
  );
  return { status: result.status, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
}

function readJson(file: string): { format: number; schema: number; items: Record<string, unknown>[] } {
  return JSON.parse(readFileSync(file, "utf8")) as {
    format: number;
    schema: number;
    items: Record<string, unknown>[];
  };
}

/** A small plain-YAML front-matter parser, strict enough to catch broken blocks. */
function frontMatter(content: string): {
  props: Record<string, string>;
  body: string;
  raw: string;
} {
  assert.ok(content.startsWith("---\n"), "the file must start with a front-matter delimiter");
  const end = content.indexOf("\n---\n", 4);
  assert.ok(end > 4, "the front-matter block must close with ---");
  const raw = content.slice(4, end);
  const props: Record<string, string> = {};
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

function readNote(out: string, folder: string, name: string) {
  return frontMatter(readFileSync(join(out, folder, name), "utf8"));
}

function findNote(out: string, id: number): {
  folder: string;
  name: string;
  props: Record<string, string>;
  body: string;
} {
  for (const folder of readdirSync(out)) {
    if (!statSync(join(out, folder)).isDirectory()) continue;
    for (const name of noteFiles(out, folder)) {
      const note = readNote(out, folder, name);
      if (Number(note.props["agnti-id"]) === id) return { folder, name, ...note };
    }
  }
  assert.fail(`no note for item ${id}`);
}

function linksIn(body: string): string[] {
  return [...body.matchAll(WIKILINK)].map((match) => match[1]);
}

test("an empty record writes no notes, an empty no-project folder and record.json", (t) => {
  const root = tempRoot(t);
  const { data, store } = makeStore(root);
  const schema = store.schemaVersion();
  store.close();
  const out = join(root, "out");
  const db = new DatabaseSync(join(data, "record.sqlite"), { readOnly: true });
  let result;
  try {
    result = exportAll(db, out, { as: "notes" });
  } finally {
    db.close();
  }
  assert.deepEqual(result.files, ["record.json", "settings.json"]);
  assert.equal(result.items, 0);
  assert.equal(result.confidentialLeftOut, 0);
  assert.equal(result.format, 1);
  assert.equal(result.schema, schema);
  assert.deepEqual(readdirSync(out).sort(), ["no-project", "record.json", "settings.json"]);
  assert.deepEqual(readdirSync(join(out, "no-project")), []);
  assert.deepEqual(readJson(join(out, "record.json")), { format: 1, schema, items: [] });
  assert.equal(statSync(join(out, "record.json")).mode & 0o777, 0o600);
});

test("one note per item carries the six properties for every kind", (t) => {
  const root = tempRoot(t);
  const { store } = makeStore(root);
  try {
    const project = store.addProject("Garden Room");
    const source = store.addSource({ kind: "conversation", title: "Kitchen conversation" });
    const kinds = ["fact", "decision", "commitment", "note"] as const;
    const ids = kinds.map((kind, index) =>
      store.save({
        kind,
        text: `${kind} number ${index} in the garden.`,
        origin: "said",
        sourceId: source,
        projectId: project,
      }).id
    );
    const loose = store.save({
      kind: "note",
      text: "A loose thought.",
      origin: "said",
      sourceId: source,
    });

    const out = join(root, "out");
    const result = exportAll(store, out, { as: "notes", includeConfidential: true });
    assert.equal(result.items, 5);
    assert.equal(result.files.length, 7);
    assert.equal(readJson(join(out, "record.json")).items.length, 5);
    assert.equal(noteFiles(out, "Garden Room").length, 4);
    assert.equal(noteFiles(out, "no-project").length, 1);

    for (let index = 0; index < kinds.length; index++) {
      const note = findNote(out, ids[index]);
      assert.equal(note.folder, "Garden Room");
      assert.equal(note.props.kind, kinds[index]);
      assert.equal(note.props.project, "Garden Room");
      assert.equal(note.props.source, "Kitchen conversation");
      assert.equal(note.props.status, "current");
      assert.ok(!Number.isNaN(Date.parse(note.props.said)), note.props.said);
      assert.match(note.props.said, /^\d{4}-\d{2}-\d{2}T/);
      assert.equal(note.body, `${kinds[index]} number ${index} in the garden.`);
    }
    const looseNote = findNote(out, loose.id);
    assert.equal(looseNote.folder, "no-project");
    assert.equal(looseNote.props.project, "no-project");
    assert.equal(looseNote.props.kind, "note");
    assert.equal(looseNote.body, "A loose thought.");
  } finally {
    store.close();
  }
});

test("said is the ISO event date when set, or the ISO saved moment", (t) => {
  const root = tempRoot(t);
  const { store } = makeStore(root);
  try {
    const source = store.addSource({ kind: "conversation", title: "A talk" });
    const dated = store.save({
      kind: "fact",
      text: "Dated fact.",
      origin: "said",
      sourceId: source,
      eventDate: "2026-12-14T10:00:00.000Z",
    });
    const plain = store.save({
      kind: "fact",
      text: "Plain fact.",
      origin: "said",
      sourceId: source,
    });
    const out = join(root, "out");
    exportAll(store, out, { as: "notes" });
    assert.equal(findNote(out, dated.id).props.said, "2026-12-14T10:00:00.000Z");
    assert.equal(findNote(out, plain.id).props.said, plain.validFrom);
    assert.ok(!findNote(out, plain.id).raw.includes("the 15th"));
  } finally {
    store.close();
  }
});

test("source holds the source title or address, quoted when it has punctuation", (t) => {
  const root = tempRoot(t);
  const { store } = makeStore(root);
  try {
    const web = store.addSource({ kind: "web", title: "https://example.org/notes?a=1#top" });
    const quoted = store.addSource({ kind: "file", title: 'The "Main" page: facts #1' });
    const first = store.save({ kind: "note", text: "From the page.", origin: "said", sourceId: web });
    const second = store.save({ kind: "note", text: 'From "quotes".', origin: "said", sourceId: quoted });
    const out = join(root, "out");
    exportAll(store, out, { as: "notes" });
    assert.equal(findNote(out, first.id).props.source, "https://example.org/notes?a=1#top");
    assert.equal(findNote(out, second.id).props.source, 'The "Main" page: facts #1');
  } finally {
    store.close();
  }
});

test("text with dashes, colons, quotes and its own front matter keeps the YAML valid", (t) => {
  const root = tempRoot(t);
  const { store } = makeStore(root);
  try {
    const project = store.addProject('Notes: "with" #punctuation');
    const source = store.addSource({ kind: "conversation", title: "A: talk #1" });
    const texts = [
      "---\nkind: fake\nsaid: 2000-01-01\nproject: fake\n---\nReal body.",
      "A line with: colons, # hashes, 'single' and \"double\" quotes.",
      "---",
      "First line\n: indented: colon\n# hash heading\n---\n---",
      '  leading spaces and: "quoted" trailing  ',
    ];
    const saved = texts.map((text) =>
      store.save({ kind: "note", text, origin: "said", sourceId: source, projectId: project })
    );
    const out = join(root, "out");
    exportAll(store, out, { as: "notes" });
    const folders = readdirSync(out).filter((name) => statSync(join(out, name)).isDirectory());
    assert.equal(folders.length, 2);
    const projectFolder = folders.find((name) => name !== "no-project")!;
    assert.equal(noteFiles(out, projectFolder).length, 5);
    for (const item of saved) {
      const note = findNote(out, item.id);
      assert.equal(note.body, item.text);
      assert.equal(note.props.project, 'Notes: "with" #punctuation');
      assert.equal(note.props.source, "A: talk #1");
      assert.equal(note.props.status, "current");
    }
  } finally {
    store.close();
  }
});

test("a superseded note links to its replacement and the replacement links back", (t) => {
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
    const out = join(root, "out");
    exportAll(store, out, { as: "notes" });

    const oldNote = findNote(out, first.id);
    const newNote = findNote(out, second.id);
    assert.equal(oldNote.props.status, "superseded");
    assert.equal(newNote.props.status, "current");
    assert.deepEqual(linksIn(oldNote.body), [`${newNote.name}`]);
    assert.deepEqual(linksIn(newNote.body), [`${oldNote.name}`]);
    assert.ok(oldNote.body.startsWith(first.text));
    assert.ok(newNote.body.startsWith(second.text));
    for (const link of [...linksIn(oldNote.body), ...linksIn(newNote.body)]) {
      assert.ok(existsSync(join(out, oldNote.folder, link)), `broken link ${link}`);
    }
  } finally {
    store.close();
  }
});

test("links are left out when the other item is confidential and not exported", (t) => {
  const root = tempRoot(t);
  const { store } = makeStore(root);
  try {
    const source = store.addSource({ kind: "conversation", title: "A talk" });
    const first = store.save({
      kind: "fact",
      text: "An ordinary fact.",
      origin: "said",
      sourceId: source,
    });
    const second = store.supersede(first.id, {
      kind: "fact",
      text: "A confidential replacement.",
      origin: "said",
      sourceId: source,
      confidential: true,
    });

    const plain = join(root, "plain");
    const plainResult = exportAll(store, plain, { as: "notes" });
    assert.equal(plainResult.items, 1);
    assert.equal(plainResult.confidentialLeftOut, 1);
    const plainNote = findNote(plain, first.id);
    assert.equal(plainNote.props.status, "superseded");
    assert.deepEqual(linksIn(plainNote.body), []);
    assert.equal(noteFiles(plain, "no-project").length, 1);

    const all = join(root, "all");
    const allResult = exportAll(store, all, { as: "notes", includeConfidential: true });
    assert.equal(allResult.items, 2);
    assert.equal(allResult.confidentialLeftOut, 0);
    assert.deepEqual(linksIn(findNote(all, first.id).body), [findNote(all, second.id).name]);
    assert.deepEqual(linksIn(findNote(all, second.id).body), [findNote(all, first.id).name]);
  } finally {
    store.close();
  }
});

test("note names come from the first words of the text and the id, safe and short", (t) => {
  const root = tempRoot(t);
  const { store } = makeStore(root);
  try {
    const source = store.addSource({ kind: "conversation", title: "A talk" });
    const long = `A/B 🌿 ${"word ".repeat(60)} ending here.`;
    const first = store.save({ kind: "note", text: long, origin: "said", sourceId: source });
    const emoji = store.save({ kind: "note", text: "🌿/🌿 Only emoji and slashes / 🌿", origin: "said", sourceId: source });
    const out = join(root, "out");
    exportAll(store, out, { as: "notes" });

    const names = noteFiles(out, "no-project");
    assert.equal(names.length, 2);
    for (const name of names) {
      assert.ok(!name.startsWith("."), name);
      assert.ok(!name.includes("/") && !name.includes("\\"), name);
      assert.ok(!name.includes("🌿"), name);
      assert.ok(!name.includes(":"), name);
      assert.ok(Buffer.byteLength(name, "utf8") <= 150, name);
      assert.match(name, /-\d+\.md$/);
    }
    const firstNote = findNote(out, first.id);
    assert.equal(firstNote.name, `A-B-word-word-word-${first.id}.md`);
    assert.equal(firstNote.body, long);
    const emojiNote = findNote(out, emoji.id);
    assert.equal(emojiNote.name, `Only-emoji-and-slashes-${emoji.id}.md`);
    assert.equal(noteStem(long, first.id), `A-B-word-word-word-${first.id}`);
  } finally {
    store.close();
  }
});

test("two items with the same first words get distinct note files", (t) => {
  const root = tempRoot(t);
  const { store } = makeStore(root);
  try {
    const source = store.addSource({ kind: "conversation", title: "A talk" });
    const opening = "Exactly the same opening words here";
    const texts = [`${opening}, first version.`, `${opening}, second version.`, `${opening.toLowerCase()}, third version.`];
    const saved = texts.map((text) => store.save({ kind: "note", text, origin: "said", sourceId: source }));
    const out = join(root, "out");
    exportAll(store, out, { as: "notes" });

    const names = noteFiles(out, "no-project");
    assert.equal(names.length, 3);
    assert.equal(new Set(names.map((n) => n.toLowerCase())).size, 3);
    for (let index = 0; index < saved.length; index++) {
      const note = findNote(out, saved[index].id);
      assert.equal(note.body, texts[index]);
      assert.ok(note.name.endsWith(`-${saved[index].id}.md`), note.name);
    }
  } finally {
    store.close();
  }
});

test("one folder per project and one for no project group the notes correctly", (t) => {
  const root = tempRoot(t);
  const { store } = makeStore(root);
  try {
    const garden = store.addProject("Garden Room");
    const website = store.addProject("A/B");
    const same = store.addProject("A-B");
    const source = store.addSource({ kind: "conversation", title: "A talk" });
    store.save({ kind: "fact", text: "Garden fact.", origin: "said", sourceId: source, projectId: garden });
    store.save({ kind: "note", text: "Website note.", origin: "said", sourceId: source, projectId: website });
    store.save({ kind: "note", text: "Second project note.", origin: "said", sourceId: source, projectId: same });
    store.save({ kind: "note", text: "Loose note.", origin: "said", sourceId: source });

    const out = join(root, "out");
    const result = exportAll(store, out, { as: "notes" });
    const folders = readdirSync(out).filter((name) => statSync(join(out, name)).isDirectory());
    assert.equal(folders.length, 4);
    assert.ok(folders.includes("Garden Room"));
    assert.ok(folders.includes("no-project"));
    assert.ok(!folders.includes("A/B"));
    assert.equal(new Set(folders.map((f) => f.toLowerCase())).size, 4);
    assert.equal(result.files.filter((f) => f.includes("/")).length, 4);
    assert.ok(result.files.includes("record.json"));

    for (const folder of folders) {
      for (const name of noteFiles(out, folder)) {
        assert.equal(readNote(out, folder, name).props.project.startsWith(folder.split("-")[0]) || folder === "no-project", true);
      }
    }
    const texts = folders.flatMap((folder) => noteFiles(out, folder).map((name) => readNote(out, folder, name).body));
    assert.deepEqual(texts.sort(), ["Garden fact.", "Loose note.", "Second project note.", "Website note."]);
  } finally {
    store.close();
  }
});

test("confidential items are left out by default and included when asked", (t) => {
  const root = tempRoot(t);
  const { store } = makeStore(root);
  try {
    const source = store.addSource({ kind: "conversation", title: "A talk" });
    store.save({ kind: "fact", text: "Ordinary fact.", origin: "said", sourceId: source });
    const secret = store.save({
      kind: "fact",
      text: "Private gate code fact.",
      origin: "said",
      sourceId: source,
      confidential: true,
    });

    const plain = join(root, "plain");
    const plainResult = exportAll(store, plain, { as: "notes" });
    assert.equal(plainResult.items, 1);
    assert.equal(plainResult.confidentialLeftOut, 1);
    assert.deepEqual(noteFiles(plain, "no-project").length, 1);
    assert.equal(readFileSync(join(plain, "record.json"), "utf8").includes("Private gate code"), false);

    const all = join(root, "all");
    const allResult = exportAll(store, all, { as: "notes", includeConfidential: true });
    assert.equal(allResult.items, 2);
    assert.equal(allResult.confidentialLeftOut, 0);
    assert.equal(noteFiles(all, "no-project").length, 2);
    assert.equal(findNote(all, secret.id).body, "Private gate code fact.");
    assert.equal(readJson(join(all, "record.json")).items.length, 2);
  } finally {
    store.close();
  }
});

test("record.json is unchanged between the record and notes shapes", (t) => {
  const root = tempRoot(t);
  const { data, store } = makeStore(root);
  const source = store.addSource({ kind: "conversation", title: "A talk" });
  const first = store.save({ kind: "note", text: "First note.", origin: "said", sourceId: source });
  store.supersede(first.id, { kind: "note", text: "Second note.", origin: "said", sourceId: source });
  store.close();

  const db = new DatabaseSync(join(data, "record.sqlite"), { readOnly: true });
  const recordOut = join(root, "record-shape");
  const notesOut = join(root, "notes-shape");
  try {
    exportAll(db, recordOut, { includeConfidential: true });
    exportAll(db, notesOut, { includeConfidential: true, as: "notes" });
  } finally {
    db.close();
  }
  assert.deepEqual(
    readJson(join(recordOut, "record.json")),
    readJson(join(notesOut, "record.json")),
  );
});

test("undone items get status undone and keep their text exactly", (t) => {
  const root = tempRoot(t);
  const { store } = makeStore(root);
  try {
    const source = store.addSource({ kind: "conversation", title: "A talk" });
    const undone = store.save({ kind: "note", text: "Paint the fence: green.", origin: "said", sourceId: source });
    assert.equal(store.retract(undone.id, 3600), true);
    const out = join(root, "out");
    exportAll(store, out, { as: "notes" });
    const note = findNote(out, undone.id);
    assert.equal(note.props.status, "undone");
    assert.equal(note.body, "Paint the fence: green.");
  } finally {
    store.close();
  }
});

test("--as notes on the command writes the notes and prints one line per file", (t) => {
  const root = tempRoot(t);
  const { data, store } = makeStore(root);
  try {
    const project = store.addProject("Garden Room");
    const source = store.addSource({ kind: "conversation", title: "A talk" });
    const saved = store.save({
      kind: "note",
      text: "Visible note.",
      origin: "said",
      sourceId: source,
      projectId: project,
    });
    store.save({
      kind: "note",
      text: "Hidden confidential note.",
      origin: "said",
      sourceId: source,
      confidential: true,
    });
    const out = join(root, "out");
    const result = runCli(["--to", out, "--as", "notes"], data);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, "");
    const lines = result.stdout.trim().split("\n");
    assert.equal(lines.length, 4);
    assert.equal(lines[0], `wrote Garden Room/${findNote(out, saved.id).name}`);
    assert.equal(lines[1], "wrote record.json");
    assert.equal(lines[2], "wrote settings.json");
    assert.equal(lines[3], "exported 3 files, 1 items, 1 confidential left out");
    assert.ok(!result.stdout.includes(root));
    assert.ok(!result.stderr.includes(root));
    assert.equal(statSync(join(out, "Garden Room", findNote(out, saved.id).name)).mode & 0o777, 0o600);

    const other = join(root, "other");
    const equalResult = runCli([`--to=${other}`, "--as=notes", "--include-confidential"], data);
    assert.equal(equalResult.status, 0, equalResult.stderr);
    assert.equal(noteFiles(other, "no-project").length, 1);
    assert.match(equalResult.stdout.trim().split("\n").at(-1) ?? "", /^exported 4 files, 2 items$/);
  } finally {
    store.close();
  }
});

test("--help describes --as notes and bad --as values exit 2", (t) => {
  const root = tempRoot(t);
  const help = runCli(["--help"]);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /--as notes/);
  for (const args of [
    ["--to", join(root, "out"), "--as", "pdf"],
    ["--to", join(root, "out"), "--as"],
    ["--to", join(root, "out"), "--as="],
    ["--to", join(root, "out"), "--as", "notes", "--as", "record"],
    ["--to", join(root, "out"), "--as", "notes", "--unknown"],
  ]) {
    const result = runCli(args);
    assert.equal(result.status, 2, args.join(" "));
    assert.match(result.stderr, /^usage:/);
    assert.equal(result.stdout, "");
  }
  assert.equal(existsSync(join(root, "out")), false);
});

test("exporting as notes never changes the record file", (t) => {
  const root = tempRoot(t);
  const { data, store } = makeStore(root);
  const source = store.addSource({ kind: "conversation", title: "A talk" });
  store.save({ kind: "note", text: "Leave this record as it is.", origin: "said", sourceId: source });
  store.close();

  const recordFile = join(data, "record.sqlite");
  const checksum = () => createHash("sha256").update(readFileSync(recordFile)).digest("hex");
  const before = checksum();
  const out = join(root, "out");
  const result = runCli(["--to", out, "--as", "notes"], data);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(checksum(), before);
  assert.equal(existsSync(join(out, "record.json")), true);
});

test("project names that look like export files do not collide with record.json", (t) => {
  const root = tempRoot(t);
  const { store } = makeStore(root);
  try {
    const project = store.addProject("record.json");
    const source = store.addSource({ kind: "conversation", title: "A talk" });
    store.save({ kind: "note", text: "record.json is a project name.", origin: "said", sourceId: source, projectId: project });
    const out = join(root, "out");
    const result = exportAll(store, out, { as: "notes" });
    assert.ok(result.files.includes("record.json"));
    assert.equal(statSync(join(out, "record.json")).isFile(), true);
    assert.equal(noteFiles(out, "record.json-1").length, 1);
    assert.equal(readNote(out, "record.json-1", noteFiles(out, "record.json-1")[0]).body, "record.json is a project name.");
  } finally {
    store.close();
  }
});
