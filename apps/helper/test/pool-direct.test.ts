import { test } from "node:test";
import assert from "node:assert/strict";
import { UserPool } from "../src/pool.ts";

test("takes every user, then refuses one more", () => {
  const pool = new UserPool(["jobuser1", "jobuser2"]);
  assert.equal(pool.lease("one"), "jobuser1");
  assert.equal(pool.lease("two"), "jobuser2");
  assert.equal(pool.lease("three"), null);
  assert.deepEqual(pool.state, { free: [], busy: ["jobuser1", "jobuser2"], held: [] });
});

test("a released user comes back", () => {
  const pool = new UserPool(["jobuser1"]);
  assert.equal(pool.lease("one"), "jobuser1");
  assert.equal(pool.lease("two"), null);
  pool.release("jobuser1", true);
  assert.deepEqual(pool.state, { free: ["jobuser1"], busy: [], held: [] });
  assert.equal(pool.lease("three"), "jobuser1");
  assert.deepEqual(pool.state, { free: [], busy: ["jobuser1"], held: [] });
});

test("a user released with a failed stop is held and never handed out again", () => {
  const pool = new UserPool(["jobuser1", "jobuser2"]);
  assert.equal(pool.lease("one"), "jobuser1");
  pool.release("jobuser1", false);
  assert.deepEqual(pool.state, { free: ["jobuser2"], busy: [], held: ["jobuser1"] });
  assert.equal(pool.lease("two"), "jobuser2");
  assert.equal(pool.lease("three"), null);
  assert.deepEqual(pool.state.busy, ["jobuser2"]);
});

test("releasing a user who was never taken changes nothing", () => {
  const pool = new UserPool(["jobuser1", "jobuser2"]);
  assert.equal(pool.lease("one"), "jobuser1");
  const before = pool.state;
  pool.release("jobuser2", true);
  pool.release("jobuser2", false);
  pool.release("jobuser9", true);
  pool.release("jobuser9", false);
  assert.deepEqual(pool.state, before);
});

test("users come back in the order they are released", () => {
  const pool = new UserPool(["jobuser1", "jobuser2", "jobuser3"]);
  assert.equal(pool.lease("one"), "jobuser1");
  assert.equal(pool.lease("two"), "jobuser2");
  assert.equal(pool.lease("three"), "jobuser3");
  pool.release("jobuser3", true);
  pool.release("jobuser1", true);
  pool.release("jobuser2", true);
  assert.deepEqual(pool.state.free, ["jobuser3", "jobuser1", "jobuser2"]);
  assert.equal(pool.lease("four"), "jobuser3");
  assert.equal(pool.lease("five"), "jobuser1");
  assert.equal(pool.lease("six"), "jobuser2");
  assert.equal(pool.lease("seven"), null);
});
