import test from "node:test";
import assert from "node:assert/strict";
import { countWords } from "../src/count-words.ts";

test("a count uses its one word for one and its many word for everything else", () => {
  assert.equal(countWords(0, "item", "items"), "0 items");
  assert.equal(countWords(1, "item", "items"), "1 item");
  assert.equal(countWords(2, "item", "items"), "2 items");
  assert.equal(countWords(1000000, "item", "items"), "1000000 items");
});

test("a count that is not whole, negative or not finite reads as a safe whole count", () => {
  assert.equal(countWords(2.9, "item", "items"), "2 items");
  assert.equal(countWords(1.5, "item", "items"), "1 item");
  assert.equal(countWords(-5, "item", "items"), "0 items");
  assert.equal(countWords(Number.NaN, "item", "items"), "0 items");
  assert.equal(countWords(Number.POSITIVE_INFINITY, "item", "items"), "0 items");
});

test("a caller can give the words for none and a way to write the number", () => {
  assert.equal(countWords(0, "item", "items", "No items yet."), "No items yet.");
  assert.equal(countWords(1, "item", "items", "No items yet."), "1 item");
  assert.equal(
    countWords(1200, "item", "items", undefined, (value) => value.toLocaleString("en-GB")),
    "1,200 items",
  );
});
