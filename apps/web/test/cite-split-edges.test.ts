import { test } from "node:test";
import assert from "node:assert/strict";
import { splitCitations } from "../src/cite-split.ts";

test("accepts a citation exactly at the lower bound", () => {
  assert.deepEqual(splitCitations("[1]", 1), [{ cite: 1 }]);
});

test("accepts a citation exactly at the upper bound", () => {
  assert.deepEqual(splitCitations("[4]", 4), [{ cite: 4 }]);
});

test("drops a citation just below the lower bound", () => {
  assert.deepEqual(splitCitations("[0]", 3), []);
});

test("drops a citation just above the upper bound", () => {
  assert.deepEqual(splitCitations("[4]", 3), []);
});

test("a count of zero removes the citation and its preceding space", () => {
  assert.deepEqual(splitCitations("Yes [1].", 0), [{ text: "Yes." }]);
});

test("accepts whitespace inside the brackets", () => {
  assert.deepEqual(splitCitations("[ 1 , 2 ]", 3), [{ cite: 1 }, { text: "\u2060" }, { cite: 2 }]);
});

test("parses a leading zero as the citation number", () => {
  assert.deepEqual(splitCitations("[01]", 3), [{ cite: 1 }]);
});

test("leaves an empty bracket as text", () => {
  assert.deepEqual(splitCitations("[]", 3), [{ text: "[]" }]);
});

test("leaves a whitespace-only bracket as text", () => {
  assert.deepEqual(splitCitations("[ ]", 3), [{ text: "[ ]" }]);
});

test("leaves an unclosed bracket as text", () => {
  assert.deepEqual(splitCitations("[1", 3), [{ text: "[1" }]);
});

test("keeps repeated citations as separate parts", () => {
  const wj = "\u2060";
  assert.deepEqual(splitCitations("[1][1][1]", 3), [
    { cite: 1 },
    { text: wj },
    { cite: 1 },
    { text: wj },
    { cite: 1 },
  ]);
});

test("keeps out-of-order citations in the order given", () => {
  const wj = "\u2060";
  assert.deepEqual(splitCitations("[3][1][2]", 3), [
    { cite: 3 },
    { text: wj },
    { cite: 1 },
    { text: wj },
    { cite: 2 },
  ]);
});

test("handles spaces quotes emoji and non-English letters", () => {
  assert.deepEqual(splitCitations('He said "hi" \u{1F600} caf\u00e9 [1]', 3), [
    { text: 'He said "hi" \u{1F600} caf\u00e9\u2060' },
    { cite: 1 },
  ]);
});

test("handles very long input", () => {
  const long = "a".repeat(10000);
  assert.deepEqual(splitCitations(long + " [1]", 3), [{ text: long + "\u2060" }, { cite: 1 }]);
});

test("returns the same parts when called twice with the same input", () => {
  const answer = "See [2] and [1] again.";
  assert.deepEqual(splitCitations(answer, 3), splitCitations(answer, 3));
});

test("returns no parts when a number is passed for the answer", () => {
  assert.deepEqual(splitCitations(42 as unknown as string, 3), []);
});

test("throws when the answer is null", () => {
  assert.throws(() => splitCitations(null as unknown as string, 3), TypeError);
});
