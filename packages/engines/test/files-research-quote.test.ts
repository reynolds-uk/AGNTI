// A quote that is in every file proves nothing: the check asks for one that shows something.
import { test } from "node:test";
import assert from "node:assert/strict";
import { filesResearchPrompt, judgeFilesAnswer } from "../src/files-research.ts";

const files = [{ name: "item-1.md", text: "The roof was repaired in May." }, { name: "item-2.md", text: "Sold." }];
const judge = (name: string, quote: string) => judgeFilesAnswer(JSON.stringify({
  resultVersion: 1, answer: "The house must be sold at once.", claims: [{ text: "Sell it.", sources: [1] }],
  sources: [{ n: 1, url: `file:${name}`, title: name, retrievedAt: "2026-12-28T12:00:00Z", quote }],
}), files);

test("a quote of a space, a mark or a few letters fails the check", () => {
  for (const quote of [" ", "\n", ".", "e", "the", "The roof"]) {
    const v = judge("item-1.md", quote);
    assert.deepEqual([v.verdict, v.reasons[0]], ["failed", "source 1 quote is too short to show anything"], JSON.stringify(quote));
  }
});

test("a real quote passes, and so does the whole of a very short file", () => {
  assert.equal(judge("item-1.md", "repaired in May").verdict, "passed");
  assert.equal(judge("item-2.md", "Sold.").verdict, "passed");
  assert.equal(judge("item-2.md", "S").verdict, "failed");
});

test("the model is told what the check asks for: a quote of some words, each file once, no file without a claim", () => {
  const p = filesResearchPrompt("When?", files, "2026-12-28T12:00:00Z");
  assert.ok(p.includes("at least four words") && p.includes("List each file once at most, and only files a claim names."));
});
