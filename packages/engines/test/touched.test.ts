import { test } from "node:test";
import assert from "node:assert/strict";
import { touchedFiles, outsideAllowed } from "../src/touched.ts";

test("reads both paths of a two-file patch", () => {
  const patch = [
    "diff --git a/src/a.ts b/src/a.ts",
    "index 1111111..2222222 100644",
    "--- a/src/a.ts",
    "+++ b/src/a.ts",
    "@@ -1 +1 @@",
    "-old",
    "+new",
    "diff --git a/src/b.ts b/src/b.ts",
    "index 3333333..4444444 100644",
    "--- a/src/b.ts",
    "+++ b/src/b.ts",
    "@@ -1 +1 @@",
    "-old",
    "+new",
  ].join("\n");
  assert.deepEqual(touchedFiles(patch), ["src/a.ts", "src/b.ts"]);
});

test("a new file is included", () => {
  const patch = [
    "diff --git a/docs/new.md b/docs/new.md",
    "new file mode 100644",
    "--- /dev/null",
    "+++ b/docs/new.md",
    "@@ -0,0 +1 @@",
    "+hello",
  ].join("\n");
  assert.deepEqual(touchedFiles(patch), ["docs/new.md"]);
});

test("a deleted file is included", () => {
  const patch = [
    "diff --git a/docs/gone.md b/docs/gone.md",
    "deleted file mode 100644",
    "--- a/docs/gone.md",
    "+++ /dev/null",
    "@@ -1 +0,0 @@",
    "-bye",
  ].join("\n");
  assert.deepEqual(touchedFiles(patch), ["docs/gone.md"]);
});

test("a rename touches both the old and the new path", () => {
  const patch = [
    "diff --git a/old/name.ts b/new/name.ts",
    "similarity index 100%",
    "rename from old/name.ts",
    "rename to new/name.ts",
  ].join("\n");
  assert.deepEqual(touchedFiles(patch), ["new/name.ts", "old/name.ts"]);
});

test("a quoted path with a space is unquoted", () => {
  const patch = [
    'diff --git "a/docs/my file.md" "b/docs/my file.md"',
    "index 1111111..2222222 100644",
    '--- "a/docs/my file.md"',
    '+++ "b/docs/my file.md"',
    "@@ -1 +1 @@",
    "-old",
    "+new",
  ].join("\n");
  assert.deepEqual(touchedFiles(patch), ["docs/my file.md"]);
});

test("outsideAllowed keeps the one allowed and lists the one outside", () => {
  assert.deepEqual(
    outsideAllowed(["src/a.ts", "src/b.ts"], ["src/a.ts"]),
    ["src/b.ts"],
  );
});
