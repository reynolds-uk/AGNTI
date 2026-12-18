import test from "node:test";
import assert from "node:assert/strict";
import { checkFeedback } from "../src/feedback-model.ts";

test("accepts an about of exactly 120 characters", () => {
  const about = "a".repeat(120);
  const result = checkFeedback({ kind: "screen", about, note: "" });
  assert.deepEqual(result, { ok: true, body: { kind: "screen", about } });
});

test("refuses an about of 121 characters", () => {
  const result = checkFeedback({ kind: "screen", about: "a".repeat(121), note: "" });
  assert.deepEqual(result, { ok: false, error: "Keep the about under 120 characters." });
});

test("accepts a note of exactly 500 characters", () => {
  const note = "n".repeat(500);
  const result = checkFeedback({ kind: "job", about: "", note });
  assert.deepEqual(result, { ok: true, body: { kind: "job", note } });
});

test("refuses a note of 501 characters", () => {
  const result = checkFeedback({ kind: "job", about: "", note: "n".repeat(501) });
  assert.deepEqual(result, { ok: false, error: "Keep the note under 500 characters." });
});

test("measures the length after trimming", () => {
  const about = `  ${"a".repeat(120)}  `;
  const result = checkFeedback({ kind: "answer", about, note: "" });
  assert.deepEqual(result, {
    ok: true,
    body: { kind: "answer", about: "a".repeat(120) },
  });
});

test("refuses an unknown kind even with a long letter case", () => {
  const result = checkFeedback({ kind: "Answer", about: "", note: "" });
  assert.deepEqual(result, { ok: false, error: "Pick answer, job or screen." });
});

test("refuses an empty kind", () => {
  const result = checkFeedback({ kind: "", about: "x", note: "y" });
  assert.deepEqual(result, { ok: false, error: "Pick answer, job or screen." });
});

test("keeps quotes, emoji and non-English letters", () => {
  const about = '  "Résumé" — 日本語  ';
  const note = "  it's wrong 🙂  ";
  const result = checkFeedback({ kind: "answer", about, note });
  assert.deepEqual(result, {
    ok: true,
    body: { kind: "answer", about: '"Résumé" — 日本語', note: "it's wrong 🙂" },
  });
});

test("trims tabs and newlines around both fields", () => {
  const result = checkFeedback({ kind: "job", about: "\n\tabout\t\n", note: "\n  note  \r\n" });
  assert.deepEqual(result, {
    ok: true,
    body: { kind: "job", about: "about", note: "note" },
  });
});

test("returns the same answer when called twice", () => {
  const input = { kind: "screen", about: "  elsewhere  ", note: "  again  " };
  const first = checkFeedback(input);
  const second = checkFeedback(input);
  assert.deepEqual(first, second);
  assert.deepEqual(input, { kind: "screen", about: "  elsewhere  ", note: "  again  " });
});

test("refuses when about is too long even if note is empty and valid", () => {
  const result = checkFeedback({ kind: "answer", about: "a".repeat(121), note: "" });
  assert.equal(result.ok, false);
  if (!result.ok) assert.match(result.error, /120/);
});

test("refuses when note is too long even if about is valid", () => {
  const result = checkFeedback({ kind: "answer", about: "fine", note: "n".repeat(501) });
  assert.equal(result.ok, false);
  if (!result.ok) assert.match(result.error, /500/);
});

test("throws when a required text field is missing", () => {
  assert.throws(() =>
    checkFeedback({ kind: "answer" } as unknown as { kind: string; about: string; note: string }),
  );
});
