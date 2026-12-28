import { test } from "node:test";
import assert from "node:assert/strict";
import { splitCitations } from "../src/cite-split.ts";

test("splits text and citation numbers", () => {
  const wj = "\u2060";
  assert.deepEqual(splitCitations("Yes [1]. And [2, 3].", 3), [
    { text: `Yes${wj}` },
    { cite: 1 },
    { text: `${wj}. And${wj}` },
    { cite: 2 },
    { text: wj },
    { cite: 3 },
    { text: `${wj}.` },
  ]);
});

test("adjacent citations stay separate", () => {
  assert.deepEqual(splitCitations("[1][2]", 2), [{ cite: 1 }, { text: "\u2060" }, { cite: 2 }]);
});

test("drops an out-of-range number and the space before an empty bracket", () => {
  assert.deepEqual(splitCitations("Yes [9].", 3), [{ text: "Yes." }]);
  assert.deepEqual(splitCitations("Yes [2, 9].", 3), [
    { text: "Yes\u2060" },
    { cite: 2 },
    { text: "\u2060." },
  ]);
});

test("leaves a non-numeric bracket as text", () => {
  assert.deepEqual(splitCitations("See [x] here.", 3), [{ text: "See [x] here." }]);
});

test("leaves a citation inside backticks as text", () => {
  assert.deepEqual(splitCitations("Use `[1]` to cite.", 3), [
    { text: "Use `[1]` to cite." },
  ]);
});

test("no citations gives one text part", () => {
  assert.deepEqual(splitCitations("Nothing to cite.", 3), [{ text: "Nothing to cite." }]);
});

test("empty answer gives no parts", () => {
  assert.deepEqual(splitCitations("", 3), []);
});
