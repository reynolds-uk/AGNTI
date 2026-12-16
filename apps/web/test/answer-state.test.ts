import { test } from "node:test";
import assert from "node:assert/strict";
import { answerView } from "../src/answer-state.ts";

test("thinking while writing with no text yet", () => {
  assert.deepEqual(answerView({ text: "", writing: true }), { kind: "thinking", words: "Thinking…" });
  assert.deepEqual(answerView({ text: "   ", writing: true }), { kind: "thinking", words: "Thinking…" });
});

test("writing when text is arriving", () => {
  assert.deepEqual(answerView({ text: "Yes", writing: true }), { kind: "writing", words: null });
});

test("error when error is set", () => {
  assert.deepEqual(answerView({ text: "", writing: false, error: "Something went wrong." }), {
    kind: "error",
    words: "Something went wrong.",
  });
});

test("error wins over writing", () => {
  assert.deepEqual(answerView({ text: "Yes", writing: true, error: "Something went wrong." }), {
    kind: "error",
    words: "Something went wrong.",
  });
  assert.deepEqual(answerView({ text: "", writing: true, error: "Something went wrong." }), {
    kind: "error",
    words: "Something went wrong.",
  });
});

test("empty when finished with no error and no text", () => {
  assert.deepEqual(answerView({ text: "", writing: false }), {
    kind: "empty",
    words: "The model sent back an empty answer. Try again.",
  });
  assert.deepEqual(answerView({ text: "   ", writing: false, error: null }), {
    kind: "empty",
    words: "The model sent back an empty answer. Try again.",
  });
});

test("done when finished with text", () => {
  assert.deepEqual(answerView({ text: "Yes", writing: false }), { kind: "done", words: null });
});
