import { test } from "node:test";
import assert from "node:assert/strict";
import {
  MAX_FILES,
  MAX_LINE_TEXT,
  parseDiff,
} from "../src/factory/parse-diff.ts";

function assertCountsMatch(parsed: ReturnType<typeof parseDiff>) {
  let added = 0;
  let removed = 0;
  for (const file of parsed.files) {
    let fileAdded = 0;
    let fileRemoved = 0;
    for (const hunk of file.hunks) {
      for (const line of hunk.lines) {
        if (line.kind === "added") {
          added++;
          fileAdded++;
        } else if (line.kind === "removed") {
          removed++;
          fileRemoved++;
        }
      }
    }
    if (!file.cut) {
      assert.equal(file.added, fileAdded, `${file.path} added`);
      assert.equal(file.removed, fileRemoved, `${file.path} removed`);
    }
  }
  if (!parsed.cut) {
    assert.equal(parsed.added, added);
    assert.equal(parsed.removed, removed);
  }
}

test("empty text gives no files and no counts", () => {
  assert.deepEqual(parseDiff(""), { files: [], added: 0, removed: 0, cut: false });
});

test("text that is not a diff gives no files and does not throw", () => {
  const inputs = [
    "just some words\nnot a diff at all",
    "@@ -1 +1 @@\n-old\n+new",
    "--- a/only-a.txt\n+++ b/only-a.txt\n",
  ];
  for (const input of inputs) {
    assert.deepEqual(parseDiff(input), { files: [], added: 0, removed: 0, cut: false });
  }
});

test("a new file has its new path and counts its added lines", () => {
  const diff = [
    "diff --git a/docs/new.md b/docs/new.md",
    "new file mode 100644",
    "index 0000000..1111111",
    "--- /dev/null",
    "+++ b/docs/new.md",
    "@@ -0,0 +1,2 @@",
    "+first",
    "+second",
  ].join("\n");
  const parsed = parseDiff(diff);
  assert.equal(parsed.files.length, 1);
  const file = parsed.files[0];
  assert.equal(file.path, "docs/new.md");
  assert.equal(file.oldPath, null);
  assert.equal(file.change, "new");
  assert.equal(file.added, 2);
  assert.equal(file.removed, 0);
  assert.equal(file.hunks[0].lines.length, 2);
  assert.equal(parsed.added, 2);
  assert.equal(parsed.removed, 0);
  assertCountsMatch(parsed);
});

test("a deleted file has its old path and counts its removed lines", () => {
  const diff = [
    "diff --git a/docs/gone.md b/docs/gone.md",
    "deleted file mode 100644",
    "--- a/docs/gone.md",
    "+++ /dev/null",
    "@@ -1,2 +0,0 @@",
    "-first",
    "-second",
  ].join("\n");
  const parsed = parseDiff(diff);
  assert.equal(parsed.files.length, 1);
  const file = parsed.files[0];
  assert.equal(file.path, "docs/gone.md");
  assert.equal(file.oldPath, null);
  assert.equal(file.change, "deleted");
  assert.equal(file.added, 0);
  assert.equal(file.removed, 2);
  assertCountsMatch(parsed);
});

test("a renamed file with changed lines keeps both paths and its lines", () => {
  const diff = [
    "diff --git a/docs/old.md b/docs/new.md",
    "similarity index 70%",
    "rename from docs/old.md",
    "rename to docs/new.md",
    "--- a/docs/old.md",
    "+++ b/docs/new.md",
    "@@ -1,2 +1,2 @@",
    " keep",
    "-old",
    "+new",
  ].join("\n");
  const parsed = parseDiff(diff);
  assert.equal(parsed.files.length, 1);
  const file = parsed.files[0];
  assert.equal(file.path, "docs/new.md");
  assert.equal(file.oldPath, "docs/old.md");
  assert.equal(file.change, "renamed");
  assert.equal(file.added, 1);
  assert.equal(file.removed, 1);
  assert.equal(file.hunks.length, 1);
  assert.equal(file.hunks[0].lines.length, 3);
  assertCountsMatch(parsed);
});

test("a renamed file without changed lines has both paths and no hunks", () => {
  const diff = [
    "diff --git a/docs/old.md b/docs/new.md",
    "similarity index 100%",
    "rename from docs/old.md",
    "rename to docs/new.md",
  ].join("\n");
  const parsed = parseDiff(diff);
  assert.equal(parsed.files.length, 1);
  const file = parsed.files[0];
  assert.equal(file.path, "docs/new.md");
  assert.equal(file.oldPath, "docs/old.md");
  assert.equal(file.change, "renamed");
  assert.equal(file.added, 0);
  assert.equal(file.removed, 0);
  assert.deepEqual(file.hunks, []);
  assertCountsMatch(parsed);
});

test("a file whose mode alone changed has no hunks", () => {
  const diff = [
    "diff --git a/scripts/run.sh b/scripts/run.sh",
    "old mode 100644",
    "new mode 100755",
  ].join("\n");
  const parsed = parseDiff(diff);
  assert.equal(parsed.files.length, 1);
  const file = parsed.files[0];
  assert.equal(file.path, "scripts/run.sh");
  assert.equal(file.change, "changed");
  assert.equal(file.binary, false);
  assert.deepEqual(file.hunks, []);
  assert.equal(file.added, 0);
  assert.equal(file.removed, 0);
  assertCountsMatch(parsed);
});

test("a binary file is marked binary and has no hunks", () => {
  const diffs = [
    [
      "diff --git a/assets/icon.png b/assets/icon.png",
      "index 1111111..2222222 100644",
      "Binary files a/assets/icon.png and b/assets/icon.png differ",
    ].join("\n"),
    [
      "diff --git a/assets/icon.png b/assets/icon.png",
      "new file mode 100644",
      "index 0000000..1111111",
      "GIT binary patch",
      "literal 4",
      "LcmZQzA",
    ].join("\n"),
  ];
  for (const diff of diffs) {
    const parsed = parseDiff(diff);
    assert.equal(parsed.files.length, 1);
    const file = parsed.files[0];
    assert.equal(file.path, "assets/icon.png");
    assert.equal(file.binary, true);
    assert.deepEqual(file.hunks, []);
    assert.equal(file.added, 0);
    assert.equal(file.removed, 0);
    assertCountsMatch(parsed);
  }
});

test("a file name with spaces keeps the whole name", () => {
  const name = "docs/my notes.md";
  const diff = [
    `diff --git a/${name} b/${name}`,
    `--- a/${name}`,
    `+++ b/${name}`,
    "@@ -1 +1 @@",
    "-old",
    "+new",
  ].join("\n");
  const parsed = parseDiff(diff);
  assert.equal(parsed.files.length, 1);
  assert.equal(parsed.files[0].path, name);
  assert.equal(parsed.files[0].added, 1);
  assert.equal(parsed.files[0].removed, 1);
  assertCountsMatch(parsed);
});

test("a file name with a quote keeps the quote", () => {
  const name = 'docs/quote"note.md';
  const diff = [
    `diff --git a/${name} b/${name}`,
    `--- a/${name}`,
    `+++ b/${name}`,
    "@@ -1 +1 @@",
    "-old",
    "+new",
  ].join("\n");
  const parsed = parseDiff(diff);
  assert.equal(parsed.files.length, 1);
  assert.equal(parsed.files[0].path, name);
  assert.equal(parsed.files[0].added, 1);
  assert.equal(parsed.files[0].removed, 1);
  assertCountsMatch(parsed);
});

test("a file name with a non-ASCII letter keeps the letter", () => {
  const name = "docs/caf\u00e9.md";
  const diff = [
    `diff --git a/${name} b/${name}`,
    `--- a/${name}`,
    `+++ b/${name}`,
    "@@ -1 +1 @@",
    "-old",
    "+new",
  ].join("\n");
  const parsed = parseDiff(diff);
  assert.equal(parsed.files.length, 1);
  assert.equal(parsed.files[0].path, name);
  assert.equal(parsed.files[0].added, 1);
  assert.equal(parsed.files[0].removed, 1);
  assertCountsMatch(parsed);
});

test("the no-newline marker is ignored on either side of a change", () => {
  const diff = [
    "diff --git a/old-side.txt b/old-side.txt",
    "--- a/old-side.txt",
    "+++ b/old-side.txt",
    "@@ -1,2 +1,2 @@",
    " one",
    "-two",
    "\\ No newline at end of file",
    "+TWO",
    "diff --git a/new-side.txt b/new-side.txt",
    "--- a/new-side.txt",
    "+++ b/new-side.txt",
    "@@ -1 +1,2 @@",
    " one",
    "+two",
    "\\ No newline at end of file",
  ].join("\n");
  const parsed = parseDiff(diff);
  assert.equal(parsed.files.length, 2);
  assert.equal(parsed.files[0].hunks[0].lines.length, 3);
  assert.equal(parsed.files[1].hunks[0].lines.length, 2);
  assert.equal(parsed.files[0].added, 1);
  assert.equal(parsed.files[0].removed, 1);
  assert.equal(parsed.files[1].added, 1);
  assert.equal(parsed.files[1].removed, 0);
  assert.equal(parsed.added, 2);
  assert.equal(parsed.removed, 1);
  assertCountsMatch(parsed);
});

test("CRLF line ends are stripped from paths, headers and lines", () => {
  const diff = [
    "diff --git a/crlf.txt b/crlf.txt",
    "--- a/crlf.txt",
    "+++ b/crlf.txt",
    "@@ -1,2 +1,2 @@",
    " keep",
    "-old",
    "\\ No newline at end of file",
    "+new",
    "\\ No newline at end of file",
  ].join("\r\n") + "\r\n";
  const parsed = parseDiff(diff);
  assert.equal(parsed.files.length, 1);
  const file = parsed.files[0];
  assert.equal(file.path, "crlf.txt");
  assert.equal(file.hunks[0].header, "@@ -1,2 +1,2 @@");
  assert.deepEqual(file.hunks[0].lines, [
    { kind: "context", text: "keep", oldLine: 1, newLine: 1 },
    { kind: "removed", text: "old", oldLine: 2, newLine: null },
    { kind: "added", text: "new", oldLine: null, newLine: 2 },
  ]);
  assert.equal(file.added, 1);
  assert.equal(file.removed, 1);
  assertCountsMatch(parsed);
});

test("a hunk header with counts left out means one line each", () => {
  const diff = [
    "diff --git a/counts.txt b/counts.txt",
    "--- a/counts.txt",
    "+++ b/counts.txt",
    "@@ -3 +3 @@",
    "-old three",
    "+new three",
  ].join("\n");
  const parsed = parseDiff(diff);
  assert.equal(parsed.files.length, 1);
  const file = parsed.files[0];
  assert.equal(file.hunks[0].header, "@@ -3 +3 @@");
  assert.deepEqual(file.hunks[0].lines, [
    { kind: "removed", text: "old three", oldLine: 3, newLine: null },
    { kind: "added", text: "new three", oldLine: null, newLine: 3 },
  ]);
  assert.equal(file.added, 1);
  assert.equal(file.removed, 1);
  assertCountsMatch(parsed);
});

test("two files where the second has no parts keeps both files", () => {
  const diff = [
    "diff --git a/first.txt b/first.txt",
    "--- a/first.txt",
    "+++ b/first.txt",
    "@@ -1 +1 @@",
    "-old",
    "+new",
    "diff --git a/second.txt b/second.txt",
    "index 1111111..2222222 100644",
  ].join("\n");
  const parsed = parseDiff(diff);
  assert.equal(parsed.files.length, 2);
  assert.equal(parsed.files[0].path, "first.txt");
  assert.equal(parsed.files[0].hunks.length, 1);
  assert.equal(parsed.files[1].path, "second.txt");
  assert.equal(parsed.files[1].change, "changed");
  assert.deepEqual(parsed.files[1].hunks, []);
  assert.equal(parsed.files[1].added, 0);
  assert.equal(parsed.files[1].removed, 0);
  assert.equal(parsed.added, 1);
  assert.equal(parsed.removed, 1);
  assertCountsMatch(parsed);
});

test("300 files are read up to the cap and the rest set cut", () => {
  const parts: string[] = [];
  for (let i = 0; i < 300; i++) {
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
  assert.equal(parsed.cut, true);
  assert.equal(parsed.files[0].cut, false);
  assert.equal(parsed.added, 300);
  assert.equal(parsed.removed, 0);
  assertCountsMatch(parsed);
});

test("a line of 20,000 characters is cut to the text limit and counted once", () => {
  const long = "x".repeat(20000);
  const diff = [
    "diff --git a/long.txt b/long.txt",
    "--- a/long.txt",
    "+++ b/long.txt",
    "@@ -0,0 +1 @@",
    `+${long}`,
  ].join("\n");
  const parsed = parseDiff(diff);
  assert.equal(parsed.files.length, 1);
  const file = parsed.files[0];
  assert.equal(file.added, 1);
  assert.equal(file.hunks[0].lines.length, 1);
  assert.equal(file.hunks[0].lines[0].text.length, MAX_LINE_TEXT);
  assert.equal(file.hunks[0].lines[0].text, long.slice(0, MAX_LINE_TEXT));
  assert.equal(parsed.added, 1);
  assertCountsMatch(parsed);
});

test("a diff cut off in the middle of a part keeps the lines it has", () => {
  const diff = [
    "diff --git a/cut.txt b/cut.txt",
    "--- a/cut.txt",
    "+++ b/cut.txt",
    "@@ -1,5 +1,5 @@",
    " one",
    "-two",
    "+TWO",
    " three",
  ].join("\n");
  const parsed = parseDiff(diff);
  assert.equal(parsed.files.length, 1);
  const file = parsed.files[0];
  assert.equal(file.path, "cut.txt");
  assert.equal(file.hunks.length, 1);
  assert.equal(file.hunks[0].lines.length, 4);
  assert.equal(file.hunks[0].lines[3].text, "three");
  assert.equal(file.added, 1);
  assert.equal(file.removed, 1);
  assert.equal(parsed.added, 1);
  assert.equal(parsed.removed, 1);
  assertCountsMatch(parsed);
});
