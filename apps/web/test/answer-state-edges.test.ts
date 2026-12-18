import { test } from "node:test";
import assert from "node:assert/strict";
import { answerView } from "../src/answer-state.ts";

type AnswerInput = Parameters<typeof answerView>[0];

test("empty error string is ignored when finished with text", () => {
  assert.deepEqual(answerView({ text: "Yes", writing: false, error: "" }), { kind: "done", words: null });
});

test("empty error string is ignored when writing with no text", () => {
  assert.deepEqual(answerView({ text: "", writing: true, error: "" }), { kind: "thinking", words: "Thinking…" });
});

test("whitespace-only error string is truthy and becomes the error words", () => {
  assert.deepEqual(answerView({ text: "Yes", writing: false, error: "   " }), { kind: "error", words: "   " });
});

test("missing error field behaves like no error", () => {
  assert.deepEqual(answerView({ text: "Yes", writing: false }), { kind: "done", words: null });
  assert.deepEqual(answerView({ text: "", writing: false }), {
    kind: "empty",
    words: "The model sent back an empty answer. Try again.",
  });
});

test("tabs and newlines count as empty text", () => {
  assert.deepEqual(answerView({ text: "\t\n\r ", writing: true }), { kind: "thinking", words: "Thinking…" });
  assert.deepEqual(answerView({ text: "\t\n\r ", writing: false }), {
    kind: "empty",
    words: "The model sent back an empty answer. Try again.",
  });
});

test("text with surrounding spaces is non-empty once trimmed", () => {
  assert.deepEqual(answerView({ text: "  Yes  ", writing: true }), { kind: "writing", words: null });
  assert.deepEqual(answerView({ text: "  Yes  ", writing: false }), { kind: "done", words: null });
});

test("error words keep quotes, emoji and non-English letters", () => {
  const message = '«No» "answer" 🙏 — 回答なし';
  assert.deepEqual(answerView({ text: "Yes", writing: false, error: message }), { kind: "error", words: message });
});

test("emoji and non-English text count as writing and done", () => {
  const text = "🙂 Привет こんにちは";
  assert.deepEqual(answerView({ text, writing: true }), { kind: "writing", words: null });
  assert.deepEqual(answerView({ text, writing: false }), { kind: "done", words: null });
});

test("very long text and very long error are handled whole", () => {
  const longText = "a".repeat(100000);
  assert.deepEqual(answerView({ text: longText, writing: false }), { kind: "done", words: null });
  const longError = "e".repeat(100000);
  assert.deepEqual(answerView({ text: longText, writing: false, error: longError }), {
    kind: "error",
    words: longError,
  });
});

test("very long whitespace-only text is empty", () => {
  const spaces = " \t\n".repeat(20000);
  assert.deepEqual(answerView({ text: spaces, writing: false }), {
    kind: "empty",
    words: "The model sent back an empty answer. Try again.",
  });
});

test("same input twice gives the same answer and leaves the input unchanged", () => {
  const input: AnswerInput = { text: "Yes", writing: true, error: null };
  const copy = { ...input };
  const first = answerView(input);
  const second = answerView(input);
  assert.deepEqual(second, first);
  assert.deepEqual(input, copy);
});

test("wrong type for the argument throws when set is missing", () => {
  assert.throws(() => answerView(null as unknown as AnswerInput), TypeError);
  assert.throws(() => answerView([] as unknown as AnswerInput), TypeError);
});

test("wrong type for text throws", () => {
  assert.throws(() => answerView({ text: 0, writing: false } as unknown as AnswerInput), TypeError);
  assert.throws(() => answerView({ text: null, writing: true } as unknown as AnswerInput), TypeError);
});
