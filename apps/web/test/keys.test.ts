import { test } from "node:test";
import assert from "node:assert/strict";
import { nextTab } from "../src/keys.ts";

test("g then t gives today", () => {
  const first = nextTab(null, "g", 100, 0);
  assert.deepEqual(first, { tab: null, pending: "g" });
  assert.deepEqual(nextTab(first.pending, "t", 200, 100), { tab: "today", pending: null });
});

test("G then W gives work", () => {
  const first = nextTab(null, "G", 100, 0);
  assert.deepEqual(first, { tab: null, pending: "g" });
  assert.deepEqual(nextTab(first.pending, "W", 200, 100), { tab: "work", pending: null });
});

test("g then x gives nothing", () => {
  const first = nextTab(null, "g", 100, 0);
  assert.deepEqual(nextTab(first.pending, "x", 200, 100), { tab: null, pending: null });
});

test("g then t after 1200 ms gives nothing", () => {
  const first = nextTab(null, "g", 100, 0);
  assert.deepEqual(nextTab(first.pending, "t", 1300, 100), { tab: null, pending: null });
});

test("t alone gives nothing", () => {
  assert.deepEqual(nextTab(null, "t", 100, 0), { tab: null, pending: null });
});
