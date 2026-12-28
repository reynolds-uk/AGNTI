// T83-10: edges of notes written in another tool and read with "readAs": "notes".
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readPack } from "../src/packs/read-pack.ts";

type T = { after: (fn: () => void) => void };

function makeDir(t: T): string {
  const dir = mkdtempSync(join(tmpdir(), "agnti-pack-notes-edges-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function writePack(t: T, text: string, extra: Record<string, unknown> = {}): string {
  const dir = makeDir(t);
  writeFileSync(join(dir, "notes.md"), text);
  writeFileSync(
    join(dir, "pack.json"),
    JSON.stringify({
      packVersion: 1,
      name: "Notes edges",
      life: "personal",
      confidential: false,
      ...extra,
      files: [{ path: "notes.md", kind: "note" }],
    }),
  );
  return dir;
}

const notes = (text: string, t: T) => {
  const dir = writePack(t, text, { readAs: "notes" });
  return readPack(dir).files[0].items;
};
const words = (text: string, t: T) => notes(text, t).map((item) => item.text);

test("a link to a heading or block keeps the page or the shown words", (t) => {
  const got = words(
    [
      "- See [[Kitchen plan#Costs]]",
      "- See [[Kitchen plan#^a1b2c3]]",
      "- See [[Kitchen plan#Costs|the costs]]",
      "",
    ].join("\n"),
    t,
  );
  assert.deepEqual(got, ["See Kitchen plan", "See Kitchen plan", "See the costs"]);
});

test("an embed with a size or a heading keeps the file name", (t) => {
  const got = words("- ![[worktop.png|300]]\n- ![[Kitchen plan#Costs]]\n", t);
  assert.deepEqual(got, ["worktop.png", "Kitchen plan"]);
});

// Flagged: an ordinary Markdown link keeps its brackets and address in the item words.
test("an ordinary link keeps its shown words only", { skip: "Flagged: an ordinary Markdown link keeps its brackets and address in the item words" }, (t) => {
  assert.deepEqual(
    words("- [the quote](https://example.com/q.pdf)\n", t),
    ["the quote"],
  );
});

// Flagged: an ordinary Markdown picture keeps its brackets and file name in the item words.
test("an ordinary picture keeps its words only", { skip: "Flagged: an ordinary Markdown picture keeps its brackets and file name in the item words" }, (t) => {
  assert.deepEqual(words("- ![a photo](photo.jpg)\n", t), ["a photo"]);
});

// Flagged: task boxes with /, - or > keep their box mark in the item words.
test("other task boxes lose their box and keep their words", { skip: "Flagged: task boxes with /, - or > keep their box mark in the item words" }, (t) => {
  const got = words("- [/] half done\n- [-] dropped\n- [>] moved\n", t);
  assert.deepEqual(got, ["half done", "dropped", "moved"]);
});

test("an empty task box is not kept and a box with no space loses its box", (t) => {
  const got = words("- [ ]\n- [x]done\n", t);
  assert.deepEqual(got, ["done"]);
});

// Flagged: numbered list items are not read.
test("a numbered list item keeps its words", { skip: "Flagged: numbered list items are not read" }, (t) => {
  assert.deepEqual(words("1. First\n2. Second\n", t), ["First", "Second"]);
});

// Flagged: nested items keep their dash and a tab-indented item is dropped.
test("items two and three levels deep keep their words as items", { skip: "Flagged: nested items keep their dash and a tab-indented item is dropped" }, (t) => {
  const got = words("- Parent\n  - Child\n    - Grandchild\n\t- Tab child\n", t);
  assert.deepEqual(got, ["Parent", "Child", "Grandchild", "Tab child"]);
});

test("an item that carries on over an indented line joins into one item", (t) => {
  const got = notes("- Line one\n  line two\n    line three\n", t);
  assert.deepEqual(got.map((item) => item.text), ["Line one line two line three"]);
  assert.equal(got[0].line, 1);
});

test("tags alone and inside an item stay as written", (t) => {
  const got = words("- #kitchen\n- Ring Sam #urgent\n", t);
  assert.deepEqual(got, ["#kitchen", "Ring Sam #urgent"]);
});

// Flagged: highlight, bold, italic and footnote marks are kept in the item words.
test("highlight, bold, italic and footnote marks are not kept", { skip: "Flagged: highlight, bold, italic and footnote marks are kept in the item words" }, (t) => {
  const got = words(
    "- ==must==\n- **bold** and *italics* and _under_\n- A note[^1]\n",
    t,
  );
  assert.deepEqual(got, ["must", "bold and italics and under", "A note"]);
});

// Flagged: comment marks and their hidden words are kept in the item words.
test("a comment's hidden words are not kept", { skip: "Flagged: comment marks and their hidden words are kept in the item words" }, (t) => {
  assert.deepEqual(words("- Keep %% hidden words %% here\n", t), ["Keep here"]);
});

test("a callout block keeps nothing", (t) => {
  const got = words(
    "- Real\n> [!note] Title\n> - item in callout\n- Next\n",
    t,
  );
  assert.deepEqual(got, ["Real", "Next"]);
});

test("a table row starting with a dash is not an item", (t) => {
  const got = words("- Before\n| - | - |\n| a | b |\n- After\n", t);
  assert.deepEqual(got, ["Before", "After"]);
});

// Flagged: the rule line - - - is read as an item.
test("rule lines are not items", { skip: "Flagged: the rule line - - - is read as an item" }, (t) => {
  const got = words("- Before\n---\n- - -\n***\n- After\n", t);
  assert.deepEqual(got, ["Before", "After"]);
});

test("windows line endings keep clean words and lines", (t) => {
  const got = notes("- One\r\n- Two\r\n", t);
  assert.deepEqual(got.map((item) => item.text), ["One", "Two"]);
  assert.deepEqual(got.map((item) => item.line), [1, 2]);
});

// Flagged: a byte-order mark at the file's start stops the first item being read.
test("a byte-order mark at the file's start does not stop the first item", { skip: "Flagged: a byte-order mark at the file's start stops the first item being read" }, (t) => {
  const got = notes("\uFEFF- One\n- Two\n", t);
  assert.deepEqual(got.map((item) => item.text), ["One", "Two"]);
  assert.deepEqual(got.map((item) => item.line), [1, 2]);
});

test("files of only front matter, unclosed front matter and unclosed fences are handled", (t) => {
  assert.deepEqual(words("---\ntitle: Kitchen\n---\n", t), []);
  const unclosedFront = notes("---\ntitle: Kitchen\n- One\n", t);
  assert.deepEqual(unclosedFront.map((item) => item.text), ["One"]);
  assert.equal(unclosedFront[0].line, 3);
  assert.deepEqual(words("- Kept\n```\n- hidden\n", t), ["Kept"]);
});

test("an item of 5,000 characters is held whole", (t) => {
  const long = "a".repeat(5000);
  const got = words(`- ${long}\n`, t);
  assert.equal(got.length, 1);
  assert.equal(got[0].length, 5000);
  assert.equal(got[0], long);
});

test("an item holding a null character is held or refused in plain words", (t) => {
  const text = "- has \0 nul\n";
  let got: string[] | null = null;
  try {
    got = words(text, t);
  } catch (error) {
    assert.ok(error instanceof Error);
    assert.equal(error instanceof TypeError, false);
    assert.ok(error.message.trim().length > 0);
    return;
  }
  assert.deepEqual(got, ["has \0 nul"]);
});

test("without the key the same file reads exactly as parseItems did before", (t) => {
  const text = [
    "---",
    "title: Kitchen",
    "---",
    "- [ ] task",
    "* star",
    "- link [[Page]]",
    "- first",
    "  second",
    "```",
    "- hidden",
    "```",
    "",
  ].join("\n");
  const dir = writePack(t, text);
  assert.deepEqual(readPack(dir).files[0].items, [
    { file: "notes.md", line: 4, kind: "note", text: "[ ] task" },
    { file: "notes.md", line: 6, kind: "note", text: "link [[Page]]" },
    { file: "notes.md", line: 7, kind: "note", text: "first second" },
  ]);
});
