import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readPack } from "../src/packs/read-pack.ts";

function makeDir(t: { after: (fn: () => void) => void }): string {
  const dir = mkdtempSync(join(tmpdir(), "agnti-pack-skips-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function readNotes(t: { after: (fn: () => void) => void }, text: string) {
  const dir = makeDir(t);
  writeFileSync(join(dir, "notes.md"), text);
  writeFileSync(
    join(dir, "pack.json"),
    JSON.stringify({
      name: "Skips pack",
      project: null,
      life: "personal",
      confidential: false,
      files: [{ path: "notes.md", kind: "note" }],
    }),
  );
  return readPack(dir).files[0].items;
}

test("a list in front matter gives no items", (t) => {
  const items = readNotes(t, "---\ntags:\n- garden\n- home\n---\n# Title\n");
  assert.deepEqual(items, []);
});

test("an item after front matter keeps its true line number", (t) => {
  const items = readNotes(
    t,
    "---\ntitle: Notes\ntags:\n- garden\n...\n\n- Real item\n",
  );
  assert.deepEqual(items, [
    { file: "notes.md", line: 7, kind: "note", text: "Real item" },
  ]);
});

test("front matter that does not start on the first line skips nothing", (t) => {
  const items = readNotes(t, "# Title\n---\n- Kept\n---\n- Also kept\n");
  assert.deepEqual(items, [
    { file: "notes.md", line: 3, kind: "note", text: "Kept" },
    { file: "notes.md", line: 5, kind: "note", text: "Also kept" },
  ]);
});

test("front matter that is never closed skips nothing", (t) => {
  const items = readNotes(t, "---\ntags:\n- garden\n- real item\n");
  assert.deepEqual(items, [
    { file: "notes.md", line: 3, kind: "note", text: "garden" },
    { file: "notes.md", line: 4, kind: "note", text: "real item" },
  ]);
});

test("a list line inside a backtick block gives no item", (t) => {
  const items = readNotes(
    t,
    "- Before\n```\n- hidden\n  continued\n```\n- After\n",
  );
  assert.deepEqual(items, [
    { file: "notes.md", line: 1, kind: "note", text: "Before" },
    { file: "notes.md", line: 6, kind: "note", text: "After" },
  ]);
});

test("a list line inside a tilde block gives no item", (t) => {
  const items = readNotes(t, "- Before\n~~~\n- hidden\n~~~\n- After\n");
  assert.deepEqual(items, [
    { file: "notes.md", line: 1, kind: "note", text: "Before" },
    { file: "notes.md", line: 5, kind: "note", text: "After" },
  ]);
});

test("backtick blocks are not closed by tildes", (t) => {
  const items = readNotes(t, "- Kept\n```\n~~~\n- still hidden\n```\n- Shown\n");
  assert.deepEqual(items, [
    { file: "notes.md", line: 1, kind: "note", text: "Kept" },
    { file: "notes.md", line: 6, kind: "note", text: "Shown" },
  ]);
});

test("an unclosed block skips to the end of the file", (t) => {
  const items = readNotes(t, "- First\n- Second\n```\n- hidden\n- also hidden\n");
  assert.deepEqual(items, [
    { file: "notes.md", line: 1, kind: "note", text: "First" },
    { file: "notes.md", line: 2, kind: "note", text: "Second" },
  ]);
});

test("an item straight after a closing line is read", (t) => {
  const items = readNotes(t, "- First\n- Second\n```\n- hidden\n```\n- Third\n");
  assert.deepEqual(items, [
    { file: "notes.md", line: 1, kind: "note", text: "First" },
    { file: "notes.md", line: 2, kind: "note", text: "Second" },
    { file: "notes.md", line: 6, kind: "note", text: "Third" },
  ]);
});

test("a file with Windows line ends behaves the same", (t) => {
  const items = readNotes(
    t,
    "---\r\ntags:\r\n- garden\r\n---\r\n- Kept\r\n```\r\n- hidden\r\n```\r\n- After\r\n",
  );
  assert.deepEqual(items, [
    { file: "notes.md", line: 5, kind: "note", text: "Kept" },
    { file: "notes.md", line: 9, kind: "note", text: "After" },
  ]);
});
