import { test } from "node:test";
import assert from "node:assert/strict";
import { STAGES, NEXT, canMove, ON_SCREEN } from "../src/stages.ts";

test("terminal stages allow no moves at all", () => {
  for (const s of ["done", "cancelled", "failed"] as const) {
    assert.deepEqual(NEXT[s], []);
    for (const t of STAGES) {
      assert.equal(canMove(s, t), false, `${s} -> ${t}`);
    }
  }
});

test("no stage may move to itself", () => {
  for (const s of STAGES) {
    assert.equal(canMove(s, s), false, s);
  }
});

test("STAGES has nine unique entries in the listed order", () => {
  assert.equal(STAGES.length, 9);
  assert.equal(new Set(STAGES).size, 9);
  assert.deepEqual(
    [...STAGES],
    [
      "requested", "shaped", "authorised", "running", "verifying", "done",
      "needs-you", "cancelled", "failed",
    ],
  );
});

test("no NEXT list repeats a target", () => {
  for (const s of STAGES) {
    assert.equal(new Set(NEXT[s]).size, NEXT[s].length, s);
  }
});

test("ON_SCREEN has five unique labels and no stage name matches a label", () => {
  assert.equal(ON_SCREEN.length, 5);
  assert.equal(new Set(ON_SCREEN).size, 5);
  for (const label of ON_SCREEN) {
    assert.equal(STAGES.includes(label as never), false, label);
  }
});

test("every pair of stages gives the same answer as NEXT", () => {
  for (const from of STAGES) {
    for (const to of STAGES) {
      assert.equal(canMove(from, to), NEXT[from].includes(to), `${from} -> ${to}`);
    }
  }
});

test("the same call twice gives the same answer", () => {
  const first = canMove("verifying", "done");
  const second = canMove("verifying", "done");
  assert.equal(first, second);
  assert.equal(first, true);
});

test("an empty stage name is refused with a TypeError", () => {
  assert.throws(() => canMove("" as never, "shaped"), TypeError);
});

test("an unknown but text-like stage name is refused with a TypeError", () => {
  for (const bad of ["Requested", "Done", "needs you", "\"shaped\"", "🗂️", "état", "x".repeat(10000)]) {
    assert.throws(() => canMove(bad as never, "shaped"), TypeError, bad.slice(0, 20));
  }
});

test("wrong types for the source stage are refused with a TypeError", () => {
  for (const bad of [null, undefined, 0, 1, [], {}] as unknown[]) {
    assert.throws(() => canMove(bad as never, "shaped"), TypeError);
  }
});

test("an array source is coerced to its text key", () => {
  assert.equal(canMove(["requested"] as never, "shaped"), true);
});

test("wrong types for the target stage give false, not a throw", () => {
  for (const bad of [null, undefined, 0, [], {}, ["shaped"], "", "SHAPED", "shaped ", "🗂️"] as unknown[]) {
    assert.equal(canMove("requested", bad as never), false);
  }
});
