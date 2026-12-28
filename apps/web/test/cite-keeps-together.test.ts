// T66-18: a source mark and the punctuation after it stay on the same line as the word before it,
// even when several marks sit in a row, and a long word still wraps within the phone's width.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { splitCitations } from "../src/cite-split.ts";
import type { Part } from "../src/cite-split.ts";
import { answerPlainText } from "../src/copy-model.ts";
import type { AnswerSource } from "../src/answer.tsx";

const WJ = "\u2060";

function source(name: string): string {
  return readFileSync(fileURLToPath(new URL(`../src/${name}`, import.meta.url)), "utf8");
}

function shown(parts: Part[]): string {
  return parts.map((part) => ("text" in part ? part.text : `[${part.cite}]`)).join("");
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
  assert.match(answer, /splitCitations\(text, highest\)\.map/);

  const chat = source("screens/Chat.tsx");
  assert.match(chat, /<div className="mt-2 w-full min-w-0">/);
  assert.match(chat, /className="mx-auto flex min-h-0 w-full min-w-0 max-w-reading flex-1 flex-col"/);

  const css = source("styles.css");
  assert.match(css, /\.chat-answer p,\s*\.chat-answer li \{ overflow-wrap: anywhere; \}/);
  assert.doesNotMatch(css, /\.chat-answer[^{]*\{[^}]*white-space:\s*nowrap/);
});
