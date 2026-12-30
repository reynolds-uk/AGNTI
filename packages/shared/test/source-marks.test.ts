import test from "node:test";
import assert from "node:assert/strict";
import { markNumbers } from "../src/source-marks.ts";

test("a mark names each source once, however it is written", () => {
  assert.deepEqual(markNumbers("[1-3, 5]", 9), [1, 2, 3, 5]);
  assert.deepEqual(markNumbers("[2, 2]", 9), [2]);
  assert.deepEqual(markNumbers("[1-4,1-4,2]", 4), [1, 2, 3, 4]);
  assert.deepEqual(markNumbers("[1, 12]", 9), [1]);
  for (const not of ["[3-1]", "[2019-2020]"]) assert.equal(markNumbers(not, 9), null);
});
