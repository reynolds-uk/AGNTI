// The start: what it offers, in which order, what ticks each step and when it is finished.
import test from "node:test";
import assert from "node:assert/strict";
import {
  FIRST_DAY_LINE,
  FIRST_DAY_OPTIONAL_LABEL,
  FIRST_DAY_TITLE,
  FIRST_DAY_WELCOME,
  firstDayFinished,
  firstDayRows,
  firstDayUntouched,
  putInRows,
} from "../src/first-day-model.ts";
import type { FirstDayFacts } from "../src/first-day-model.ts";

const ALL = { canAsk: true, canUsePasskey: true };

test("the welcome says in one plain sentence what AGNTI is for", () => {
  assert.equal(FIRST_DAY_WELCOME, "Welcome to AGNTI");
  assert.equal(FIRST_DAY_TITLE, "Start here");
  assert.match(FIRST_DAY_LINE, /^[A-Z][^.!?]*\.$/);
  assert.match(FIRST_DAY_LINE, /machine you own/);
});

test("the steps come in the order a person would want them, each with what it does", () => {
  const rows = firstDayRows({}, ALL);
  assert.deepEqual(rows.map((row) => [row.key, row.title, row.go]), [
    ["first-note", "Keep a note", "capture"],
    ["bring-in", "Bring in notes you already have", "bring-in"],
    ["sample", "Look around with the sample", "sample"],
    ["first-question", "Ask a question", "chat"],
    ["passkey", "Set up Face ID or Touch ID", "passkey"],
  ]);
  assert.deepEqual(putInRows(), rows.slice(0, 3));
});

// Fault: a step told a person on a phone to run a command, and another said "a short list of their own".
test("no step names a file, a folder, a command or a list", () => {
  for (const abilities of [ALL, { canAsk: false }, {}]) {
    for (const row of firstDayRows({}, abilities)) {
      assert.doesNotMatch(`${row.title} ${row.line ?? ""}`, /\/|\.ts\b|\bnode\b|command|Record machine|\blist\b|!/i, row.key);
    }
  }
  assert.doesNotMatch(FIRST_DAY_LINE, /\blist\b|!/);
});

test("a question is offered only when a chat model answers, else it says what is needed and opens System", () => {
  const ask = (canAsk: boolean | null, facts: FirstDayFacts = {}) =>
    firstDayRows(facts, { canAsk }).find((row) => row.key === "first-question");
  assert.equal(ask(true)?.go, "chat");
  assert.equal(ask(false)?.go, "system");
  assert.equal(ask(false)?.line, "This needs a chat model first. Choose one in System.");
  assert.equal(ask(null)?.go, null, "not known yet: it is shown and cannot be pressed");
  assert.equal(ask(null)?.line, undefined);
  assert.equal(ask(false, { hasAsked: true })?.done, true, "a question once asked stays done");
});

test("Face ID is optional, and only offered where the device can do it or it is set up", () => {
  const passkey = (facts: FirstDayFacts, canUsePasskey: boolean | null) =>
    firstDayRows(facts, { canUsePasskey }).find((row) => row.key === "passkey");
  assert.equal(FIRST_DAY_OPTIONAL_LABEL, "Optional");
  assert.equal(passkey({}, true)?.optional, true);
  assert.equal(passkey({}, false), undefined);
  assert.equal(passkey({}, null), undefined);
  assert.equal(passkey({ hasPasskey: true }, false)?.done, true);
});

test("each fact ticks its own step and no other", () => {
  const facts = ["hasAddedNotes", "hasBroughtNotes", "hasSample", "hasAsked", "hasPasskey"] as const;
  facts.forEach((fact, index) => {
    const done = firstDayRows({ [fact]: true }, ALL).map((row) => row.done);
    assert.deepEqual(done, facts.map((_, at) => at === index), fact);
  });
});

test("the start is finished once something of the person's own is in and a question was asked", () => {
  assert.equal(firstDayFinished({ hasAddedNotes: true, hasAsked: true }), true);
  assert.equal(firstDayFinished({ hasBroughtNotes: true, hasAsked: true }), true);
  assert.equal(firstDayFinished({ hasSample: true, hasAsked: true }), false, "the sample is not their own");
  assert.equal(firstDayFinished({ hasAddedNotes: true, hasBroughtNotes: true, hasSample: true }), false);
  assert.equal(firstDayFinished({}), false);
});

test("the welcome makes way for a plain heading as soon as anything is done, Face ID aside", () => {
  assert.equal(firstDayUntouched({}), true);
  assert.equal(firstDayUntouched({ hasPasskey: true }), true);
  for (const fact of ["hasAddedNotes", "hasBroughtNotes", "hasSample", "hasAsked"]) {
    assert.equal(firstDayUntouched({ [fact]: true }), false, fact);
  }
});
