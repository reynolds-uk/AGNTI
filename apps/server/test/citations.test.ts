import { test } from "node:test";
import assert from "node:assert/strict";
import { citedNumbers, validCitations, stripInvalid } from "../src/chat/citations.ts";

test("finds a single citation", () => {
  assert.deepEqual(citedNumbers("The roof is cedar [2]."), [2]);
});

test("finds comma-separated citations", () => {
  assert.deepEqual(citedNumbers("Both sources agree [1, 3]."), [1, 3]);
  assert.deepEqual(citedNumbers("Both sources agree [1,3]."), [1, 3]);
});

test("finds adjacent citations", () => {
  assert.deepEqual(citedNumbers("The walls [1][3] are timber."), [1, 3]);
});

test("keeps first-seen order and drops repeats", () => {
  assert.deepEqual(citedNumbers("First [3], then [1], then [3] again and [2, 1]."), [3, 1, 2]);
});

test("ignores text that is not a citation", () => {
  assert.deepEqual(citedNumbers("A note [x], an empty [] and a word [abc]."), []);
});

test("allows spaces inside brackets", () => {
  assert.deepEqual(citedNumbers("Check [ 2 ] and [ 1 , 3 ]."), [2, 1, 3]);
});

test("ignores numbers inside code spans", () => {
  assert.deepEqual(citedNumbers("Use `arr[2]` and `x[1][3]` but see [4]."), [4]);
  assert.deepEqual(citedNumbers("Only code: `[9]`."), []);
  assert.deepEqual(citedNumbers("``double `backtick` span [9]`` then [1]."), [1]);
});

test("returns nothing when there are no citations", () => {
  assert.deepEqual(citedNumbers("No citations here at all."), []);
});

test("validCitations keeps only numbers in 1..count", () => {
  assert.deepEqual(validCitations("See [1], [0], [3] and [9].", 2), [1]);
});

test("validCitations keeps both boundaries", () => {
  assert.deepEqual(validCitations("From [1] to [4].", 4), [1, 4]);
});

test("validCitations ignores code spans", () => {
  assert.deepEqual(validCitations("Code `[2]`, real [3], missing [8].", 3), [3]);
});

test("stripInvalid removes a lone invalid citation and the space before it", () => {
  assert.equal(stripInvalid("Yes [1]. Also [7].", 2), "Yes [1]. Also.");
});

test("stripInvalid removes only the invalid numbers from a mixed citation", () => {
  assert.equal(stripInvalid("See [1, 9].", 2), "See [1].");
});

test("stripInvalid removes a citation to zero", () => {
  assert.equal(stripInvalid("Claim [0] and claim [1].", 1), "Claim and claim [1].");
});

test("stripInvalid leaves a valid answer untouched", () => {
  const answer = "Yes [1]. Also [1, 2].";
  assert.equal(stripInvalid(answer, 2), answer);
});

test("stripInvalid handles an invalid citation at the start", () => {
  assert.equal(stripInvalid("[9]Yes [1].", 2), "Yes [1].");
});

test("stripInvalid handles adjacent invalid citations", () => {
  assert.equal(stripInvalid("Fact [7][9] holds.", 2), "Fact holds.");
});

test("stripInvalid keeps spaces inside valid citations readable", () => {
  assert.equal(stripInvalid("See [ 2 ] and [ 1 , 9 ].", 2), "See [2] and [1].");
});

test("stripInvalid ignores citations inside code spans", () => {
  assert.equal(stripInvalid("Code `a[9]` stays, but [9] goes [1].", 2), "Code `a[9]` stays, but goes [1].");
});

test("stripInvalid with no citations returns the answer", () => {
  const answer = "Plain answer, no sources.";
  assert.equal(stripInvalid(answer, 3), answer);
});

test("marks written another way are read, and written the way that was asked", () => {
  for (const mark of ["[1-3]", "[1–3]", "[1; 2; 3]", "[1, 2 and 3]", "[1 & 2, 3]"]) {
    assert.equal(stripInvalid(`Rent is up ${mark}.`, 3), "Rent is up [1, 2, 3].", mark);
    assert.deepEqual(validCitations(`Rent is up ${mark}.`, 3), [1, 2, 3], mark);
  }
  assert.equal(stripInvalid("Rent is up 【2】.", 3), "Rent is up [2].");
});

test("years and other things in brackets are not taken for sources", () => {
  for (const words of ["The lease [2019-2020] ended.", "Pick [3-1].", "Take [1-40]."]) assert.equal(stripInvalid(words, 5), words);
});
