// L4-02: a charge above the hold is charged in full, and closes the key.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Keys } from "../src/keys.ts";

test("a charge above the hold is charged in full and closes the key", () => {
  const calls: { result: "overshoot"; key: string; held: number; actual: number }[] = [];
  const keys = new Keys(Date.now, (line) => calls.push(line));
  const { id, token } = keys.mint({
    jobId: "job-test-0001",
    budget: 1000,
    models: ["small-model"],
    expiresAt: "2099-01-01T00:00:00Z",
    maxTokensPerRequest: 100,
  });
  const k = keys.get(id)!;
  assert.equal(k.overshoots, 0);

  assert.equal(keys.reserve(k, 10), true);
  assert.equal(keys.settle(k, 10, 4), 4);
  assert.equal(k.spent, 4);
  assert.equal(k.closed, false);
  assert.equal(k.overshoots, 0);
  assert.equal(calls.length, 0);

  assert.equal(keys.reserve(k, 10), true);
  assert.equal(keys.settle(k, 10, 15), 15);
  assert.equal(k.spent, 19);
  assert.equal(k.reserved, 0);
  assert.equal(k.closed, true);
  assert.equal(k.overshoots, 1);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], { result: "overshoot", key: k.id, held: 10, actual: 15 });
  assert.equal(keys.check(token), "key closed");

  assert.equal(keys.settle(k, 0, -5), 0);
  assert.equal(k.spent, 19);
});
