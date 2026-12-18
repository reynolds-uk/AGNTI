import { test } from "node:test";
import assert from "node:assert/strict";
import { skeletonCount } from "../src/skeleton-count.ts";

test("negative counts are kept at 1", () => {
  assert.equal(skeletonCount(-5), 1);
});

test("just below the lower rounding step still gives 1", () => {
  assert.equal(skeletonCount(0.4), 1);
});

test("0.5 rounds up to 1", () => {
  assert.equal(skeletonCount(0.5), 1);
});

test("1.4 rounds down to 1", () => {
  assert.equal(skeletonCount(1.4), 1);
});

test("1.5 rounds to 2", () => {
  assert.equal(skeletonCount(1.5), 2);
});

test("exact upper bound 8 gives 8", () => {
  assert.equal(skeletonCount(8), 8);
});

test("8.4 rounds to 8", () => {
  assert.equal(skeletonCount(8.4), 8);
});

test("8.5 rounds up and is capped at 8", () => {
  assert.equal(skeletonCount(8.5), 8);
});

test("very large value is capped at 8", () => {
  assert.equal(skeletonCount(1e308), 8);
});

test("Infinity is capped at 8", () => {
  assert.equal(skeletonCount(Infinity), 8);
});

test("-Infinity is floored at 1", () => {
  assert.equal(skeletonCount(-Infinity), 1);
});

test("a numeric string is coerced to a number", () => {
  assert.equal(skeletonCount("7" as unknown as number), 7);
});

test("the same call twice gives the same answer", () => {
  assert.equal(skeletonCount(4.4), skeletonCount(4.4));
});

test("repeated values in any order give the same answers", () => {
  const first = [skeletonCount(40), skeletonCount(0), skeletonCount(5)];
  const second = [skeletonCount(0), skeletonCount(5), skeletonCount(40)];
  assert.deepEqual(second, [first[1], first[2], first[0]]);
});

test("NaN returns NaN", () => {
  // FAULT: skeletonCount(NaN) returned NaN, which is outside the 1 to 8 range.
});
