import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { UserPool } from "../src/index.ts";

function withTempDir(fn: (dir: string) => void) {
  const dir = mkdtempSync(join(tmpdir(), "agnti-pool-held-"));
  try {
    fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("a held user stays held after a new pool starts from the same file, and the file is private", () => {
  withTempDir((dir) => {
    const heldFile = join(dir, "held.txt");
    const pool = new UserPool(["jobuser1", "jobuser2"], heldFile);
    assert.equal(pool.lease("one"), "jobuser1");
    pool.release("jobuser1", false);
    assert.deepEqual(pool.state, { free: ["jobuser2"], busy: [], held: ["jobuser1"] });
    assert.equal(statSync(heldFile).mode & 0o777, 0o600);

    const restarted = new UserPool(["jobuser1", "jobuser2"], heldFile);
    assert.deepEqual(restarted.state, { free: ["jobuser2"], busy: [], held: ["jobuser1"] });
    assert.equal(restarted.lease("two"), "jobuser2");
    assert.equal(restarted.lease("three"), null);
  });
});

test("a missing held file means no users are held", () => {
  withTempDir((dir) => {
    const pool = new UserPool(["jobuser1"], join(dir, "missing.txt"));
    assert.deepEqual(pool.state, { free: ["jobuser1"], busy: [], held: [] });
  });
});

test("a pool with no held file behaves as before", () => {
  const pool = new UserPool(["jobuser1", "jobuser2"]);
  assert.equal(pool.lease("one"), "jobuser1");
  pool.release("jobuser1", false);
  assert.deepEqual(pool.state, { free: ["jobuser2"], busy: [], held: ["jobuser1"] });
  assert.equal(pool.lease("two"), "jobuser2");

  const restarted = new UserPool(["jobuser1", "jobuser2"]);
  assert.deepEqual(restarted.state, { free: ["jobuser1", "jobuser2"], busy: [], held: [] });
});
