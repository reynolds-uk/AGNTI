import { test } from "node:test";
import assert from "node:assert/strict";
import { citedNumbers, validCitations, stripInvalid } from "../src/chat/citations.ts";

test("an empty answer has no citations and strips to empty", () => {
  assert.deepEqual(citedNumbers(""), []);
  assert.deepEqual(validCitations("", 3), []);
  assert.equal(stripInvalid("", 3), "");
});

test("an answer with no citations stays plain and reports none", () => {
  const answer = "Plain answer, no sources.";
  assert.deepEqual(citedNumbers(answer), []);
  assert.deepEqual(validCitations(answer, 3), []);
  assert.equal(stripInvalid(answer, 3), answer);
});

test("an answer that is only citations reads, keeps and strips each marker", () => {
  assert.deepEqual(citedNumbers("[1][2]"), [1, 2]);
  assert.deepEqual(validCitations("[1][2]", 2), [1, 2]);
  assert.equal(stripInvalid("[1][2]", 2), "[1][2]");
  assert.equal(stripInvalid("[1, 9]", 2), "[1]");
  assert.equal(stripInvalid("[ 1 ][ 9 ]", 2), "[1]");
  assert.equal(stripInvalid("[9][8]", 2), "");
  assert.equal(stripInvalid("[9]", 2), "");
  assert.deepEqual(validCitations("[9]", 2), []);
});

test("the two hundredth source is kept and one past it is dropped", () => {
  assert.deepEqual(validCitations("See [200] and [201].", 200), [200]);
  assert.equal(stripInvalid("See [200] and [201].", 200), "See [200] and.");
  assert.deepEqual(validCitations("See [201].", 200), []);
  assert.equal(stripInvalid("See [201].", 200), "See.");
});

test("the largest safe citation number is read and one past it is ignored", () => {
  const largest = Number.MAX_SAFE_INTEGER;
  const past = largest + 1;
  assert.deepEqual(citedNumbers(`See [${largest}].`), [largest]);
  assert.deepEqual(citedNumbers(`See [${past}].`), []);
  assert.deepEqual(validCitations(`See [${largest}] and [${past}].`, largest), [largest]);
  assert.equal(
    stripInvalid(`See [${largest}] and [${past}].`, largest),
    `See [${largest}] and.`,
  );
});

test("a very long answer with a citation at the end is read whole", () => {
  const body = "a".repeat(100_000);
  assert.deepEqual(citedNumbers(`${body} [2]`), [2]);
  assert.equal(stripInvalid(`${body} [2]`, 2), `${body} [2]`);
  assert.equal(stripInvalid(`${body} [9]`, 2), body);
});

// Fault: non-string answers and hostile or missing counts threw a TypeError from property reads; they now return safe empty values.
test("wrong types and wrong shapes never throw and return safe values", () => {
  const badAnswers: unknown[] = [
    null,
    undefined,
    42,
    true,
    {},
    [],
    ["[1]"],
    new String("[1]"),
    () => "[1]",
    Symbol("x"),
    1n,
  ];
  for (const bad of badAnswers) {
    assert.deepEqual(citedNumbers(bad as string), []);
    assert.deepEqual(validCitations(bad as string, 3), []);
    assert.equal(stripInvalid(bad as string, 3), "");
  }
});

test("a hostile answer whose properties throw is not read", () => {
  const getter = {
    get length(): number {
      throw new Error("length read");
    },
    get slice(): never {
      throw new Error("slice read");
    },
  };
  assert.deepEqual(citedNumbers(getter as unknown as string), []);
  assert.deepEqual(validCitations(getter as unknown as string, 3), []);
  assert.equal(stripInvalid(getter as unknown as string, 3), "");
});

test("missing fields give empty results instead of throwing", () => {
  const cited = citedNumbers as (answer?: unknown) => number[];
  const valid = validCitations as (answer: unknown, count?: unknown) => number[];
  const strip = stripInvalid as (answer: unknown, count?: unknown) => string;
  assert.deepEqual(cited(), []);
  assert.deepEqual(cited(undefined), []);
  assert.deepEqual(valid("[1]"), []);
  assert.deepEqual(valid("[1]", undefined), []);
  assert.equal(strip("[1]"), "");
  assert.equal(strip("[1]", undefined), "");
});

test("wrong count types are treated as no allowed sources", () => {
  const badCounts: unknown[] = [
    null,
    "3",
    "",
    {},
    [],
    true,
    Symbol("x"),
    1n,
    NaN,
    Infinity,
    -Infinity,
    0,
    -1,
  ];
  for (const bad of badCounts) {
    assert.deepEqual(validCitations("See [1] and [2].", bad as number), []);
    assert.equal(stripInvalid("See [1] and [2].", bad as number), "See and.");
  }
  const hostile = {
    valueOf(): number {
      throw new Error("valueOf read");
    },
  };
  assert.deepEqual(validCitations("[1]", hostile as unknown as number), []);
  assert.equal(stripInvalid("[1]", hostile as unknown as number), "");
});

test("quotes, emoji and non-English letters are kept exactly", () => {
  const text = 'He said "hi" and \'bye\' 😀 café — 日本語 Привет [1, 2].';
  assert.deepEqual(citedNumbers(text), [1, 2]);
  assert.deepEqual(validCitations(text, 1), [1]);
  assert.equal(stripInvalid(text, 1), 'He said "hi" and \'bye\' 😀 café — 日本語 Привет [1].');
  assert.equal(stripInvalid(text, 2), text);
});

test("names such as toString and __proto__ are plain words, not keys", () => {
  const answer = "toString and __proto__ claim [1], constructor [2].";
  assert.deepEqual(citedNumbers(answer), [1, 2]);
  assert.deepEqual(validCitations(answer, 1), [1]);
  assert.equal(stripInvalid(answer, 1), "toString and __proto__ claim [1], constructor.");
  assert.equal(({} as Record<string, unknown>).polluted, undefined);
});

test("repeated calls give the same answer and share no returned list", () => {
  const answer = "First [3], then [1], then [3] and [9].";
  assert.deepEqual(citedNumbers(answer), [3, 1, 9]);
  assert.deepEqual(citedNumbers(answer), [3, 1, 9]);
  assert.deepEqual(validCitations(answer, 3), [3, 1]);
  assert.deepEqual(validCitations(answer, 3), [3, 1]);
  assert.equal(stripInvalid(answer, 3), "First [3], then [1], then [3] and.");
  assert.equal(stripInvalid(answer, 3), "First [3], then [1], then [3] and.");
  const first = citedNumbers(answer);
  first.push(99);
  assert.deepEqual(citedNumbers(answer), [3, 1, 9]);
});

test("a citation to a note that does not exist is dropped", () => {
  assert.deepEqual(validCitations("See [1], [9] and [3].", 2), [1]);
  assert.deepEqual(citedNumbers("See [1], [9] and [3]."), [1, 9, 3]);
  assert.equal(stripInvalid("See [1], [9] and [3].", 2), "See [1], and.");
  assert.deepEqual(validCitations("See [9].", 2), []);
  assert.equal(stripInvalid("See [9].", 2), "See.");
});

test("the same note cited fifty times is listed once and kept fifty times", () => {
  const cited = Array.from({ length: 50 }, (_, i) => `Point ${i + 1} [1].`).join(" ");
  assert.deepEqual(citedNumbers(cited), [1]);
  assert.deepEqual(validCitations(cited, 1), [1]);
  assert.equal(stripInvalid(cited, 1), cited);
  const stripped = stripInvalid(cited, 1);
  assert.equal((stripped.match(/\[1\]/g) ?? []).length, 50);
  const bad = Array.from({ length: 50 }, () => "[7]").join(" ");
  assert.equal(stripInvalid(`Yes ${bad} done.`, 1), "Yes done.");
});

test("a citation marker split across two stream chunks is read once the chunks join", () => {
  const chunks = ["The roof [1", ", 3] and [", "2]."];
  assert.deepEqual(validCitations(chunks[0], 2), []);
  assert.deepEqual(citedNumbers(chunks.join("")), [1, 3, 2]);
  assert.deepEqual(validCitations(chunks.join(""), 2), [1, 2]);
  assert.equal(stripInvalid(chunks.join(""), 2), "The roof [1] and [2].");
});

test("markers with spaces are read and letters where a number belongs are left as text", () => {
  assert.deepEqual(citedNumbers("Check [ 2 ] and [ 1 , 3 ]."), [2, 1, 3]);
  assert.deepEqual(citedNumbers("Not [x], [1, x], [a1], [1 2], [ ], []."), []);
  assert.equal(stripInvalid("Check [ 2 ] and [ 1 , 9 ].", 2), "Check [2] and [1].");
  assert.equal(
    stripInvalid("Keep [x] and [1, x] as text [1].", 2),
    "Keep [x] and [1, x] as text [1].",
  );
});

test("a citation with a leading zero is read as its number", () => {
  assert.deepEqual(citedNumbers("See [01] and [0]."), [1, 0]);
  assert.deepEqual(validCitations("See [01] and [0].", 1), [1]);
  assert.equal(stripInvalid("See [01] and [0].", 1), "See [1] and.");
});

test("a huge citation number is ignored instead of rounding to another note", () => {
  const huge = "9".repeat(400);
  assert.deepEqual(citedNumbers(`See [${huge}].`), []);
  assert.deepEqual(validCitations(`See [${huge}].`, 2), []);
  assert.equal(stripInvalid(`See [${huge}].`, 2), "See.");
  assert.deepEqual(citedNumbers("See [9007199254740993]."), []);
});

// Fault: the code-span regex backtracked quadratically on long unmatched backtick runs and could match part of a longer run.
test("code spans pair equal backtick runs and handle a very long unmatched run", () => {
  assert.deepEqual(citedNumbers("``double `backtick` [9]`` then [1]."), [1]);
  assert.deepEqual(citedNumbers("```triple [8]``` then [2]."), [2]);
  assert.deepEqual(citedNumbers("``a``` [1]`` [2]."), [2]);
  assert.deepEqual(citedNumbers("Unclosed ` tick and [1]."), [1]);
  assert.deepEqual(citedNumbers("`".repeat(20_000) + " and [1]."), [1]);
  assert.equal(stripInvalid("Code `a[9]` stays, but [9] goes [1].", 2), "Code `a[9]` stays, but goes [1].");
});
