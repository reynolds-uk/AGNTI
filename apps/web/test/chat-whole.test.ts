// T44-01: Chat reads as one conversation, with small numbered source marks, quiet answer actions,
// a readable long answer, and a gallery that draws the whole screen in every state.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { answerBlocks, splitCitations } from "../src/cite-split.ts";
import { copyAnnouncement, copyLabel, copyStateAfter } from "../src/copy-model.ts";
import { conversations, states } from "../src/gallery/chat-data.ts";

function source(name: string): string {
  return readFileSync(fileURLToPath(new URL(`../src/${name}`, import.meta.url)), "utf8");
}

// Fault: citation marks left a space before the word and before following punctuation; they now attach to the word and punctuation.
test("a citation mark sits against its word and before punctuation with no space around it", () => {
  const wj = "\u2060";
  assert.deepEqual(
    splitCitations("The quote is the one to accept [1]. It includes [2], but [3] .", 3),
    [
      { text: `The quote is the one to accept${wj}` },
      { cite: 1 },
      { text: `${wj}. It includes${wj}` },
      { cite: 2 },
      { text: `${wj}, but${wj}` },
      { cite: 3 },
      { text: `${wj}.` },
    ],
  );
  assert.equal(
    splitCitations("Yes [1].", 1)
      .map((part) => ("text" in part ? part.text : `[${part.cite}]`))
      .join("")
      .replaceAll(wj, ""),
    "Yes[1].",
  );
});

test("a source mark is a small superscript number that opens its kind, name and date on focus or tap", () => {
  const answer = source("answer-text.tsx");
  assert.match(answer, /align-super/);
  assert.match(answer, /aria-label=\{`Source \$\{part\.cite\}: \$\{kind\}, \$\{source\.source\.title\}, \$\{date\}`\}/);
  assert.match(answer, /onFocus=\{\(\) => show\(id\)\}/);
  assert.match(answer, /onClick=\{\(\) => show\(id\)\}/);
  assert.match(answer, /popover="auto" className="source-pop"/);
  assert.match(answer, /<SourceDetail source=\{source\} \/>/);
  assert.match(answer, /\{source\.source\.title\}/);
  assert.match(answer, /\{kind\} · \{date\}/);
  assert.doesNotMatch(answer, /<Tag>/);
});

test("inline source numbers and the Sources row always agree", () => {
  const turns = conversations["A long thread"];
  assert.ok(turns);
  for (const turn of turns) {
    const answer = turn.answer;
    if (!answer) continue;
    const shown = answer.sources
      .filter((entry) => answer.used.includes(entry.n))
      .sort((a, b) => a.n - b.n);
    const highest = shown.reduce((max, entry) => Math.max(max, entry.n), 0);
    const cited = splitCitations(answer.text, highest)
      .filter((part): part is { cite: number } => "cite" in part)
      .map((part) => part.cite);
    for (const n of cited) {
      assert.ok(shown.some((entry) => entry.n === n), `source ${n} is listed under the answer`);
    }
  }
  const answer = source("answer.tsx");
  assert.match(answer, /<SourceChip source=\{item\.info\} number=\{item\.n\} \/>/);
  assert.doesNotMatch(answer, /items\.length > 1/);
});

test("the Chat answer actions are quiet icon buttons with accessible names, and Copied is announced", () => {
  assert.equal(copyLabel("idle"), "Copy");
  assert.equal(copyLabel("copied"), "Copied");
  assert.equal(copyLabel("failed"), "Couldn't copy");
  assert.equal(copyAnnouncement("idle"), "");
  assert.equal(copyAnnouncement("copied"), "Copied.");
  assert.equal(copyAnnouncement("failed"), "Couldn't copy.");
  assert.equal(copyStateAfter(true), "copied");
  assert.equal(copyStateAfter(false), "failed");

  const chat = source("screens/chat-parts.tsx");
  assert.match(chat, /aria-label=\{label\}/);
  assert.match(chat, /title=\{label\}/);
  assert.match(chat, /COPY_ANSWER_LABEL/);
  assert.match(chat, /<Copy aria-hidden className="size-4/);
  assert.match(chat, /<Check aria-hidden className="size-4/);
  assert.match(chat, /copyAnnouncement\(state\)/);
  assert.match(chat, /<WrongButton kind="answer" about=\{about\.slice\(0, 120\)\} onLeave=\{\(\) => setWrong\(false\)\} \/>/);
  assert.doesNotMatch(chat, />This was wrong</);
});

test("a long answer keeps a readable measure and code scrolls inside its block", () => {
  const turn = conversations["Long answer with list and code"]?.[0];
  assert.ok(turn?.answer);
  const blocks = answerBlocks(turn.answer.text);
  const list = blocks.find((block) => block.kind === "list");
  assert.ok(list && list.kind === "list");
  assert.equal(list.items.length, 5);
  assert.match(list.items[0] ?? "", /^Monday:/);
  const code = blocks.find((block) => block.kind === "code");
  assert.ok(code && code.kind === "code");
  assert.match(code.text, /Library books: Friday \[1\]/);
  assert.ok(blocks.some((block) => block.kind === "paragraph"));

  const answer = source("answer-text.tsx");
  assert.match(answer, /max-w-reading/);
  assert.match(answer, /<pre[^>]*overflow-x-auto/);
  assert.match(answer, /<code[^>]*whitespace-pre/);
  assert.match(answer, /"list-disc"/);
});

test("a conversation shows the question right, the answer full width and Stop in the composer", () => {
  const chat = source("screens/Chat.tsx");
  assert.match(chat, /s\.text\.length <= SHORT_QUESTION \? "asked text-balance"/);
  assert.match(chat, /<div className="mt-4 w-full min-w-0">/);
  assert.match(chat, /const writingTurn = \[\.\.\.said\]\.reverse\(\)\.find\(\(s\) => s\.answer\?\.writing\);/);
  assert.match(chat, /<Button look="quiet" onClick=\{\(\) => stop\(writingTurn\.key\)\}>Stop<\/Button>/);
  assert.match(chat, /newestAnswer\?\.text\.length/);
  assert.match(chat, /<Page title="Chat" bottom="composer" quiet>/);
  assert.doesNotMatch(chat, /onStop=/);
});

test("the gallery draws the whole Chat screen in every state and adds A long thread", () => {
  assert.equal(states.length, 16);
  const entry = states.find((item) => item.state === "A long thread");
  assert.ok(entry);
  assert.match(entry.note ?? "", /six exchanges/i);
  assert.ok(states.some((item) => item.state === "Composer at rest"));
  assert.ok(states.some((item) => item.state === "Composer in use"));
  const turns = conversations["A long thread"];
  assert.ok(turns);
  assert.equal(turns.length, 6);
  for (const turn of turns) {
    assert.equal(turn.asked, true);
    assert.ok(turn.answer);
    assert.equal(turn.answer?.writing, false);
  }

  const entries = source("gallery/chat-entries.tsx");
  assert.match(entries, /render: \(\): ReactNode => <PreparedChat state=\{state\} \/>/);
  assert.doesNotMatch(entries, /ANSWER_ONLY|PreparedAnswer|<Answer\b/);
  assert.match(entries, /<Chat \/>/);
});
