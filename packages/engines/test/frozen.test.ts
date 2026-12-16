import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fingerprint, frozenChanges } from "../src/frozen.ts";

function tempWorkDir(t: { after: (fn: () => void) => void }): string {
  const dir = mkdtempSync(join(tmpdir(), "agnti-frozen-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test("no change gives an empty list", (t) => {
  const dir = tempWorkDir(t);
  writeFileSync(join(dir, "a.test.ts"), "one");
  const before = fingerprint(dir, ["a.test.ts"]);
  const after = fingerprint(dir, ["a.test.ts"]);
  assert.deepEqual(frozenChanges(before, after), []);
});

test("an edited file is reported as changed", (t) => {
  const dir = tempWorkDir(t);
  writeFileSync(join(dir, "a.test.ts"), "one");
  const before = fingerprint(dir, ["a.test.ts"]);
  writeFileSync(join(dir, "a.test.ts"), "two");
  const after = fingerprint(dir, ["a.test.ts"]);
  assert.deepEqual(frozenChanges(before, after), [{ path: "a.test.ts", change: "changed" }]);
});

test("a removed file is reported as removed", (t) => {
  const dir = tempWorkDir(t);
  writeFileSync(join(dir, "a.test.ts"), "one");
  const before = fingerprint(dir, ["a.test.ts"]);
  unlinkSync(join(dir, "a.test.ts"));
  const after = fingerprint(dir, ["a.test.ts"]);
  assert.deepEqual(frozenChanges(before, after), [{ path: "a.test.ts", change: "removed" }]);
});

test("an added file is reported as added", (t) => {
  const dir = tempWorkDir(t);
  const before = fingerprint(dir, ["b.test.ts"]);
  writeFileSync(join(dir, "b.test.ts"), "new");
  const after = fingerprint(dir, ["b.test.ts"]);
  assert.deepEqual(frozenChanges(before, after), [{ path: "b.test.ts", change: "added" }]);
});

test("a path with .. and an absolute path both throw", (t) => {
  const dir = tempWorkDir(t);
  assert.throws(() => fingerprint(dir, ["../x"]), /\.\./);
  assert.throws(() => fingerprint(dir, [join(dir, "x")]), /relative|outside/);
});
