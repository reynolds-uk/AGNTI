import { test } from "node:test";
import assert from "node:assert/strict";
import { skeletonCount } from "../src/skeleton-count.ts";

test("nothing known yet gives 3", () => {
  assert.equal(skeletonCount(null), 3);
});

test("0 gives 1", () => {
  assert.equal(skeletonCount(0), 1);
});

test("5 gives 5", () => {
  assert.equal(skeletonCount(5), 5);
});

test("40 gives 8", () => {
  assert.equal(skeletonCount(40), 8);
});

test("2.6 gives 3", () => {
  assert.equal(skeletonCount(2.6), 3);
});
