import test from "node:test";
import assert from "node:assert/strict";
import { FIRST_DAY_TITLE, firstDayRows } from "../src/first-day-model.ts";
import type { FirstDayFacts, FirstDayRow } from "../src/first-day-model.ts";

const ALL_ROWS: FirstDayRow[] = [
  { key: "first-question", title: "Ask your first question", go: "chat" },
  { key: "sample-pack", title: "Load the sample pack", go: "packs" },
  { key: "passkey", title: "Set up Face ID or Touch ID", go: "passkey" },
];

test("an empty facts object shows no rows and leaves the title alone", () => {
  assert.deepEqual(firstDayRows({}), []);
  assert.deepEqual(firstDayRows(Object.create(null) as FirstDayFacts), []);
  assert.equal(FIRST_DAY_TITLE, "Start here");
});

test("all three facts false is the largest input and shows all three rows in order", () => {
  assert.deepEqual(firstDayRows({ hasNotes: false, hasPacks: false, hasPasskey: false }), ALL_ROWS);
});

test("a fourth fact one past the known three is ignored", () => {
  const facts = {
    hasNotes: false,
    hasPacks: false,
    hasPasskey: false,
    hasProfiles: false,
  } as unknown as FirstDayFacts;

  assert.deepEqual(firstDayRows(facts), ALL_ROWS);
});

test("wrong top-level shapes show no rows", () => {
  const shapes: unknown[] = [
    [],
    [false, false, false],
    "facts",
    "",
    0,
    Number.NaN,
    true,
    false,
    () => false,
    Symbol("facts"),
    0n,
  ];

  for (const shape of shapes) {
    assert.deepEqual(
      firstDayRows(shape as unknown as FirstDayFacts),
      [],
      String(shape),
    );
  }
});

test("wrong field types are unknown and never count as not done", () => {
  const values: unknown[] = [
    "false",
    "",
    "true",
    0,
    1,
    Number.NaN,
    [],
    {},
    new Boolean(false),
    Symbol("false"),
    0n,
    () => false,
  ];

  for (const value of values) {
    assert.deepEqual(
      firstDayRows({ hasNotes: value } as unknown as FirstDayFacts),
      [],
      String(value),
    );
    assert.deepEqual(
      firstDayRows({ hasPacks: value } as unknown as FirstDayFacts),
      [],
      String(value),
    );
    assert.deepEqual(
      firstDayRows({ hasPasskey: value } as unknown as FirstDayFacts),
      [],
      String(value),
    );
  }
});

test("a wrong field type does not hide another field that is really not done", () => {
  const facts = {
    hasNotes: "false",
    hasPacks: {},
    hasPasskey: false,
  } as unknown as FirstDayFacts;

  assert.deepEqual(firstDayRows(facts), [ALL_ROWS[2]]);
});

test("quotes, emoji and non-English text in fact fields are unknown", () => {
  const texts = [
    '"false"',
    "«faux» — いいえ",
    "нет",
    "🙅 🚫",
    "falsch\nfalse",
    "  false  ",
  ];

  for (const text of texts) {
    assert.deepEqual(
      firstDayRows({ hasNotes: text, hasPacks: text, hasPasskey: text } as unknown as FirstDayFacts),
      [],
      JSON.stringify(text),
    );
  }
});

test("quotes, emoji and non-English text in extra fields do not change the rows", () => {
  const facts = {
    hasNotes: false,
    label: 'It\'s "today" 🚀 — 今日',
    note: "Задача: false",
  } as unknown as FirstDayFacts;

  assert.deepEqual(firstDayRows(facts), [ALL_ROWS[0]]);
});

test("every combination of done, not done and unknown gives the right rows", () => {
  const states = [true, false, null] as const;
  let cases = 0;

  for (const hasNotes of states) {
    for (const hasPacks of states) {
      for (const hasPasskey of states) {
        const facts: FirstDayFacts = { hasNotes, hasPacks, hasPasskey };
        const expected: FirstDayRow[] = [];
        if (hasNotes === false) expected.push(ALL_ROWS[0]);
        if (hasPacks === false) expected.push(ALL_ROWS[1]);
        if (hasPasskey === false) expected.push(ALL_ROWS[2]);

        assert.deepEqual(firstDayRows(facts), expected, JSON.stringify(facts));
        cases++;
      }
    }
  }

  assert.equal(cases, 27);
});

test("undefined facts are unknown and show no rows", () => {
  const facts: FirstDayFacts = {
    hasNotes: undefined,
    hasPacks: undefined,
    hasPasskey: undefined,
  };
  assert.deepEqual(firstDayRows(facts), []);
});

test("facts arriving one at a time each change only their own row", () => {
  let facts: FirstDayFacts = {};

  assert.deepEqual(firstDayRows(facts).map((row) => row.key), []);

  facts = { ...facts, hasPacks: false };
  assert.deepEqual(firstDayRows(facts).map((row) => row.key), ["sample-pack"]);

  facts = { ...facts, hasNotes: false };
  assert.deepEqual(firstDayRows(facts).map((row) => row.key), ["first-question", "sample-pack"]);

  facts = { ...facts, hasPacks: true };
  assert.deepEqual(firstDayRows(facts).map((row) => row.key), ["first-question"]);

  facts = { ...facts, hasNotes: null };
  assert.deepEqual(firstDayRows(facts).map((row) => row.key), []);

  facts = { ...facts, hasPasskey: false };
  assert.deepEqual(firstDayRows(facts).map((row) => row.key), ["passkey"]);
});

test("repeated calls give the same rows and leave the input unchanged", () => {
  const facts: FirstDayFacts = { hasNotes: false, hasPacks: true, hasPasskey: false };
  const snapshot = { ...facts };

  const first = firstDayRows(facts);
  const second = firstDayRows(facts);
  const third = firstDayRows(facts);

  assert.deepEqual(first, second);
  assert.deepEqual(second, third);
  assert.deepEqual(facts, snapshot);
});

// Fault: returned rows were the shared row objects, so changing one call's result changed later calls.
test("changing a returned row or list does not change later calls", () => {
  const first = firstDayRows({ hasNotes: false, hasPacks: false, hasPasskey: false });
  first[0].title = "Changed";
  first[1].go = "chat";
  first.length = 0;

  const second = firstDayRows({ hasNotes: false, hasPacks: false, hasPasskey: false });
  assert.deepEqual(second, ALL_ROWS);
});

// Fault: facts were read through the prototype chain, so an inherited false showed a row.
test("facts inherited from the prototype are unknown and show no rows", () => {
  const inherited = Object.create({
    hasNotes: false,
    hasPacks: false,
    hasPasskey: false,
  }) as FirstDayFacts;

  assert.deepEqual(firstDayRows(inherited), []);

  const ownFalse = Object.create({ hasNotes: true, hasPasskey: true }) as FirstDayFacts;
  ownFalse.hasPacks = false;
  assert.deepEqual(firstDayRows(ownFalse), [ALL_ROWS[1]]);
});

test("null or undefined facts throw a TypeError", () => {
  assert.throws(() => firstDayRows(null as unknown as FirstDayFacts), TypeError);
  assert.throws(() => firstDayRows(undefined as unknown as FirstDayFacts), TypeError);
});

test("an error thrown while reading a fact is passed on unchanged", () => {
  const boom = new Error("unreadable facts");
  const facts = {
    get hasNotes(): boolean {
      throw boom;
    },
  } as FirstDayFacts;

  assert.throws(
    () => firstDayRows(facts),
    (error) => error === boom,
  );
});
