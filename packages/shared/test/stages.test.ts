import { test } from "node:test";
import assert from "node:assert/strict";
import { STAGES, NEXT, canMove, ON_SCREEN } from "../src/stages.ts";

test("every stage has an entry in NEXT", () => {
  for (const s of STAGES) {
    assert.ok(Object.hasOwn(NEXT, s), s);
    assert.ok(Array.isArray(NEXT[s]), s);
  }
});

test("every stage named in NEXT is a stage", () => {
  for (const s of STAGES) {
    for (const t of NEXT[s]) {
      assert.ok(STAGES.includes(t), `${s} -> ${t}`);
    }
  }
});

test("every allowed move is allowed", () => {
  for (const s of STAGES) {
    for (const t of NEXT[s]) {
      assert.equal(canMove(s, t), true, `${s} -> ${t}`);
    }
  }
});

test("moves backwards are refused", () => {
  assert.equal(canMove("shaped", "requested"), false);
  assert.equal(canMove("authorised", "shaped"), false);
  assert.equal(canMove("running", "authorised"), false);
  assert.equal(canMove("verifying", "running"), false);
  assert.equal(canMove("done", "verifying"), false);
});

test("a finished stage cannot move to anything", () => {
  for (const s of ["done", "cancelled", "failed"] as const) {
    for (const t of STAGES) {
      assert.equal(canMove(s, t), false, `${s} -> ${t}`);
    }
  }
});

test("moves not listed are refused", () => {
  assert.equal(canMove("requested", "running"), false);
  assert.equal(canMove("running", "done"), false);
  assert.equal(canMove("verifying", "authorised"), false);
});

test("ON_SCREEN has five words in order", () => {
  assert.deepEqual([...ON_SCREEN], ["Capture", "Shape", "Do", "Ship", "Learn"]);
});
