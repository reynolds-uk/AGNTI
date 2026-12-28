import { test } from "node:test";
import assert from "node:assert/strict";
import {
  MAX_FILES,
  MAX_LINES_PER_FILE,
  MAX_LINE_TEXT,
  MAX_PATH,
  parseDiff,
} from "../src/factory/parse-diff.ts";

test("a file with two hunks keeps each line and its old and new number", () => {
  const diff = [
    "diff --git a/notes/a.md b/notes/a.md",
    "index 1111111..2222222 100644",
    "--- a/notes/a.md",
    "+++ b/notes/a.md",
    "@@ -1,4 +1,4 @@",
    " one",
    "-two",
    "+TWO",
    " three",
    " four",
    "@@ -10,3 +10,4 @@",
    " ten",
    "+eleven",
    " twelve",
    " thirteen",
  ].join("\n");
  const parsed = parseDiff(diff);
  assert.equal(parsed.files.length, 1);
  const file = parsed.files[0];
  assert.equal(file.path, "notes/a.md");
  assert.equal(file.oldPath, null);
  assert.equal(file.change, "changed");
  assert.equal(file.added, 2);
  assert.equal(file.removed, 1);
  assert.equal(file.binary, false);
  assert.equal(file.cut, false);
  assert.equal(file.hunks.length, 2);
  assert.equal(file.hunks[0].header, "@@ -1,4 +1,4 @@");
  assert.deepEqual(file.hunks[0].lines, [
    { kind: "context", text: "one", oldLine: 1, newLine: 1 },
    { kind: "removed", text: "two", oldLine: 2, newLine: null },
    { kind: "added", text: "TWO", oldLine: null, newLine: 2 },
    { kind: "context", text: "three", oldLine: 3, newLine: 3 },
    { kind: "context", text: "four", oldLine: 4, newLine: 4 },
  ]);
  assert.equal(file.hunks[1].header, "@@ -10,3 +10,4 @@");
  assert.deepEqual(file.hunks[1].lines, [
    { kind: "context", text: "ten", oldLine: 10, newLine: 10 },
    { kind: "added", text: "eleven", oldLine: null, newLine: 11 },
    { kind: "context", text: "twelve", oldLine: 11, newLine: 12 },
    { kind: "context", text: "thirteen", oldLine: 12, newLine: 13 },
  ]);
});

test("a new file has its new path and starts at new line 1", () => {
  const diff = [
    "diff --git a/new.txt b/new.txt",
    "new file mode 100644",
    "index 0000000..1111111",
    "--- /dev/null",
    "+++ b/new.txt",
    "@@ -0,0 +1,2 @@",
    "+hello",
    "+world",
  ].join("\n");
  const parsed = parseDiff(diff);
  const file = parsed.files[0];
  assert.equal(parsed.files.length, 1);
  assert.equal(file.path, "new.txt");
  assert.equal(file.oldPath, null);
  assert.equal(file.change, "new");
  assert.equal(file.added, 2);
  assert.equal(file.removed, 0);
  assert.deepEqual(file.hunks[0].lines, [
    { kind: "added", text: "hello", oldLine: null, newLine: 1 },
    { kind: "added", text: "world", oldLine: null, newLine: 2 },
  ]);
});

test("a deleted file keeps its old path", () => {
  const diff = [
    "diff --git a/gone.txt b/gone.txt",
    "deleted file mode 100644",
    "--- a/gone.txt",
    "+++ /dev/null",
    "@@ -1,2 +0,0 @@",
    "-bye",
    "-now",
  ].join("\n");
  const parsed = parseDiff(diff);
  const file = parsed.files[0];
  assert.equal(parsed.files.length, 1);
  assert.equal(file.path, "gone.txt");
  assert.equal(file.oldPath, null);
  assert.equal(file.change, "deleted");
  assert.equal(file.added, 0);
  assert.equal(file.removed, 2);
  assert.deepEqual(file.hunks[0].lines, [
    { kind: "removed", text: "bye", oldLine: 1, newLine: null },
    { kind: "removed", text: "now", oldLine: 2, newLine: null },
  ]);
});

test("a rename with changes has both paths and its lines", () => {
  const diff = [
    "diff --git a/old-name.ts b/new-name.ts",
    "similarity index 80%",
    "rename from old-name.ts",
    "rename to new-name.ts",
    "--- a/old-name.ts",
    "+++ b/new-name.ts",
    "@@ -1,2 +1,2 @@",
    " keep",
    "-old",
    "+new",
  ].join("\n");
  const parsed = parseDiff(diff);
  const file = parsed.files[0];
  assert.equal(parsed.files.length, 1);
  assert.equal(file.path, "new-name.ts");
  assert.equal(file.oldPath, "old-name.ts");
  assert.equal(file.change, "renamed");
  assert.equal(file.added, 1);
  assert.equal(file.removed, 1);
  assert.deepEqual(file.hunks[0].lines, [
    { kind: "context", text: "keep", oldLine: 1, newLine: 1 },
    { kind: "removed", text: "old", oldLine: 2, newLine: null },
    { kind: "added", text: "new", oldLine: null, newLine: 2 },
  ]);
});

test("a rename without changes has both paths and no hunks", () => {
  const diff = [
    "diff --git a/old.md b/new.md",
    "similarity index 100%",
    "rename from old.md",
    "rename to new.md",
  ].join("\n");
  const parsed = parseDiff(diff);
  const file = parsed.files[0];
  assert.equal(parsed.files.length, 1);
  assert.equal(file.path, "new.md");
  assert.equal(file.oldPath, "old.md");
  assert.equal(file.change, "renamed");
  assert.equal(file.added, 0);
  assert.equal(file.removed, 0);
  assert.deepEqual(file.hunks, []);
});

test("a binary file is marked binary and has no hunks", () => {
  const diff = [
    "diff --git a/image.png b/image.png",
    "index 1111111..2222222 100644",
    "Binary files a/image.png and b/image.png differ",
  ].join("\n");
  const parsed = parseDiff(diff);
  const file = parsed.files[0];
  assert.equal(parsed.files.length, 1);
  assert.equal(file.path, "image.png");
  assert.equal(file.change, "changed");
  assert.equal(file.binary, true);
  assert.deepEqual(file.hunks, []);
  assert.equal(file.added, 0);
  assert.equal(file.removed, 0);
});

test("the no-newline line is ignored and omitted hunk counts mean one", () => {
  const diff = [
    "diff --git a/file.txt b/file.txt",
    "--- a/file.txt",
    "+++ b/file.txt",
    "@@ -1 +1 @@",
    "-old",
    "\\ No newline at end of file",
    "+new",
    "\\ No newline at end of file",
  ].join("\n");
  const parsed = parseDiff(diff);
  const file = parsed.files[0];
  assert.equal(file.hunks.length, 1);
  assert.deepEqual(file.hunks[0].lines, [
    { kind: "removed", text: "old", oldLine: 1, newLine: null },
    { kind: "added", text: "new", oldLine: null, newLine: 1 },
  ]);
  assert.equal(file.added, 1);
  assert.equal(file.removed, 1);
});

test("the totals add up every file", () => {
  const diff = [
    "diff --git a/a.txt b/a.txt",
    "--- a/a.txt",
    "+++ b/a.txt",
    "@@ -1 +1,2 @@",
    " keep",
    "+added one",
    "diff --git a/b.txt b/b.txt",
    "--- a/b.txt",
    "+++ b/b.txt",
    "@@ -1,2 +1 @@",
    "-removed one",
    "-removed two",
    "+added two",
  ].join("\n");
  const parsed = parseDiff(diff);
  assert.equal(parsed.files.length, 2);
  assert.equal(parsed.files[0].added, 1);
  assert.equal(parsed.files[0].removed, 0);
  assert.equal(parsed.files[1].added, 1);
  assert.equal(parsed.files[1].removed, 2);
  assert.equal(parsed.added, 2);
  assert.equal(parsed.removed, 2);
  assert.equal(parsed.cut, false);
});

test("lines ending in a carriage return lose it", () => {
  const diff = [
    "diff --git a/crlf.txt b/crlf.txt",
    "--- a/crlf.txt",
    "+++ b/crlf.txt",
    "@@ -1 +1 @@",
    "-old",
    "+new",
  ].join("\r\n") + "\r\n";
  const parsed = parseDiff(diff);
  const file = parsed.files[0];
  assert.equal(file.path, "crlf.txt");
  assert.equal(file.hunks[0].header, "@@ -1 +1 @@");
  assert.equal(file.hunks[0].lines[1].text, "new");
  assert.deepEqual(file.hunks[0].lines, [
    { kind: "removed", text: "old", oldLine: 1, newLine: null },
    { kind: "added", text: "new", oldLine: null, newLine: 1 },
  ]);
});

test("files are capped at MAX_FILES and more sets cut on the whole", () => {
  const parts: string[] = [];
  for (let i = 0; i < MAX_FILES + 1; i++) {
    parts.push(
      `diff --git a/f${i}.txt b/f${i}.txt`,
      "new file mode 100644",
      "--- /dev/null",
      `+++ b/f${i}.txt`,
      "@@ -0,0 +1 @@",
      `+line ${i}`,
    );
  }
  const parsed = parseDiff(parts.join("\n"));
  assert.equal(parsed.files.length, MAX_FILES);
  assert.equal(parsed.files[0].path, "f0.txt");
  assert.equal(parsed.files[MAX_FILES - 1].path, `f${MAX_FILES - 1}.txt`);
  assert.equal(parsed.files[0].cut, false);
  assert.equal(parsed.cut, true);
  assert.equal(parsed.added, MAX_FILES + 1);
});

test("lines are capped at MAX_LINES_PER_FILE and the counts go on", () => {
  const addedLines = MAX_LINES_PER_FILE + 3;
  const parts = [`@@ -1,2 +1,${addedLines} @@`];
  for (let i = 0; i < addedLines; i++) parts.push(`+a${i}`);
  parts.push("-old one", "-old two");
  const diff = [
    "diff --git a/big.txt b/big.txt",
    "--- a/big.txt",
    "+++ b/big.txt",
    ...parts,
  ].join("\n");
  const parsed = parseDiff(diff);
  const file = parsed.files[0];
  assert.equal(file.hunks[0].lines.length, MAX_LINES_PER_FILE);
  assert.equal(file.hunks[0].lines[MAX_LINES_PER_FILE - 1].text, `a${MAX_LINES_PER_FILE - 1}`);
  assert.equal(file.cut, true);
  assert.equal(parsed.cut, true);
  assert.equal(file.added, addedLines);
  assert.equal(file.removed, 2);
  assert.equal(parsed.added, addedLines);
  assert.equal(parsed.removed, 2);
});

test("line text is cut at MAX_LINE_TEXT characters", () => {
  const long = "x".repeat(MAX_LINE_TEXT + 25);
  const diff = [
    "diff --git a/long.txt b/long.txt",
    "--- a/long.txt",
    "+++ b/long.txt",
    "@@ -0,0 +1 @@",
    `+${long}`,
  ].join("\n");
  const parsed = parseDiff(diff);
  const file = parsed.files[0];
  assert.equal(file.hunks[0].lines[0].text.length, MAX_LINE_TEXT);
  assert.equal(file.hunks[0].lines[0].text, long.slice(0, MAX_LINE_TEXT));
  assert.equal(file.cut, false);
  assert.equal(parsed.cut, false);
});

test("paths are cut at MAX_PATH characters and lose control characters", () => {
  const tall = "p".repeat(MAX_PATH + 20);
  const dirty = `a\u0001b\tc\u007f${tall}.txt`;
  const cleaned = `abc${tall}.txt`.slice(0, MAX_PATH);
  const diff = [
    `diff --git a/${dirty} b/${dirty}`,
    "new file mode 100644",
    "--- /dev/null",
    `+++ b/${dirty}`,
    "@@ -0,0 +1 @@",
    "+hello",
  ].join("\n");
  const parsed = parseDiff(diff);
  const file = parsed.files[0];
  assert.equal(file.path, cleaned);
  assert.equal(file.path.length, MAX_PATH);
  assert.equal(file.path, cleaned.replace(/[\u0000-\u001f\u007f-\u009f]/g, ""));
});

test("empty text and text that is not a diff give no files and never throw", () => {
  const blank = { files: [], added: 0, removed: 0, cut: false };
  const inputs = [
    "",
    "\n\n",
    "just some words\nnot a diff at all\n",
    "@@ -1 +1 @@\n-old\n+new\n",
    null as unknown as string,
    undefined as unknown as string,
    42 as unknown as string,
  ];
  for (const input of inputs) {
    assert.deepEqual(parseDiff(input), blank);
  }
});
