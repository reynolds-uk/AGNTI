import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readPack } from "../src/packs/read-pack.ts";

function makeDir(t: { after: (fn: () => void) => void }): string {
  const dir = mkdtempSync(join(tmpdir(), "agnti-pack-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function writeManifest(dir: string, files: { path: string; kind: string }[]): void {
  writeFileSync(
    join(dir, "pack.json"),
    JSON.stringify({
      name: "Made-up pack",
      project: null,
      life: "personal",
      confidential: false,
      files,
    }),
  );
}

test("items are read with their starting line numbers", (t) => {
  const dir = makeDir(t);
  const notes = "# Heading\n\n- First item\n- Second item\n";
  writeFileSync(join(dir, "notes.md"), notes);
  writeManifest(dir, [{ path: "notes.md", kind: "note" }]);

  const pack = readPack(dir);
  assert.equal(pack.name, "Made-up pack");
  assert.equal(pack.project, null);
  assert.equal(pack.life, "personal");
  assert.equal(pack.confidential, false);
  assert.equal(pack.files.length, 1);
  assert.equal(pack.files[0].path, "notes.md");
  assert.equal(
    pack.files[0].fingerprint,
    createHash("sha256").update(Buffer.from(notes)).digest("hex"),
  );
  assert.deepEqual(pack.files[0].items, [
    { file: "notes.md", line: 3, kind: "note", text: "First item" },
    { file: "notes.md", line: 4, kind: "note", text: "Second item" },
  ]);
});

test("a continued item joins its indented following lines", (t) => {
  const dir = makeDir(t);
  writeFileSync(
    join(dir, "notes.md"),
    "- One item\n  that carries on\n    over two lines\n- Next item\n",
  );
  writeManifest(dir, [{ path: "notes.md", kind: "note" }]);

  const items = readPack(dir).files[0].items;
  assert.deepEqual(items, [
    { file: "notes.md", line: 1, kind: "note", text: "One item that carries on over two lines" },
    { file: "notes.md", line: 4, kind: "note", text: "Next item" },
  ]);
});

test("headings, blank lines and other lines are not items", (t) => {
  const dir = makeDir(t);
  writeFileSync(
    join(dir, "notes.md"),
    "# Title\n\nSome words\n- \n## Another\n  indented words\n- Kept\n",
  );
  writeManifest(dir, [{ path: "notes.md", kind: "note" }]);

  const items = readPack(dir).files[0].items;
  assert.deepEqual(items, [
    { file: "notes.md", line: 7, kind: "note", text: "Kept" },
  ]);
});

test("a path with .. that leaves the pack is refused", (t) => {
  const dir = makeDir(t);
  mkdirSync(join(dir, "sub"));
  writeManifest(dir, [{ path: "../outside.md", kind: "note" }]);

  assert.throws(() => readPack(dir), /outside/);
});

test("a symbolic link is refused", (t) => {
  const dir = makeDir(t);
  writeFileSync(join(dir, "real.md"), "- A real item\n");
  symlinkSync(join(dir, "real.md"), join(dir, "link.md"));
  writeManifest(dir, [{ path: "link.md", kind: "note" }]);

  assert.throws(() => readPack(dir), /symbolic link/);
});

test("a file over 1 MB is refused", (t) => {
  const dir = makeDir(t);
  writeFileSync(join(dir, "big.md"), "x".repeat(1024 * 1024 + 1));
  writeManifest(dir, [{ path: "big.md", kind: "note" }]);

  assert.throws(() => readPack(dir), /over 1 MB/);
});

test("a missing pack.json throws", (t) => {
  const dir = makeDir(t);
  assert.throws(() => readPack(dir), /pack\.json/);
});
