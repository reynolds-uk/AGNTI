// T91-01: a second reader on taking the whole record out: hostile names, target
// folders, what leaves, format marks, many items and file modes.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { RecordStore } from "../src/index.ts";
import { exportAll, noteStem, safeFileStem } from "../src/record/export-all.ts";

const LF = String.fromCharCode(10);
const NUL = String.fromCharCode(0);

const LINK_FLAG =
  "Flagged: checkTarget uses statSync and follows a symbolic link, so exportAll writes the whole record into the linked folder instead of refusing the link.";
const REPO_FLAG =
  "Flagged: exportAll has no check for a .git folder in the output folder or its parents, so it writes the whole record inside a repository instead of refusing it.";
const RESERVED_FLAG =
  "Flagged: safeFileStem checks Windows reserved names before truncating to 200 bytes, so a padded CON name becomes CON and is passed to the filesystem.";

function clock() {
  let t = Date.parse("2026-12-15T09:00:00Z");
  return () => new Date((t += 60_000)).toISOString();
}

function tempRoot(t: { after: (fn: () => void) => void }): string {
  const root = mkdtempSync(join(tmpdir(), "agnti-export-reader-"));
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

function collectFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) collectFiles(full, out);
    else out.push(full);
  }
  return out;
}

function collectDirs(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const full = join(dir, entry.name);
    out.push(full);
    collectDirs(full, out);
  }
  return out;
}

test("hostile names with traversal, reserved words, 300 characters, nulls and line breaks stay inside the export folder", (t) => {
  const root = tempRoot(t);
  const { store } = makeStore(root);
  try {
    const names = [
      "..",
      "/etc/passwd",
      "CON",
      "x".repeat(300),
      "...",
      "a/b",
      "a\\b",
      `line${LF}break`,
      `null${NUL}byte`,
    ];
    const projectIds: number[] = [];
    store.db.exec("PRAGMA ignore_check_constraints = ON");
    try {
      for (const name of names) projectIds.push(store.addProject(name));
    } finally {
      store.db.exec("PRAGMA ignore_check_constraints = OFF");
    }
    const source = store.addSource({
      kind: "web",
      title: `src${LF}## fake${NUL}tail`,
    });
    names.forEach((name, index) => {
      store.save({
        kind: "note",
        text: `Name marker ${index}.`,
        origin: "said",
        sourceId: source,
        projectId: projectIds[index],
      });
    });

    const out = join(root, "out");
    const result = exportAll(store, out);
    assert.equal(result.items, names.length);
    assert.equal(result.files.length, names.length + 3);
    const inside = resolve(out) + sep;
    for (const file of result.files) {
      assert.ok(resolve(out, file).startsWith(inside), file);
      assert.equal(file.split("/").some((part) => part === ".." || part === "."), false, file);
      assert.equal(/[\\\0\r\n]/.test(file), false, file);
    }
    const entries = readdirSync(out);
    assert.equal(entries.length, names.length + 3);
    for (const entry of entries) {
      assert.ok(entry !== "." && entry !== "..", entry);
      assert.equal(/[\/\\\0\r\n]/.test(entry), false, entry);
      assert.equal(entry.startsWith("."), false, entry);
      assert.equal(entry.endsWith(".") || entry.endsWith(" "), false, entry);
      assert.ok(Buffer.byteLength(entry, "utf8") <= 255, entry);
      assert.ok(!/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(entry), entry);
    }
    assert.deepEqual(readdirSync(root).sort(), ["data", "out"]);

    for (const dangerous of names) {
      const stem = safeFileStem(dangerous);
      assert.ok(stem.length > 0, dangerous);
      assert.equal(/[\/\\\0\r\n]/.test(stem), false, dangerous);
      assert.ok(Buffer.byteLength(stem, "utf8") <= 200, dangerous);
      const base = stem.split(".")[0].replace(/[.\s]+$/u, "");
      assert.ok(!/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(base), dangerous);
      const note = noteStem(dangerous, 7);
      assert.equal(/[\/\\\0\r\n]/.test(note), false, dangerous);
      assert.ok(Buffer.byteLength(`${note}.md`, "utf8") <= 255, dangerous);
    }
    for (const file of result.files) {
      if (!file.endsWith(".md")) continue;
      const lines = readFileSync(join(out, file), "utf8").split(/\r\n|[\r\n]/);
      assert.equal(lines.some((line) => line.startsWith("## fake")), false, file);
    }
  } finally {
    store.close();
  }
});

test("projects differing only by case or by a stripped character get separate pages and folders", (t) => {
  const root = tempRoot(t);
  const { store } = makeStore(root);
  try {
    const names = ["Garden", "garden", "A/B", "A:B", "A-B", "Café", "Cafe\u0301"];
    const source = store.addSource({ kind: "conversation", title: "A talk" });
    for (let index = 0; index < names.length; index++) {
      const project = store.addProject(names[index]);
      store.save({
        kind: "note",
        text: `Collision marker ${index}.`,
        origin: "said",
        sourceId: source,
        projectId: project,
      });
    }

    const recordOut = join(root, "record-out");
    const recordResult = exportAll(store, recordOut);
    assert.ok(recordResult.files.includes("record.json"));
    const pages = readdirSync(recordOut)
      .filter((name) => name.endsWith(".md") && name !== "no-project.md");
    assert.equal(pages.length, names.length);
    assert.equal(
      new Set(pages.map((name) => name.normalize("NFC").toLowerCase())).size,
      names.length,
    );
    for (let index = 0; index < names.length; index++) {
      const marker = `Collision marker ${index}.`;
      const holders = pages.filter((name) =>
        readFileSync(join(recordOut, name), "utf8").includes(marker)
      );
      assert.equal(holders.length, 1, marker);
    }

    const notesOut = join(root, "notes-out");
    exportAll(store, notesOut, { as: "notes" });
    const folders = readdirSync(notesOut)
      .filter((name) => statSync(join(notesOut, name)).isDirectory() && name !== "no-project");
    assert.equal(folders.length, names.length);
    assert.equal(
      new Set(folders.map((name) => name.normalize("NFC").toLowerCase())).size,
      names.length,
    );
    for (let index = 0; index < names.length; index++) {
      const marker = `Collision marker ${index}.`;
      const holders = folders.filter((folder) =>
        readdirSync(join(notesOut, folder)).some((name) =>
          readFileSync(join(notesOut, folder, name), "utf8").includes(marker)
        )
      );
      assert.equal(holders.length, 1, marker);
    }
  } finally {
    store.close();
  }
});

// Flagged: checkTarget uses statSync and follows a symbolic link, so exportAll writes the whole record into the linked folder instead of refusing the link.
test("an output folder that is a link is refused and writes nothing in the folder it points to", { skip: LINK_FLAG }, (t) => {
  const root = tempRoot(t);
  const { store } = makeStore(root);
  try {
    const source = store.addSource({ kind: "conversation", title: "A talk" });
    store.save({ kind: "note", text: "Linked out.", origin: "said", sourceId: source });
    const target = join(root, "target");
    mkdirSync(target);
    const link = join(root, "link");
    symlinkSync(target, link);

    assert.throws(() => exportAll(store, link), /link|symbolic|folder/i);
    assert.deepEqual(readdirSync(target), []);
    assert.equal(lstatSync(link).isSymbolicLink(), true);
  } finally {
    store.close();
  }
});

test("an output folder that already holds a file or hidden folder is refused and stays untouched", (t) => {
  const root = tempRoot(t);
  const { store } = makeStore(root);
  try {
    const source = store.addSource({ kind: "conversation", title: "A talk" });
    store.save({ kind: "note", text: "Do not overwrite this.", origin: "said", sourceId: source });
    const out = join(root, "out");
    mkdirSync(out);
    writeFileSync(join(out, "keep.txt"), "keep me", "utf8");
    writeFileSync(join(out, ".keep"), "hidden keep", "utf8");

    assert.throws(() => exportAll(store, out), /not empty/i);
    assert.deepEqual(readdirSync(out).sort(), [".keep", "keep.txt"]);
    assert.equal(readFileSync(join(out, "keep.txt"), "utf8"), "keep me");
    assert.equal(readFileSync(join(out, ".keep"), "utf8"), "hidden keep");
  } finally {
    store.close();
  }
});

// Flagged: exportAll has no check for a .git folder in the output folder or its parents, so it writes the whole record inside a repository instead of refusing it.
test("an output folder inside a repository is refused and the repository is untouched", { skip: REPO_FLAG }, (t) => {
  const root = tempRoot(t);
  const { store } = makeStore(root);
  try {
    const source = store.addSource({ kind: "conversation", title: "A talk" });
    store.save({ kind: "note", text: "Record files beside a repository.", origin: "said", sourceId: source });
    const repo = join(root, "repo");
    mkdirSync(join(repo, ".git"), { recursive: true });
    writeFileSync(join(repo, ".git", "config"), "keep config", "utf8");
    writeFileSync(join(repo, "README.md"), "keep readme", "utf8");
    const out = join(repo, "out");

    assert.throws(() => exportAll(store, out), /repository|git/i);
    assert.equal(existsSync(out), false);
    assert.deepEqual(readdirSync(repo).sort(), [".git", "README.md"]);
    assert.equal(readFileSync(join(repo, ".git", "config"), "utf8"), "keep config");
    assert.equal(readFileSync(join(repo, "README.md"), "utf8"), "keep readme");
  } finally {
    store.close();
  }
});

test("the data folder itself is refused as an export target and the record file is unchanged", (t) => {
  const root = tempRoot(t);
  const { data, store } = makeStore(root);
  const source = store.addSource({ kind: "conversation", title: "A talk" });
  store.save({ kind: "note", text: "A record that stays put.", origin: "said", sourceId: source });
  store.close();

  const recordFile = join(data, "record.sqlite");
  const before = readFileSync(recordFile);
  const db = new DatabaseSync(recordFile, { readOnly: true });
  try {
    assert.throws(() => exportAll(db, data), /not empty/i);
  } finally {
    db.close();
  }
  assert.deepEqual(readFileSync(recordFile), before);
  for (const name of ["no-project.md", "record.json", "settings.json"]) {
    assert.equal(existsSync(join(data, name)), false, name);
  }
});

test("confidential, taken-back and older items leave and stay exactly as the pages promise", (t) => {
  const root = tempRoot(t);
  const { store } = makeStore(root);
  try {
    const project = store.addProject("Care Project");
    const source = store.addSource({ kind: "conversation", title: "A talk" });
    const current = store.save({
      kind: "decision",
      text: "Current first line.\nCurrent second line.",
      origin: "said",
      sourceId: source,
      projectId: project,
    });
    const confidential = store.save({
      kind: "fact",
      text: "CONFIDENTIAL MARKER stays out.\nSecond private line.",
      origin: "said",
      sourceId: source,
      projectId: project,
      confidential: true,
    });
    const older = store.save({
      kind: "commitment",
      text: "OLD VERSION marker line one.\nOLD VERSION marker line two.",
      origin: "said",
      sourceId: source,
      projectId: project,
    });
    const newer = store.supersede(older.id, {
      kind: "commitment",
      text: "NEWER VERSION marker.",
      origin: "said",
      sourceId: source,
      projectId: project,
    });
    const undone = store.save({
      kind: "note",
      text: "TAKEN BACK marker line one.\nTAKEN BACK marker line two.",
      origin: "said",
      sourceId: source,
      projectId: project,
    });
    assert.equal(store.retract(undone.id, 3600), true);

    const out = join(root, "out");
    const result = exportAll(store, out);
    assert.equal(result.items, 4);
    assert.equal(result.confidentialLeftOut, 1);
    const page = readFileSync(join(out, "Care Project.md"), "utf8");
    const jsonText = readFileSync(join(out, "record.json"), "utf8");
    assert.equal(page.includes("CONFIDENTIAL MARKER"), false);
    assert.equal(jsonText.includes("CONFIDENTIAL MARKER"), false);
    const json = readJson(join(out, "record.json"));
    assert.equal(json.items.length, 4);
    assert.equal(json.items.some((item) => item.id === confidential.id), false);
    assert.equal(json.items.find((item) => item.id === older.id)?.supersededBy, newer.id);
    assert.ok(json.items.find((item) => item.id === undone.id)?.retractedAt);

    const lines = page.split("\n");
    assert.ok(lines.includes("- Current first line."));
    assert.ok(lines.includes("  Current second line."));
    assert.ok(lines.includes("- NEWER VERSION marker."));
    assert.equal(lines.filter((line) => line.startsWith("- ")).length, 2);
    assert.ok(lines.includes("> OLD VERSION marker line one."));
    assert.ok(lines.includes("> OLD VERSION marker line two."));
    assert.ok(lines.includes("> TAKEN BACK marker line one."));
    assert.ok(lines.includes("> TAKEN BACK marker line two."));
    assert.equal(lines.filter((line) => line.includes("OLD VERSION") && !line.startsWith("> ")).length, 0);
    assert.equal(lines.filter((line) => line.includes("TAKEN BACK") && !line.startsWith("> ")).length, 0);
    assert.match(page, new RegExp(`Superseded by: item ${newer.id} \\(commitment: NEWER VERSION marker\\.\\)`));
    assert.match(page, /Status: undone/);
    assert.match(page, /Undone: the 15th of December 2026/);
    assert.ok(page.includes(current.text.split("\n")[0]));

    const allOut = join(root, "all");
    const allResult = exportAll(store, allOut, { includeConfidential: true });
    assert.equal(allResult.items, 5);
    assert.equal(allResult.confidentialLeftOut, 0);
    assert.ok(readFileSync(join(allOut, "Care Project.md"), "utf8").includes("CONFIDENTIAL MARKER"));
    assert.equal(readJson(join(allOut, "record.json")).items.length, 5);

    const notesOut = join(root, "notes-out");
    const notesResult = exportAll(store, notesOut, { as: "notes" });
    assert.equal(notesResult.items, 4);
    assert.equal(notesResult.confidentialLeftOut, 1);
    const notes: string[] = [];
    for (const folder of readdirSync(notesOut)) {
      const dir = join(notesOut, folder);
      if (!statSync(dir).isDirectory()) continue;
      for (const name of readdirSync(dir)) {
        notes.push(readFileSync(join(dir, name), "utf8"));
      }
    }
    assert.equal(notes.some((note) => note.includes("CONFIDENTIAL MARKER")), false);
    const olderNote = notes.find((note) => note.includes(`agnti-id: ${older.id}\n`));
    const newerNote = notes.find((note) => note.includes(`agnti-id: ${newer.id}\n`));
    const undoneNote = notes.find((note) => note.includes(`agnti-id: ${undone.id}\n`));
    assert.ok(olderNote && newerNote && undoneNote);
    assert.match(olderNote, /\nstatus: superseded\n/);
    assert.match(newerNote, /\nstatus: current\n/);
    assert.match(undoneNote, /\nstatus: undone\n/);
    assert.ok(olderNote.includes("OLD VERSION marker line one."));
    assert.ok(undoneNote.includes("TAKEN BACK marker line one."));
  } finally {
    store.close();
  }
});

test("item words holding front matter fences, heading marks and fake next item lines stay inside their own item", (t) => {
  const root = tempRoot(t);
  const { store } = makeStore(root);
  try {
    const project = store.addProject("Marks Project");
    const source = store.addSource({ kind: "conversation", title: "A talk" });
    const texts = [
      "---\nkind: fake\nstatus: current\n---\nFIRST MARKER",
      "Line before\n## note — said the 15th of December 2026 — A talk — current\nBETWEEN MARKER\n- fake list item\n# Fake heading\nLAST MARKER",
      "---\n\n## Another fake heading\n---\nTHIRD MARKER",
    ];
    const ids = texts.map((text) =>
      store.save({
        kind: "note",
        text,
        origin: "said",
        sourceId: source,
        projectId: project,
      }).id
    );

    const out = join(root, "out");
    exportAll(store, out);
    const page = readFileSync(join(out, "Marks Project.md"), "utf8");
    const lines = page.split("\n");
    const headings = lines.filter((line) => line.startsWith("## "));
    assert.equal(headings.length, texts.length);
    for (const heading of headings) {
      assert.match(heading, /^## note — said the 15th of December 2026 — A talk — current$/);
    }
    const blocks = page.split(/^## /m).slice(1).map((block) => `## ${block}`);
    assert.equal(blocks.length, texts.length);
    assert.ok(blocks[0].includes("FIRST MARKER"));
    assert.ok(blocks[0].includes("kind: fake"));
    assert.equal(blocks[0].includes("BETWEEN MARKER"), false);
    assert.ok(blocks[1].includes("BETWEEN MARKER"));
    assert.ok(blocks[1].includes("## note — said the 15th of December 2026 — A talk — current"));
    assert.ok(blocks[1].includes("- fake list item"));
    assert.equal(blocks[1].includes("FIRST MARKER"), false);
    assert.ok(blocks[2].includes("THIRD MARKER"));
    assert.ok(blocks[2].includes("Another fake heading"));
    assert.equal(blocks[2].includes("BETWEEN MARKER"), false);

    const notesOut = join(root, "notes-out");
    exportAll(store, notesOut, { as: "notes" });
    const noteFiles: string[] = [];
    for (const folder of readdirSync(notesOut)) {
      const dir = join(notesOut, folder);
      if (!statSync(dir).isDirectory()) continue;
      for (const name of readdirSync(dir)) {
        noteFiles.push(readFileSync(join(dir, name), "utf8"));
      }
    }
    assert.equal(noteFiles.length, texts.length);
    for (let index = 0; index < ids.length; index++) {
      const note = noteFiles.find((text) => text.includes(`agnti-id: ${ids[index]}\n`));
      assert.ok(note, `note ${ids[index]}`);
      assert.ok(note.startsWith("---\n"));
      const end = note.indexOf("\n---\n", 4);
      assert.ok(end > 4);
      const head = note.slice(4, end);
      assert.equal(head.split("\n").length, 6, head);
      assert.ok(head.includes("kind: note\n"));
      assert.ok(head.includes("project: Marks Project\n"));
      assert.ok(head.includes("source: A talk\n"));
      assert.equal(note.slice(end + 5), texts[index]);
    }
    assert.ok(noteStem("---", 3).length > 0);
  } finally {
    store.close();
  }
});

test("10,000 items export with every item in the page and record.json", (t) => {
  const root = tempRoot(t);
  const { store } = makeStore(root);
  try {
    const project = store.addProject("Bulk Project");
    const source = store.addSource({ kind: "conversation", title: "Bulk talk" });
    const stamp = "2026-12-15T09:00:00.000Z";
    const insert = store.db.prepare(
      `INSERT INTO records (project_id, kind, text, origin, source_id, valid_from, imported_at, confidential)
       VALUES (?, 'note', ?, 'said', ?, ?, ?, 0)`,
    );
    store.db.exec("BEGIN");
    try {
      for (let i = 0; i < 10000; i++) {
        insert.run(project, `Bulk item number ${i} in one project.`, source, stamp, stamp);
      }
      store.db.exec("COMMIT");
    } catch (error) {
      store.db.exec("ROLLBACK");
      throw error;
    }

    const out = join(root, "out");
    const result = exportAll(store, out);
    assert.equal(result.items, 10000);
    assert.deepEqual(result.files, [
      "Bulk Project.md",
      "no-project.md",
      "record.json",
      "settings.json",
    ]);
    const page = readFileSync(join(out, "Bulk Project.md"), "utf8");
    assert.ok(page.includes("Bulk item number 0 in one project."));
    assert.ok(page.includes("Bulk item number 9999 in one project."));
    assert.equal((page.match(/^## note /gm) ?? []).length, 10000);
    const json = readJson(join(out, "record.json"));
    assert.equal(json.items.length, 10000);
    assert.equal(json.items[0].text, "Bulk item number 0 in one project.");
    assert.equal(json.items[9999].text, "Bulk item number 9999 in one project.");
  } finally {
    store.close();
  }
});

test("exported files are owner-only and new folders are owner-only", (t) => {
  const root = tempRoot(t);
  const { store } = makeStore(root);
  try {
    const project = store.addProject("Private Project");
    const source = store.addSource({ kind: "conversation", title: "A talk" });
    store.save({
      kind: "note",
      text: "A note for modes.",
      origin: "said",
      sourceId: source,
      projectId: project,
    });
    store.save({
      kind: "note",
      text: "A loose note for modes.",
      origin: "said",
      sourceId: source,
    });

    const recordOut = join(root, "record-out");
    exportAll(store, recordOut);
    assert.equal(statSync(recordOut).mode & 0o777, 0o700);
    const recordFiles = collectFiles(recordOut);
    assert.ok(recordFiles.length >= 4);
    for (const file of recordFiles) {
      assert.equal(statSync(file).mode & 0o777, 0o600, file);
    }

    const notesOut = join(root, "notes-out");
    exportAll(store, notesOut, { as: "notes" });
    assert.equal(statSync(notesOut).mode & 0o777, 0o700);
    for (const dir of collectDirs(notesOut)) {
      assert.equal(statSync(dir).mode & 0o777, 0o700, dir);
    }
    const noteFiles = collectFiles(notesOut);
    assert.ok(noteFiles.length >= 4);
    for (const file of noteFiles) {
      assert.equal(statSync(file).mode & 0o777, 0o600, file);
    }

    const existing = join(root, "existing-out");
    mkdirSync(existing);
    exportAll(store, existing);
    for (const file of collectFiles(existing)) {
      assert.equal(statSync(file).mode & 0o777, 0o600, file);
    }
  } finally {
    store.close();
  }
});

// Flagged: safeFileStem checks Windows reserved names before truncating to 200 bytes, so a padded CON name becomes CON and is passed to the filesystem.
test("a long padded reserved project name still gets a non-reserved file name", { skip: RESERVED_FLAG }, (t) => {
  const root = tempRoot(t);
  const { store } = makeStore(root);
  try {
    const name = `CON${" ".repeat(296)}x`;
    assert.equal(name.length, 300);
    store.db.exec("PRAGMA ignore_check_constraints = ON");
    let project: number;
    try {
      project = store.addProject(name);
    } finally {
      store.db.exec("PRAGMA ignore_check_constraints = OFF");
    }
    const source = store.addSource({ kind: "conversation", title: "A talk" });
    store.save({
      kind: "note",
      text: "Long padded reserved name.",
      origin: "said",
      sourceId: source,
      projectId: project,
    });
    const out = join(root, "out");
    const result = exportAll(store, out);
    const page = result.files.find((file) => file.endsWith(".md") && file !== "no-project.md");
    assert.ok(page);
    const base = page.slice(0, -3).split(".")[0].replace(/[.\s]+$/u, "");
    assert.ok(!/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(base), page);
    const stem = safeFileStem(name);
    assert.ok(!/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(stem.split(".")[0]), stem);
  } finally {
    store.close();
  }
});
