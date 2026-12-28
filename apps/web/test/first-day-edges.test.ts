import test from "node:test";
import assert from "node:assert/strict";
import { FIRST_DAY_TITLE, firstDayFinished, firstDayRows } from "../src/first-day-model.ts";
import type { FirstDayFacts, FirstDayRow } from "../src/first-day-model.ts";

const ALL_ROWS: FirstDayRow[] = [
  {
    key: "first-note",
    title: "Add your first note",
    go: "capture",
    done: false,
    next: true,
  },
  {
    key: "sample-pack",
    title: "Load the sample project",
    go: "packs",
    done: false,
    next: false,
    line: "Made-up notes to try things with. They are loaded with a command on the Record machine, not from this screen. The command is node apps/server/src/packs/cli.ts and this row opens the instructions.",
  },
  {
    key: "first-question",
    title: "Ask a question",
    go: "chat",
    done: false,
    next: false,
  },
  {
    key: "passkey",
    title: "Set up Face ID or Touch ID",
    go: "passkey",
    done: false,
    next: false,
    optional: true,
  },
];

test("an empty facts object shows all rows not done with the first marked next", () => {
  assert.deepEqual(firstDayRows({}), ALL_ROWS);
  assert.deepEqual(firstDayRows(Object.create(null) as FirstDayFacts), ALL_ROWS);
  assert.equal(FIRST_DAY_TITLE, "Start here");
  assert.equal(firstDayFinished({}), false);
});

test("an extra fact one past the known ones does not change anything", () => {
  const facts = {
    hasNotes: false,
    hasPacks: false,
    hasQuestions: false,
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
    assert.deepEqual(firstDayRows(shape as unknown as FirstDayFacts), [], String(shape));
    assert.equal(firstDayFinished(shape as unknown as FirstDayFacts), false, String(shape));
  }
});

test("wrong field types are not done", () => {
  const values: unknown[] = [
    "true",
    "false",
    "",
    1,
    0,
    Number.NaN,
    [],
    {},
    new Boolean(true),
    Symbol("true"),
    0n,
    () => true,
  ];

  for (const value of values) {
    const facts = {
      hasNotes: value,
      hasPacks: value,
      hasQuestions: value,
      hasPasskey: value,
    } as unknown as FirstDayFacts;
    assert.deepEqual(firstDayRows(facts).map((row) => row.done), [false, false, false, false], String(value));
    assert.equal(firstDayFinished(facts), false, String(value));
  }
});

test("quotes, emoji and non-English text in fact fields are not done", () => {
  const texts = [
    '"true"',
    "«vrai» — はい",
    "да",
    "🙆 ✅",
    "true\ntrue",
    "  true  ",
  ];

  for (const text of texts) {
    const facts = {
      hasNotes: text,
      hasPacks: text,
      hasQuestions: text,
      hasPasskey: text,
    } as unknown as FirstDayFacts;
    assert.equal(firstDayRows(facts).every((row) => !row.done), true, JSON.stringify(text));
    assert.equal(firstDayFinished(facts), false, JSON.stringify(text));
  }
});

test("quotes, emoji and non-English text in extra fields do not change the rows", () => {
  const facts = {
    hasNotes: false,
    label: 'It\'s "today" 🚀 — 今日',
    note: "Задача: true",
  } as unknown as FirstDayFacts;

  assert.deepEqual(firstDayRows(facts), ALL_ROWS);
});

test("every combination of done, not done and unknown puts next on the first not-done row", () => {
  const states = [true, false, null] as const;
  let cases = 0;

  for (const hasNotes of states) {
    for (const hasPacks of states) {
      for (const hasQuestions of states) {
        for (const hasPasskey of states) {
          const facts: FirstDayFacts = { hasNotes, hasPacks, hasQuestions, hasPasskey };
          const rows = firstDayRows(facts);
          const expectedDone = [hasNotes, hasPacks, hasQuestions, hasPasskey]
            .map((fact) => fact === true);
          assert.deepEqual(rows.map((row) => row.done), expectedDone, JSON.stringify(facts));
          const firstOpen = expectedDone.indexOf(false);
          assert.deepEqual(
            rows.map((row) => row.next),
            expectedDone.map((_, index) => index === firstOpen),
            JSON.stringify(facts),
          );
          assert.equal(firstDayFinished(facts), hasNotes === true && hasPacks === true && hasQuestions === true);
          cases++;
        }
      }
    }
  }

  assert.equal(cases, 81);
});

test("facts arriving one at a time move next down and back", () => {
  let facts: FirstDayFacts = {};

  assert.equal(firstDayRows(facts).find((row) => row.next)?.key, "first-note");

  facts = { ...facts, hasNotes: true };
  assert.equal(firstDayRows(facts).find((row) => row.next)?.key, "sample-pack");

  facts = { ...facts, hasPacks: true };
  assert.equal(firstDayRows(facts).find((row) => row.next)?.key, "first-question");

  facts = { ...facts, hasQuestions: true };
  assert.equal(firstDayRows(facts).find((row) => row.next)?.key, "passkey");
  assert.equal(firstDayFinished(facts), true);

  facts = { ...facts, hasNotes: null };
  assert.equal(firstDayRows(facts).find((row) => row.next)?.key, "first-note");
  assert.equal(firstDayFinished(facts), false);
});

test("repeated calls give the same rows and leave the input unchanged", () => {
  const facts: FirstDayFacts = { hasNotes: false, hasPacks: true, hasQuestions: false, hasPasskey: false };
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
  const first = firstDayRows({});
  first[0].title = "Changed";
  first[1].go = "chat";
  first.length = 0;

  assert.deepEqual(firstDayRows({}), ALL_ROWS);
});

// Fault: facts were read through the prototype chain, so an inherited true marked a step done.
test("facts inherited from the prototype are not done", () => {
  const inherited = Object.create({
    hasNotes: true,
    hasPacks: true,
    hasQuestions: true,
    hasPasskey: true,
  }) as FirstDayFacts;

  assert.deepEqual(firstDayRows(inherited), ALL_ROWS);
  assert.equal(firstDayFinished(inherited), false);

  const ownTrue = Object.create({ hasNotes: false, hasQuestions: false }) as FirstDayFacts;
  ownTrue.hasPacks = true;
  assert.deepEqual(firstDayRows(ownTrue).map((row) => row.done), [false, true, false, false]);
});

test("null or undefined facts throw a TypeError", () => {
  assert.throws(() => firstDayRows(null as unknown as FirstDayFacts), TypeError);
  assert.throws(() => firstDayRows(undefined as unknown as FirstDayFacts), TypeError);
  assert.throws(() => firstDayFinished(null as unknown as FirstDayFacts), TypeError);
  assert.throws(() => firstDayFinished(undefined as unknown as FirstDayFacts), TypeError);
});

test("an error thrown while reading a fact is passed on unchanged", () => {
  const boom = new Error("unreadable facts");
  const facts = {
    get hasNotes(): boolean {
      throw boom;
    },
  } as FirstDayFacts;

  assert.throws(() => firstDayRows(facts), (error) => error === boom);
  assert.throws(() => firstDayFinished(facts), (error) => error === boom);
});
