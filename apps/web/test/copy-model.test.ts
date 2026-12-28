import { test } from "node:test";
import assert from "node:assert/strict";
import { answerPlainText, copyLabel, copyStateAfter } from "../src/copy-model.ts";
import type { AnswerSource } from "../src/answer.tsx";

function source(n: number, title: string): AnswerSource {
  return {
    n,
    id: n,
    kind: "note",
    text: "a note",
    origin: "said",
    source: { title, locator: null, kind: "conversation" },
    passage: null,
    at: "2026-12-19T10:00:00.000Z",
  };
}

test("plain text with no citations is just the words", () => {
  assert.equal(answerPlainText({ text: "Nothing to cite.", sources: [], used: [] }), "Nothing to cite.");
});

test("two citations to one source turn into [1] and list the title once", () => {
  const s = source(1, "Roof decision");
  assert.equal(
    answerPlainText({ text: "Yes [1]. And again [1].", sources: [s], used: [1] }),
    "Yes [1]. And again [1].\n\nSources:\n[1] Roof decision",
  );
});

test("three sources are listed by number, one per line", () => {
  const sources = [source(3, "Third"), source(1, "First"), source(2, "Second")];
  assert.equal(
    answerPlainText({ text: "One [1], two [2], three [3].", sources, used: [3, 1, 2] }),
    "One [1], two [2], three [3].\n\nSources:\n[1] First\n[2] Second\n[3] Third",
  );
});

test("a source with no title is listed by its number alone", () => {
  const sources = [source(1, "   ")];
  assert.equal(
    answerPlainText({ text: "Yes [1].", sources, used: [1] }),
    "Yes [1].\n\nSources:\n[1]",
  );
});

test("code and line breaks are kept as shown", () => {
  const s = source(1, "A note");
  assert.equal(
    answerPlainText({
      text: "First line\nUse `[1]` in code.\n\nThen [1]\ninside [1, 1].",
      sources: [s],
      used: [1],
    }),
    "First line\nUse `[1]` in code.\n\nThen [1]\ninside [1][1].\n\nSources:\n[1] A note",
  );
});

test("an empty answer gives empty plain text", () => {
  assert.equal(answerPlainText({ text: "", sources: [], used: [] }), "");
  assert.equal(answerPlainText({ text: "  \n ", sources: [source(1, "A note")], used: [1] }), "");
});

test("the button words follow the copy state", () => {
  assert.equal(copyLabel("idle"), "Copy answer");
  assert.equal(copyLabel("copied"), "Copied");
  assert.equal(copyLabel("failed"), "Couldn't copy");
  assert.equal(copyStateAfter(true), "copied");
  assert.equal(copyStateAfter(false), "failed");
});
