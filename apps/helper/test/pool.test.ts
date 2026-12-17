import { test } from "node:test";
import assert from "node:assert/strict";
import { UserPool } from "../src/index.ts";

test("leases users until none are free, then returns null", () => {
  const pool = new UserPool(["jobuser1", "jobuser2"]);
  assert.equal(pool.lease("one"), "jobuser1");
  assert.equal(pool.lease("two"), "jobuser2");
  assert.equal(pool.lease("three"), null);
  assert.deepEqual(pool.state, { free: [], busy: ["jobuser1", "jobuser2"], held: [] });
});

test("a user is not handed out twice while busy", () => {
  const pool = new UserPool(["jobuser1"]);
  assert.equal(pool.lease("one"), "jobuser1");
  assert.equal(pool.lease("two"), null);
  assert.equal(pool.lease("three"), null);
  assert.deepEqual(pool.state.busy, ["jobuser1"]);
});

test("releasing as clean frees the user for the next lease", () => {
  const pool = new UserPool(["jobuser1"]);
  assert.equal(pool.lease("one"), "jobuser1");
  pool.release("jobuser1", true);
  assert.deepEqual(pool.state, { free: ["jobuser1"], busy: [], held: [] });
  assert.equal(pool.lease("two"), "jobuser1");
});

test("releasing as not clean holds the user and does not hand it out again", () => {
  const pool = new UserPool(["jobuser1", "jobuser2"]);
  assert.equal(pool.lease("one"), "jobuser1");
  pool.release("jobuser1", false);
  assert.deepEqual(pool.state, { free: ["jobuser2"], busy: [], held: ["jobuser1"] });
  assert.equal(pool.lease("two"), "jobuser2");
  assert.equal(pool.lease("three"), null);
  assert.ok(!pool.state.free.includes("jobuser1"));
});

test("releasing a user the pool does not know changes nothing", () => {
  const pool = new UserPool(["jobuser1", "jobuser2"]);
  assert.equal(pool.lease("one"), "jobuser1");
  pool.release("jobuser9", true);
  pool.release("jobuser9", false);
  assert.deepEqual(pool.state, { free: ["jobuser2"], busy: ["jobuser1"], held: [] });
});

test("releasing a free or already released user changes nothing", () => {
  const pool = new UserPool(["jobuser1", "jobuser2"]);
  pool.release("jobuser1", true);
  assert.deepEqual(pool.state, { free: ["jobuser1", "jobuser2"], busy: [], held: [] });
  assert.equal(pool.lease("one"), "jobuser1");
  pool.release("jobuser1", true);
  pool.release("jobuser1", false);
  assert.deepEqual(pool.state, { free: ["jobuser2", "jobuser1"], busy: [], held: [] });
});
