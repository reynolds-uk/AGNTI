// A promise opened by itself says how it stands.
import { test } from "node:test";
import assert from "node:assert/strict";
import { promiseHereWords, promiseMovedWords } from "../src/promise-actions-model.ts";

const NOW = new Date(2027, 0, 8, 10);
test("a promise opened by itself says whether it is done, and its day", () => {
  assert.deepEqual([promiseHereWords(true, "2027-01-01", NOW), promiseHereWords(false, null, NOW), promiseHereWords(false, "nonsense", NOW)], ["Done.", "No day yet.", "No day yet."]);
  assert.equal(promiseHereWords(false, "2027-01-08", NOW), "Due today.");
  assert.equal(promiseHereWords(false, "2027-01-12", NOW), "Due the 12th.");
  assert.equal(promiseHereWords(false, "2027-01-05", NOW), "Overdue. Due the 5th.");
  assert.equal(promiseMovedWords("2027-01-15", NOW), "Now due the 15th.");
});
