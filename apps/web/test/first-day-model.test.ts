import test from "node:test";
import assert from "node:assert/strict";
import {
  FIRST_DAY_OPTIONAL_LABEL,
  FIRST_DAY_TITLE,
  SAMPLE_PROJECT_LINE,
  firstDayFinished,
  firstDayProgress,
  firstDayRows,
} from "../src/first-day-model.ts";

const ORDER = [
  "Add your first note",
  "Load the sample project",
  "Ask a question",
  "Set up Face ID or Touch ID",
];

const NONE_DONE = {
  hasNotes: false,
  hasPacks: false,
  hasQuestions: false,
  hasPasskey: false,
};

test("the group is titled Start here", () => {
  assert.equal(FIRST_DAY_TITLE, "Start here");
});

test("the four rows come in the right order with their actions and plain line", () => {
  const rows = firstDayRows(NONE_DONE);

  assert.deepEqual(rows.map((row) => row.title), ORDER);
  assert.deepEqual(rows.map((row) => row.go), ["capture", "packs", "chat", "passkey"]);
  assert.deepEqual(rows.map((row) => row.key), ["first-note", "sample-pack", "first-question", "passkey"]);
  assert.equal(rows[1]?.line, "Made-up notes to try things with. They are loaded with a command on the Record machine, not from this screen. The command is node apps/server/src/packs/cli.ts and this row opens the instructions.");
  assert.equal(SAMPLE_PROJECT_LINE, "Made-up notes to try things with. They are loaded with a command on the Record machine, not from this screen. The command is node apps/server/src/packs/cli.ts and this row opens the instructions.");
  assert.equal(rows.filter((row) => row.line !== undefined).length, 1);
});

test("each fact marks only its own step done", () => {
  assert.deepEqual(firstDayRows({ ...NONE_DONE, hasNotes: true }).map((row) => row.done), [true, false, false, false]);
  assert.deepEqual(firstDayRows({ ...NONE_DONE, hasPacks: true }).map((row) => row.done), [false, true, false, false]);
  assert.deepEqual(firstDayRows({ ...NONE_DONE, hasQuestions: true }).map((row) => row.done), [false, false, true, false]);
  assert.deepEqual(firstDayRows({ ...NONE_DONE, hasPasskey: true }).map((row) => row.done), [false, false, false, true]);
});

test("next moves down as steps are done, with only one next at a time", () => {
  const cases = [
    { facts: NONE_DONE, next: 0 },
    { facts: { ...NONE_DONE, hasNotes: true }, next: 1 },
    { facts: { ...NONE_DONE, hasNotes: true, hasPacks: true }, next: 2 },
    { facts: { ...NONE_DONE, hasNotes: true, hasPacks: true, hasQuestions: true }, next: 3 },
  ];

  for (const { facts, next } of cases) {
    const rows = firstDayRows(facts);
    assert.deepEqual(rows.map((row) => row.next), rows.map((_, index) => index === next));
    assert.equal(rows.filter((row) => row.next).length, 1);
  }
});

test("no row is next when all steps are done", () => {
  const rows = firstDayRows({ hasNotes: true, hasPacks: true, hasQuestions: true, hasPasskey: true });
  assert.deepEqual(rows.map((row) => row.done), [true, true, true, true]);
  assert.deepEqual(rows.map((row) => row.next), [false, false, false, false]);
});

test("firstDayFinished is true once the three steps are done, passkey aside", () => {
  assert.equal(firstDayFinished(NONE_DONE), false);
  assert.equal(firstDayFinished({ hasNotes: true, hasPacks: true, hasQuestions: false, hasPasskey: true }), false);
  assert.equal(firstDayFinished({ hasNotes: true, hasPacks: true, hasQuestions: true, hasPasskey: false }), true);
  assert.equal(firstDayFinished({ hasNotes: true, hasPacks: true, hasQuestions: true, hasPasskey: true }), true);
});

test("facts missing or unknown leave every step not done with the first marked next", () => {
  assert.deepEqual(firstDayRows({}).map((row) => row.done), [false, false, false, false]);
  assert.deepEqual(firstDayRows({}).map((row) => row.next), [true, false, false, false]);
  assert.deepEqual(
    firstDayRows({ hasNotes: undefined, hasPacks: null, hasQuestions: null, hasPasskey: undefined })
      .map((row) => row.done),
    [false, false, false, false],
  );
  assert.equal(firstDayFinished({}), false);
});

test("the older passkey row keeps its words", () => {
  const passkey = firstDayRows({}).find((row) => row.go === "passkey");
  assert.deepEqual(passkey, {
    key: "passkey",
    title: "Set up Face ID or Touch ID",
    go: "passkey",
    done: false,
    next: false,
    optional: true,
  });
});

test("the fourth row is marked optional while the progress counts the three", () => {
  const facts = { hasNotes: true, hasPacks: true, hasQuestions: false, hasPasskey: false };
  const rows = firstDayRows(facts);
  assert.equal(rows.length, 4);
  assert.equal(FIRST_DAY_OPTIONAL_LABEL, "Optional");
  assert.deepEqual(rows.map((row) => row.optional === true), [false, false, false, true]);
  assert.equal(firstDayProgress(facts), "2 of 3 first steps done");
  const doneOptional = firstDayRows({ ...facts, hasPasskey: true });
  assert.equal(doneOptional[3]?.done, true);
  assert.equal(doneOptional[3]?.optional, true);
  assert.equal(firstDayProgress({ ...facts, hasPasskey: true }), "2 of 3 first steps done");
});

test("a caller passing only the pack fact still sees the original single row", () => {
  const rows = firstDayRows({ hasPacks: false });
  assert.deepEqual(rows.map((row) => row.title), ["Load the sample pack"]);
  assert.equal(rows[0]?.next, true);
  assert.equal(rows[0]?.done, false);
});
