import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { treeHash, treeProblems } from "../priv/tree.ts";

function makeTree(t: { after: (fn: () => void) => void }): string {
  const dir = mkdtempSync(join(tmpdir(), "agnti-priv-tree-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const sub = join(dir, "sub");
  mkdirSync(sub);
  writeFileSync(join(dir, "a.txt"), "alpha");
  writeFileSync(join(sub, "b.txt"), "beta");
  chmodSync(dir, 0o755);
  chmodSync(sub, 0o755);
  chmodSync(join(dir, "a.txt"), 0o644);
  chmodSync(join(sub, "b.txt"), 0o644);
  return dir;
}

test("treeHash is stable for the same tree", (t) => {
  const dir = makeTree(t);
  const first = treeHash(dir);
  assert.match(first, /^[0-9a-f]{64}$/);
  assert.equal(treeHash(dir), first);
});

test("treeHash changes when one byte changes", (t) => {
  const dir = makeTree(t);
  const before = treeHash(dir);
  writeFileSync(join(dir, "a.txt"), "alphb");
  assert.notEqual(treeHash(dir), before);
});

test("treeHash changes when a file is renamed", (t) => {
  const dir = makeTree(t);
  const before = treeHash(dir);
  renameSync(join(dir, "a.txt"), join(dir, "c.txt"));
  assert.notEqual(treeHash(dir), before);
});

test("treeHash changes when a file is added", (t) => {
  const dir = makeTree(t);
  const before = treeHash(dir);
  writeFileSync(join(dir, "extra.txt"), "");
  assert.notEqual(treeHash(dir), before);
});

test("treeProblems accepts a tree owned by the given uid with closed modes", (t) => {
  const dir = makeTree(t);
  assert.deepEqual(treeProblems(dir, process.getuid()), []);
});

test("treeProblems reports a group or other writable file", (t) => {
  const dir = makeTree(t);
  const file = join(dir, "a.txt");
  chmodSync(file, 0o664);
  const problems = treeProblems(dir, process.getuid());
  assert.deepEqual(problems, [{ path: file, why: "group-or-other-writable" }]);
});

test("treeProblems reports a symlink without following it", (t) => {
  const dir = makeTree(t);
  const link = join(dir, "link.txt");
  symlinkSync(join(dir, "a.txt"), link);
  const problems = treeProblems(dir, process.getuid());
  assert.deepEqual(problems, [{ path: link, why: "symlink" }]);
});

test("treeProblems reports every entry when the owner uid differs", (t) => {
  const dir = makeTree(t);
  const problems = treeProblems(dir, process.getuid() + 1);
  assert.equal(problems.length, 4);
  for (const problem of problems) assert.equal(problem.why, "not-root-owned");
  assert.deepEqual(new Set(problems.map((p) => p.path)), new Set([
    dir,
    join(dir, "a.txt"),
    join(dir, "sub"),
    join(dir, "sub", "b.txt"),
  ]));
});
