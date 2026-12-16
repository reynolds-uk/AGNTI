import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readResult, RESULT_INSTRUCTION } from "../src/result.ts";

function tempWorkDir(t: { after: (fn: () => void) => void }): string {
  const dir = mkdtempSync(join(tmpdir(), "agnti-result-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test("the instruction tells the engine where to write", () => {
  assert.equal(
    RESULT_INSTRUCTION,
    "When you have finished, write your final answer to the file work/RESULT.md in Markdown. Put each source you used as a numbered link at the end.",
  );
});

test("a missing RESULT.md gives null", (t) => {
  const dir = tempWorkDir(t);
  assert.equal(readResult(dir), null);
});

test("a small file is read whole", (t) => {
  const dir = tempWorkDir(t);
  const text = "# Answer\n\nHello.\n";
  writeFileSync(join(dir, "RESULT.md"), text);
  assert.deepEqual(readResult(dir), { text, truncated: false, bytes: Buffer.byteLength(text) });
});

test("a file over the limit is truncated and says so", (t) => {
  const dir = tempWorkDir(t);
  writeFileSync(join(dir, "RESULT.md"), "abcdef");
  assert.deepEqual(readResult(dir, 4), { text: "abcd", truncated: true, bytes: 4 });
  assert.deepEqual(readResult(dir, 6), { text: "abcdef", truncated: false, bytes: 6 });
});

test("invalid UTF-8 is replaced, not thrown", (t) => {
  const dir = tempWorkDir(t);
  writeFileSync(join(dir, "RESULT.md"), Buffer.from([0x61, 0xff, 0x62]));
  const out = readResult(dir);
  assert.equal(out?.text, "a\uFFFDb");
  assert.equal(out?.bytes, 3);
});

test("a symlink named RESULT.md is refused", (t) => {
  const dir = tempWorkDir(t);
  const target = join(dir, "target.txt");
  writeFileSync(target, "hello");
  symlinkSync(target, join(dir, "RESULT.md"));
  assert.throws(() => readResult(dir), /symlink/);
});

test("a folder named RESULT.md is refused", (t) => {
  const dir = tempWorkDir(t);
  mkdirSync(join(dir, "RESULT.md"));
  assert.throws(() => readResult(dir), /regular file/);
});
