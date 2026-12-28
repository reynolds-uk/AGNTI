// T66-18: a source mark and the punctuation after it stay on the same line as the word before it,
// even when several marks sit in a row, and a long word still wraps within the phone's width.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { groupParts, splitCitations } from "../src/cite-split.ts";
import type { Part, PartRun } from "../src/cite-split.ts";
import { answerPlainText } from "../src/copy-model.ts";
import type { AnswerSource } from "../src/answer.tsx";

const WJ = "\u2060";

function source(name: string): string {
  return readFileSync(fileURLToPath(new URL(`../src/${name}`, import.meta.url)), "utf8");
}

function shown(parts: Part[]): string {
  return parts.map((part) => ("text" in part ? part.text : `[${part.cite}]`)).join("");
}

function flat(runs: PartRun[]): Part[] {
  return runs.flatMap((run) => (Array.isArray(run) ? run : [run]));
}

function seams(parts: Part[]): number {
  let open = 0;
  for (let i = 0; i < parts.length - 1; i++) {
    const left = parts[i]!;
    const right = parts[i + 1]!;
    if ("text" in left && "cite" in right && !left.text.endsWith(WJ)) open++;
    if ("cite" in left && "text" in right && !right.text.startsWith(WJ)) open++;
    if ("cite" in left && "cite" in right) open++;
  }
  return open;
}

test("a mark stays with its last word and with each punctuation mark after it", () => {
  for (const punctuation of [".", ",", ";", ":", "!", "?", ")"]) {
    for (const gap of ["", " "]) {
      const parts = splitCitations(`The one to accept [1]${gap}${punctuation} It includes more.`, 1);
      assert.deepEqual(parts, [
        { text: `The one to accept${WJ}` },
        { cite: 1 },
        { text: `${WJ}${punctuation} It includes more.` },
      ], `punctuation ${punctuation} with gap ${JSON.stringify(gap)}`);
      assert.equal(seams(parts), 0);
    }
  }
});

test("several marks in a row stay with the word and punctuation", () => {
  const parts = splitCitations("The quote is the one to accept [1] [2] [3] . It includes more.", 3);
  assert.deepEqual(parts, [
    { text: `The quote is the one to accept${WJ}` },
    { cite: 1 },
    { text: WJ },
    { cite: 2 },
    { text: WJ },
    { cite: 3 },
    { text: `${WJ}. It includes more.` },
  ]);
  assert.equal(seams(parts), 0);

  const adjacent = splitCitations("accept [1][2].", 2);
  assert.deepEqual(adjacent, [
    { text: `accept${WJ}` },
    { cite: 1 },
    { text: WJ },
    { cite: 2 },
    { text: `${WJ}.` },
  ]);
  assert.equal(seams(adjacent), 0);
});

test("copying the answer gives the same plain text with no word joiners", () => {
  const text = "The quote is the one to accept [1]. It includes [2], but [3] .";
  const kept = splitCitations(text, 3, { keepSpaceBefore: true });
  assert.equal(shown(kept), text);
  assert.equal(shown(kept).includes(WJ), false);

  const sources: AnswerSource[] = [1, 2, 3].map((n) => ({
    n,
    id: n,
    kind: "note",
    text: `Note ${n} text.`,
    origin: "said",
    source: { title: `Note ${n}`, locator: null, kind: "note" },
    passage: null,
    at: "2026-12-20T09:00:00.000Z",
  }));
  const plain = answerPlainText({ text, sources, used: [1, 2, 3] });
  assert.equal(plain, `${text}\n\nSources:\n[1] Note 1\n[2] Note 2\n[3] Note 3`);
  assert.equal(plain.includes(WJ), false);
});

test("a very long last word wraps inside the phone width at 320 px", () => {
  const word = "a".repeat(400);
  const parts = splitCitations(`${word} [1].`, 1);
  assert.deepEqual(parts, [
    { text: `${word}${WJ}` },
    { cite: 1 },
    { text: `${WJ}.` },
  ]);

  const answer = source("answer.tsx");
  assert.match(answer, /<div className="flex min-w-0 max-w-reading flex-col gap-3 text-md">/);
  assert.match(answer, /<p key=\{i\} className="whitespace-pre-wrap break-words">/);
  assert.match(answer, /<li key=\{j\} className="whitespace-pre-wrap break-words">/);
  assert.match(answer, /splitCitations\(text, highest\)/);
  assert.match(answer, /groupParts\(splitCitations\(text, highest\)\)/);
  assert.match(answer, /<span key=\{i\} className="whitespace-nowrap">/);

  const chat = source("screens/Chat.tsx");
  assert.match(chat, /<div className="mt-2 w-full min-w-0">/);
  assert.match(chat, /className="mx-auto flex min-h-0 w-full min-w-0 max-w-reading flex-1 flex-col"/);

  const css = source("styles.css");
  assert.match(css, /\.chat-answer p,\s*\.chat-answer li \{ overflow-wrap: anywhere; \}/);
  assert.doesNotMatch(css, /\.chat-answer[^{]*\{[^}]*white-space:\s*nowrap/);
});

test("grouping draws the last word, its mark and the full stop as one run", () => {
  const parts = splitCitations("The one to accept [1]. It includes more.", 1);
  assert.deepEqual(groupParts(parts), [
    { text: "The one to " },
    [
      { text: `accept${WJ}` },
      { cite: 1 },
      { text: `${WJ}.` },
    ],
    { text: " It includes more." },
  ]);
});

test("grouping keeps two marks in a row and their punctuation in one run", () => {
  const parts = splitCitations("The quote is the one to accept [1] [2]. It includes more.", 2);
  assert.deepEqual(groupParts(parts), [
    { text: "The quote is the one to " },
    [
      { text: `accept${WJ}` },
      { cite: 1 },
      { text: WJ },
      { cite: 2 },
      { text: `${WJ}.` },
    ],
    { text: " It includes more." },
  ]);
});

test("grouping handles a mark at the very start and a mark at the very end", () => {
  assert.deepEqual(groupParts(splitCitations("[1]. Yes.", 1)), [
    [
      { cite: 1 },
      { text: `${WJ}.` },
    ],
    { text: " Yes." },
  ]);
  assert.deepEqual(groupParts(splitCitations("Yes [1]", 1)), [
    [
      { text: `Yes${WJ}` },
      { cite: 1 },
    ],
  ]);
});

test("grouping leaves a space and word after a mark outside the run", () => {
  const parts = splitCitations("See [1] and more.", 1);
  assert.deepEqual(groupParts(parts), [
    [
      { text: `See${WJ}` },
      { cite: 1 },
    ],
    { text: `${WJ} and more.` },
  ]);
});

test("grouping only pulls in a last word of 24 characters or fewer", () => {
  const word24 = "a".repeat(24);
  const word25 = "a".repeat(25);
  assert.deepEqual(groupParts(splitCitations(`See ${word24} [1].`, 1)), [
    { text: "See " },
    [
      { text: `${word24}${WJ}` },
      { cite: 1 },
      { text: `${WJ}.` },
    ],
  ]);
  assert.deepEqual(groupParts(splitCitations(`See ${word25} [1].`, 1)), [
    { text: `See ${word25}${WJ}` },
    [
      { cite: 1 },
      { text: `${WJ}.` },
    ],
  ]);
});

test("joining every group gives back the parts in order with no character lost", () => {
  const parts = splitCitations("The quote is the one to accept [1] [2]. It includes [3], and more.", 3);
  const joined = flat(groupParts(parts));
  assert.equal(shown(joined), shown(parts));
  assert.equal(shown(joined).replaceAll(WJ, ""),
    "The quote is the one to accept[1][2]. It includes[3], and more.");
});
