import test from "node:test";
import assert from "node:assert/strict";
import { firstDayFinished, firstDayRows, putInRows } from "../src/first-day-model.ts";
import type { FirstDayFacts } from "../src/first-day-model.ts";

const ABLE = { canAsk: true, canUsePasskey: true };
const FACTS = ["hasBroughtNotes", "hasAddedNotes", "hasSample", "hasAsked", "hasPasskey"] as const;
const OPEN = firstDayRows({}, ABLE);
const every = (value: unknown) => Object.fromEntries(FACTS.map((fact) => [fact, value])) as unknown as FirstDayFacts;

test("empty facts and facts it does not know leave every step open", () => {
  assert.equal(OPEN.every((row) => !row.done), true);
  assert.deepEqual(firstDayRows(Object.create(null) as FirstDayFacts, ABLE), OPEN);
  assert.deepEqual(firstDayRows({ hasProfiles: true, label: "«да» 🚀" } as unknown as FirstDayFacts, ABLE), OPEN);
});

test("wrong top-level shapes show no rows", () => {
  for (const shape of [[], [false], "facts", "", 0, Number.NaN, true, false, () => false, Symbol("facts"), 0n]) {
    assert.deepEqual(firstDayRows(shape as unknown as FirstDayFacts), [], String(shape));
    assert.equal(firstDayFinished(shape as unknown as FirstDayFacts), false, String(shape));
  }
});

test("only a plain yes ticks a step", () => {
  const values: unknown[] = [
    "true", "  true  ", "«vrai» — はい", "🙆 ✅", "", 1, 0, Number.NaN, [], {}, new Boolean(true), Symbol("true"), 0n, () => true, null,
  ];
  for (const value of values) {
    assert.deepEqual(firstDayRows(every(value), { ...ABLE }), OPEN, String(value));
    assert.equal(firstDayFinished(every(value)), false, String(value));
  }
});

test("every combination of facts ticks exactly its own steps", () => {
  for (let bits = 0; bits < 2 ** FACTS.length; bits++) {
    const yes = FACTS.map((_, index) => (bits & (1 << index)) !== 0);
    const facts = Object.fromEntries(FACTS.map((fact, index) => [fact, yes[index]])) as FirstDayFacts;
    assert.deepEqual(firstDayRows(facts, ABLE).map((row) => row.done), yes);
    assert.equal(firstDayFinished(facts), (yes[0]! || yes[1]!) && yes[3]!);
  }
});

test("repeated calls give the same rows, and changing a returned row changes nothing later", () => {
  const facts: FirstDayFacts = { hasSample: true };
  const first = firstDayRows(facts, ABLE);
  assert.deepEqual(first, firstDayRows(facts, ABLE));
  assert.deepEqual(facts, { hasSample: true });
  first[0]!.title = "Changed";
  first.length = 0;
  putInRows()[0]!.title = "Changed";
  assert.deepEqual(firstDayRows({}, ABLE), OPEN);
});

// Fault: facts were read through the prototype chain, so an inherited true marked a step done.
test("facts inherited from the prototype are not done", () => {
  const inherited = Object.create(every(true)) as FirstDayFacts;
  assert.deepEqual(firstDayRows(inherited, ABLE), OPEN);
  assert.equal(firstDayFinished(inherited), false);
});

test("null or undefined facts throw a TypeError", () => {
  for (const nothing of [null, undefined]) {
    assert.throws(() => firstDayRows(nothing as unknown as FirstDayFacts), TypeError);
    assert.throws(() => firstDayFinished(nothing as unknown as FirstDayFacts), TypeError);
  }
});

test("an error thrown while reading a fact is passed on unchanged", () => {
  const boom = new Error("unreadable facts");
  const facts = { get hasAddedNotes(): boolean { throw boom; } } as FirstDayFacts;
  assert.throws(() => firstDayRows(facts), (error) => error === boom);
  assert.throws(() => firstDayFinished(facts), (error) => error === boom);
});
