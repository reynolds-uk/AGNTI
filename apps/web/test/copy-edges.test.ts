import { test } from "node:test";
import assert from "node:assert/strict";
import {
  COPY_WORDS_MS,
  answerPlainText,
  copyLabel,
  copyStateAfter,
} from "../src/copy-model.ts";
import type { CopyAnswer, CopyState } from "../src/copy-model.ts";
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

test("an empty or whitespace-only answer copies as empty text", () => {
  assert.equal(answerPlainText({ text: "", sources: [], used: [] }), "");
  assert.equal(
    answerPlainText({ text: "\t\n  \r\n", sources: [source(1, "Roof decision")], used: [1] }),
    "",
  );
});

test("a citation at the largest safe source number is kept and one past it is dropped", () => {
  const largest = Number.MAX_SAFE_INTEGER;
  const s = source(largest, "Top source");
  assert.equal(
    answerPlainText({ text: `Yes [${largest}].`, sources: [s], used: [largest] }),
    `Yes [${largest}].\n\nSources:\n[${largest}] Top source`,
  );
  const past = largest + 1;
  assert.equal(
    answerPlainText({ text: `Yes [${past}].`, sources: [s], used: [] }),
    "Yes.",
  );
});

test("the two hundredth source is cited and a citation one past it is dropped", () => {
  const sources = Array.from({ length: 200 }, (_, i) => source(i + 1, `Source ${i + 1}`));
  assert.equal(
    answerPlainText({ text: "Last [200] and made up [201].", sources, used: [200] }),
    "Last [200] and made up.\n\nSources:\n[200] Source 200",
  );
});

test("wrong top-level types throw a type error", () => {
  for (const bad of [null, undefined, 42, "text", true, []]) {
    assert.throws(
      () => answerPlainText(bad as unknown as CopyAnswer),
      TypeError,
      String(bad),
    );
  }
});

test("wrong types in text, sources or used throw a type error", () => {
  const badInputs: unknown[] = [
    { text: 7, sources: [], used: [] },
    { text: null, sources: [], used: [] },
    { text: "Yes", sources: null, used: [] },
    { text: "Yes", sources: {}, used: [] },
    { text: "Yes", sources: [null], used: [] },
    { text: "Yes", sources: [source(1, "A")], used: "1" },
    { text: "Yes", sources: [source(1, "A")], used: null },
  ];
  for (const bad of badInputs) {
    assert.throws(() => answerPlainText(bad as CopyAnswer), TypeError, JSON.stringify(bad));
  }
});

test("wrong source shapes throw a type error when their title is read", () => {
  const withoutSource = { ...source(1, "A"), source: undefined };
  assert.throws(
    () => answerPlainText({ text: "Yes [1].", sources: [withoutSource as unknown as AnswerSource], used: [1] }),
    TypeError,
  );
  const numberTitle = { ...source(1, "A"), source: { title: 7, locator: null, kind: "conversation" } };
  assert.throws(
    () => answerPlainText({ text: "Yes [1].", sources: [numberTitle as unknown as AnswerSource], used: [1] }),
    TypeError,
  );
});

test("missing top-level fields throw a type error", () => {
  assert.throws(() => answerPlainText({} as CopyAnswer), TypeError);
  assert.throws(() => answerPlainText({ text: "Yes" } as CopyAnswer), TypeError);
  assert.throws(
    () => answerPlainText({ text: "Yes [1].", sources: [source(1, "A")] } as CopyAnswer),
    TypeError,
  );
});

test("an empty answer with wrong fields still throws before copying", () => {
  assert.throws(
    () => answerPlainText({ text: "", sources: null, used: [] } as unknown as CopyAnswer),
    TypeError,
  );
  assert.throws(
    () => answerPlainText({ text: "", sources: [], used: null } as unknown as CopyAnswer),
    TypeError,
  );
});

test("quotes, emoji and non-English letters are kept exactly", () => {
  const text = 'He said "hi" \u{1F600} caf\u00e9 \u2014 \u65e5\u672c\u8a9e \u041f\u0440\u0438\u0432\u0435\u0442 [1].';
  assert.equal(
    answerPlainText({ text, sources: [source(1, "Caf\u00e9 note")], used: [1] }),
    `${text}\n\nSources:\n[1] Caf\u00e9 note`,
  );
});

test("repeated calls give the same text and leave the input unchanged", () => {
  const input: CopyAnswer = {
    text: "Yes [2]. Again [1, 1].",
    sources: [source(3, "Third"), source(1, "First"), source(2, "Second")],
    used: [2, 1],
  };
  const snapshot = structuredClone(input);
  const first = answerPlainText(input);
  const second = answerPlainText(input);
  assert.equal(first, second);
  assert.equal(first, "Yes [2]. Again [1][1].\n\nSources:\n[1] First\n[2] Second");
  assert.deepEqual(input, snapshot);
});

// Fault: a citation inside the source count but with no matching source kept the space before it; the space before an unmatched citation now goes too.
test("a citation inside the source count with no matching source drops its preceding space", () => {
  assert.equal(
    answerPlainText({ text: "Yes [1].", sources: [source(2, "Second")], used: [] }),
    "Yes.",
  );
  assert.equal(
    answerPlainText({
      text: "See [2] now.",
      sources: [source(1, "First"), source(3, "Third")],
      used: [],
    }),
    "See now.",
  );
});

test("a citation past the last source is dropped with the space before it", () => {
  assert.equal(
    answerPlainText({ text: "Yes [9].", sources: [source(1, "A")], used: [] }),
    "Yes.",
  );
});

// Fault: a source whose number was higher than the number of sources lost its marker from the copied words; the citation range now reaches the highest source number.
test("a source numbered higher than the source count keeps its citation", () => {
  assert.equal(
    answerPlainText({ text: "See [2].", sources: [source(2, "Second")], used: [2] }),
    "See [2].\n\nSources:\n[2] Second",
  );
});

test("the same source cited ten times keeps ten markers and lists its title once", () => {
  const text = Array.from({ length: 10 }, (_, i) => `Point ${i + 1} [1].`).join("\n");
  const out = answerPlainText({ text, sources: [source(1, "Roof decision")], used: [1] });
  assert.equal(out, `${text}\n\nSources:\n[1] Roof decision`);
  assert.equal(out.split("[1] Roof decision").length, 2);
});

test("a source title with line breaks and brackets stays one line with its brackets", () => {
  assert.equal(
    answerPlainText({
      text: "Yes [1].",
      sources: [source(1, "  Roof\n\tdecision\n[draft]  ")],
      used: [1],
    }),
    "Yes [1].\n\nSources:\n[1] Roof decision [draft]",
  );
  assert.equal(
    answerPlainText({
      text: "Yes [1].",
      sources: [source(1, "\n \t\n")],
      used: [1],
    }),
    "Yes [1].\n\nSources:\n[1]",
  );
});

test("an answer that is only a citation copies the marker and its source", () => {
  assert.equal(
    answerPlainText({ text: "[1]", sources: [source(1, "Roof decision")], used: [1] }),
    "[1]\n\nSources:\n[1] Roof decision",
  );
  assert.equal(
    answerPlainText({ text: "[1][2]", sources: [source(1, "First"), source(2, "Second")], used: [1, 2] }),
    "[1][2]\n\nSources:\n[1] First\n[2] Second",
  );
});

// Fault: an answer made only of an unmatched citation still appended Sources with two leading blank lines; it now copies as empty text.
test("an answer that is only an unmatched citation copies as empty even when a source is marked used", () => {
  assert.equal(
    answerPlainText({ text: "[9]", sources: [source(1, "First")], used: [1] }),
    "",
  );
  assert.equal(
    answerPlainText({ text: "[9]", sources: [source(1, "First")], used: [] }),
    "",
  );
});

test("text that already contains [1] keeps the marker once and adds the source list once", () => {
  const text = "The note already says [1] in its heading.";
  assert.equal(
    answerPlainText({ text, sources: [source(1, "Roof decision")], used: [1] }),
    `${text}\n\nSources:\n[1] Roof decision`,
  );
});

test("a very long answer is copied whole", () => {
  const body = "a".repeat(100_000);
  assert.equal(
    answerPlainText({ text: `${body} [1]`, sources: [source(1, "Long note")], used: [1] }),
    `${body} [1]\n\nSources:\n[1] Long note`,
  );
});

test("unused sources are left out and used sources are sorted by number", () => {
  assert.equal(
    answerPlainText({
      text: "Yes [3].",
      sources: [source(3, "Third"), source(1, "Unused"), source(2, "Also unused")],
      used: [3],
    }),
    "Yes [3].\n\nSources:\n[3] Third",
  );
  assert.equal(
    answerPlainText({
      text: "[2][1]",
      sources: [source(2, "Second"), source(1, "First")],
      used: [2, 1, 2],
    }),
    "[2][1]\n\nSources:\n[1] First\n[2] Second",
  );
});

test("the copy button words follow every state and the duration is two seconds", () => {
  assert.equal(COPY_WORDS_MS, 2000);
  assert.equal(copyLabel("idle"), "Copy answer");
  assert.equal(copyLabel("copied"), "Copied");
  assert.equal(copyLabel("failed"), "Couldn't copy");
  assert.equal(copyStateAfter(true), "copied");
  assert.equal(copyStateAfter(false), "failed");
});

test("an unknown copy state falls back to Copy answer", () => {
  assert.equal(copyLabel("waiting" as CopyState), "Copy answer");
  assert.equal(copyLabel(null as unknown as CopyState), "Copy answer");
});
