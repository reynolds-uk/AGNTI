import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readPack } from "../src/packs/read-pack.ts";

function makeDir(t: { after: (fn: () => void) => void }): string {
  const dir = mkdtempSync(join(tmpdir(), "agnti-pack-edge-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function writeRaw(dir: string, raw: string): void {
  writeFileSync(join(dir, "pack.json"), raw);
}

function writeManifest(
  dir: string,
  files: { path: string; kind: string }[],
  extra: Record<string, unknown> = {},
): void {
  writeFileSync(
    join(dir, "pack.json"),
    JSON.stringify({
      name: "Edge pack",
      project: null,
      life: "personal",
      confidential: false,
      files,
      ...extra,
    }),
  );
}

test("pack.json that is not valid JSON is refused", (t) => {
  const dir = makeDir(t);
  writeRaw(dir, "{ not json");
  assert.throws(() => readPack(dir), /pack\.json is not valid JSON/);
});

test("pack.json that is an array is refused", (t) => {
  const dir = makeDir(t);
  writeRaw(dir, "[]");
  assert.throws(() => readPack(dir), /pack\.json must be a JSON object/);
});

test("pack.json that is null is refused", (t) => {
  const dir = makeDir(t);
  writeRaw(dir, "null");
  assert.throws(() => readPack(dir), /pack\.json must be a JSON object/);
});

test("a name that is only whitespace is refused", (t) => {
  const dir = makeDir(t);
  writeManifest(dir, [], { name: "   \t " });
  assert.throws(() => readPack(dir), /missing a name/);
});

test("a name that is a number is refused", (t) => {
  const dir = makeDir(t);
  writeManifest(dir, [], { name: 42 });
  assert.throws(() => readPack(dir), /missing a name/);
});

test("a life other than work or personal is refused", (t) => {
  const dir = makeDir(t);
  writeManifest(dir, [], { life: "school" });
  assert.throws(() => readPack(dir), /life must be "work" or "personal"/);
});

test("confidential that is not a boolean is refused", (t) => {
  const dir = makeDir(t);
  writeManifest(dir, [], { confidential: "true" });
  assert.throws(() => readPack(dir), /missing confidential/);
});

test("a project that is a number is refused", (t) => {
  const dir = makeDir(t);
  writeManifest(dir, [], { project: 7 });
  assert.throws(() => readPack(dir), /project must be a string/);
});

test("an omitted project becomes null", (t) => {
  const dir = makeDir(t);
  writeRaw(
    dir,
    JSON.stringify({ name: "Edge pack", life: "work", confidential: true, files: [] }),
  );
  assert.equal(readPack(dir).project, null);
});

test("a null project becomes null", (t) => {
  const dir = makeDir(t);
  writeManifest(dir, [], { project: null });
  assert.equal(readPack(dir).project, null);
});

test("files that are an object rather than a list are refused", (t) => {
  const dir = makeDir(t);
  writeRaw(
    dir,
    JSON.stringify({
      name: "Edge pack",
      project: null,
      life: "personal",
      confidential: false,
      files: { path: "notes.md", kind: "note" },
    }),
  );
  assert.throws(() => readPack(dir), /missing files/);
});

test("a file entry that is an array is refused", (t) => {
  const dir = makeDir(t);
  writeRaw(
    dir,
    JSON.stringify({
      name: "Edge pack",
      project: null,
      life: "personal",
      confidential: false,
      files: [["notes.md", "note"]],
    }),
  );
  assert.throws(() => readPack(dir), /invalid file entry/);
});

test("a file entry with a numeric path is refused", (t) => {
  const dir = makeDir(t);
  writeRaw(
    dir,
    JSON.stringify({
      name: "Edge pack",
      project: null,
      life: "personal",
      confidential: false,
      files: [{ path: 3, kind: "note" }],
    }),
  );
  assert.throws(() => readPack(dir), /without a path/);
});

test("a file entry with a null kind is refused", (t) => {
  const dir = makeDir(t);
  writeRaw(
    dir,
    JSON.stringify({
      name: "Edge pack",
      project: null,
      life: "personal",
      confidential: false,
      files: [{ path: "notes.md", kind: null }],
    }),
  );
  assert.throws(() => readPack(dir), /without a kind/);
});

test("a listed file that does not exist is reported as missing", (t) => {
  const dir = makeDir(t);
  writeManifest(dir, [{ path: "notes.md", kind: "note" }]);
  assert.throws(() => readPack(dir), /pack file is missing: notes\.md/);
});

test("a listed folder is refused as not a regular file", (t) => {
  const dir = makeDir(t);
  mkdirSync(join(dir, "folder"));
  writeManifest(dir, [{ path: "folder", kind: "note" }]);
  assert.throws(() => readPack(dir), /not a regular file: folder/);
});

test("a file of exactly 1 MB is accepted and fingerprinted", (t) => {
  const dir = makeDir(t);
  const bytes = Buffer.alloc(1024 * 1024, 97);
  writeFileSync(join(dir, "big.md"), bytes);
  writeManifest(dir, [{ path: "big.md", kind: "note" }]);

  const pack = readPack(dir);
  assert.equal(
    pack.files[0].fingerprint,
    createHash("sha256").update(bytes).digest("hex"),
  );
});

test("a pack of exactly 20 MB in all is accepted", (t) => {
  const dir = makeDir(t);
  const entries: { path: string; kind: string }[] = [];
  for (let i = 0; i < 20; i++) {
    const name = `part-${i}.md`;
    writeFileSync(join(dir, name), Buffer.alloc(1024 * 1024, 97));
    entries.push({ path: name, kind: "note" });
  }
  writeManifest(dir, entries);

  assert.equal(readPack(dir).files.length, 20);
});

test("a pack over 20 MB in all is refused", (t) => {
  const dir = makeDir(t);
  const entries: { path: string; kind: string }[] = [];
  for (let i = 0; i < 21; i++) {
    const name = `part-${i}.md`;
    writeFileSync(join(dir, name), Buffer.alloc(1024 * 1024, 97));
    entries.push({ path: name, kind: "note" });
  }
  writeManifest(dir, entries);

  assert.throws(() => readPack(dir), /over 20 MB in all/);
});

test("an empty file has no items", (t) => {
  const dir = makeDir(t);
  writeFileSync(join(dir, "empty.md"), "");
  writeManifest(dir, [{ path: "empty.md", kind: "note" }]);

  assert.deepEqual(readPack(dir).files[0].items, []);
});

test("an empty file is fingerprinted as the hash of no bytes", (t) => {
  const dir = makeDir(t);
  writeFileSync(join(dir, "empty.md"), "");
  writeManifest(dir, [{ path: "empty.md", kind: "note" }]);

  assert.equal(
    readPack(dir).files[0].fingerprint,
    createHash("sha256").update(Buffer.alloc(0)).digest("hex"),
  );
});

test("text with quotes, emoji and non-English letters is kept", (t) => {
  const dir = makeDir(t);
  writeFileSync(join(dir, "notes.md"), '-   "quoted" café 日本語 🚀  \n');
  writeManifest(dir, [{ path: "notes.md", kind: "note" }]);

  assert.equal(
    readPack(dir).files[0].items[0].text,
    '"quoted" café 日本語 🚀',
  );
});

test("repeated and out-of-order items keep their order and line numbers", (t) => {
  const dir = makeDir(t);
  writeFileSync(
    join(dir, "notes.md"),
    "# list\n- Beta\n- Alpha\n- Beta\nnot an item\n- Alpha\n",
  );
  writeManifest(dir, [{ path: "notes.md", kind: "note" }]);

  assert.deepEqual(readPack(dir).files[0].items, [
    { file: "notes.md", line: 2, kind: "note", text: "Beta" },
    { file: "notes.md", line: 3, kind: "note", text: "Alpha" },
    { file: "notes.md", line: 4, kind: "note", text: "Beta" },
    { file: "notes.md", line: 6, kind: "note", text: "Alpha" },
  ]);
});

test("the same call twice gives the same answer", (t) => {
  const dir = makeDir(t);
  writeFileSync(join(dir, "notes.md"), "- One\n- Two\n  continued\n");
  writeFileSync(join(dir, "other.md"), "# Heading\n");
  writeManifest(dir, [
    { path: "notes.md", kind: "note" },
    { path: "other.md", kind: "note" },
  ]);

  assert.deepEqual(readPack(dir), readPack(dir));
});

test("CRLF line endings are split into separate items", (t) => {
  const dir = makeDir(t);
  writeFileSync(join(dir, "notes.md"), "- One\r\n- Two\r\n# end\r\n");
  writeManifest(dir, [{ path: "notes.md", kind: "note" }]);

  assert.deepEqual(readPack(dir).files[0].items, [
    { file: "notes.md", line: 1, kind: "note", text: "One" },
    { file: "notes.md", line: 2, kind: "note", text: "Two" },
  ]);
});

test("a hyphen without a following space is not a list item", (t) => {
  const dir = makeDir(t);
  writeFileSync(join(dir, "notes.md"), "-not an item\n- an item\n");
  writeManifest(dir, [{ path: "notes.md", kind: "note" }]);

  assert.deepEqual(readPack(dir).files[0].items, [
    { file: "notes.md", line: 2, kind: "note", text: "an item" },
  ]);
});

test("a one-space indented line does not continue an item", (t) => {
  const dir = makeDir(t);
  writeFileSync(join(dir, "notes.md"), "- first\n next\n  second\n");
  writeManifest(dir, [{ path: "notes.md", kind: "note" }]);

  assert.deepEqual(readPack(dir).files[0].items, [
    { file: "notes.md", line: 1, kind: "note", text: "first" },
  ]);
});

test("an empty list marker with a two-space continuation takes the marker's line", (t) => {
  const dir = makeDir(t);
  writeFileSync(join(dir, "notes.md"), "- \n  carried text\n");
  writeManifest(dir, [{ path: "notes.md", kind: "note" }]);

  assert.deepEqual(readPack(dir).files[0].items, [
    { file: "notes.md", line: 1, kind: "note", text: "carried text" },
  ]);
});

test("a whitespace-only continuation line is skipped and keeps the item open", (t) => {
  const dir = makeDir(t);
  writeFileSync(join(dir, "notes.md"), "- alpha\n  beta\n    \n  gamma\n");
  writeManifest(dir, [{ path: "notes.md", kind: "note" }]);

  assert.equal(readPack(dir).files[0].items[0].text, "alpha beta gamma");
});

test("a name with surrounding spaces is returned as written", (t) => {
  const dir = makeDir(t);
  writeManifest(dir, [], { name: "  Spaced  " });
  assert.equal(readPack(dir).name, "  Spaced  ");
});
