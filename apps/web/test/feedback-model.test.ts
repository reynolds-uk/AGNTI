import test from "node:test";
import assert from "node:assert/strict";
import { checkFeedback } from "../src/feedback-model.ts";

test("accepts each kind", () => {
  for (const kind of ["answer", "job", "screen"]) {
    const result = checkFeedback({ kind, about: "", note: "" });
    assert.deepEqual(result, { ok: true, body: { kind } });
  }
});

test("refuses a kind that is not one of the three", () => {
  const result = checkFeedback({ kind: "other", about: "", note: "" });
  assert.equal(result.ok, false);
  if (!result.ok) assert.match(result.error, /answer, job or screen/);
});

test("trims about and note and keeps the non-empty ones", () => {
  const result = checkFeedback({ kind: "answer", about: "  the total  ", note: "  it was wrong  " });
  assert.deepEqual(result, {
    ok: true,
    body: { kind: "answer", about: "the total", note: "it was wrong" },
  });
});

test("leaves out empty or whitespace-only about and note", () => {
  assert.deepEqual(checkFeedback({ kind: "job", about: "   ", note: "" }), {
    ok: true,
    body: { kind: "job" },
  });
  assert.deepEqual(checkFeedback({ kind: "screen", about: "", note: "  \n " }), {
    ok: true,
    body: { kind: "screen" },
  });
});

test("refuses an about over 120 characters and names the limit", () => {
  const result = checkFeedback({ kind: "answer", about: "x".repeat(121), note: "" });
  assert.equal(result.ok, false);
  if (!result.ok) assert.match(result.error, /120/);
});

test("accepts an about of exactly 120 characters", () => {
  const about = "x".repeat(120);
  const result = checkFeedback({ kind: "answer", about, note: "" });
  assert.deepEqual(result, { ok: true, body: { kind: "answer", about } });
});

test("refuses a note over 500 characters and names the limit", () => {
  const result = checkFeedback({ kind: "answer", about: "", note: "x".repeat(501) });
  assert.equal(result.ok, false);
  if (!result.ok) assert.match(result.error, /500/);
});

test("accepts a note of exactly 500 characters", () => {
  const note = "x".repeat(500);
  const result = checkFeedback({ kind: "answer", about: "", note });
  assert.deepEqual(result, { ok: true, body: { kind: "answer", note } });
});
