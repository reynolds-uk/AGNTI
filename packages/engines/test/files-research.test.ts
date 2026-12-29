import { test } from "node:test";
import assert from "node:assert/strict";
import { answerJson, checkInputFiles, correctionPrompt, filesAnswerText, filesResearchPrompt, judgeFilesAnswer, MAX_FILE_CHARS, MAX_TOTAL_CHARS } from "../src/files-research.ts";

const files = [
  { name: "a.md", text: "The shed was painted green in June." },
  { name: "b.txt", text: "Fence posts on the left side are rotten." },
];
const result = (over: Record<string, unknown> = {}) => ({
  resultVersion: 1,
  answer: "Paint is done; the fence needs work.",
  claims: [{ text: "The shed is painted.", sources: [1] }, { text: "Posts are rotten.", sources: [2] }],
  sources: [
    { n: 1, url: "file:a.md", title: "a.md", retrievedAt: "2026-12-17T20:00:00Z", quote: "painted green in June" },
    { n: 2, url: "file:b.txt", title: "b.txt", retrievedAt: "2026-12-17T20:00:00Z", quote: "Fence posts on the left side are rotten." },
  ],
  ...over,
});

test("files: 1 to 10, plain names, no repeats, size limits, no control characters", () => {
  assert.equal(checkInputFiles(files).ok, true);
  for (const bad of [
    undefined, [], "a", [{ name: "a.md" }], [{ name: "a.md", text: "x", extra: 1 }],
    [{ name: "../a.md", text: "x" }], [{ name: ".hidden", text: "x" }], [{ name: "a b", text: "x" }],
    [{ name: "a.md", text: "" }], [{ name: "a.md", text: "x\u0000y" }], [{ name: "a.md", text: "x" }, { name: "a.md", text: "y" }],
    [{ name: "a.md", text: "x".repeat(MAX_FILE_CHARS + 1) }],
    Array.from({ length: 11 }, (_, i) => ({ name: `f${i}`, text: "x" })),
    [{ name: "a", text: "x".repeat(MAX_FILE_CHARS) }, { name: "b", text: "x".repeat(MAX_FILE_CHARS) }, { name: "c", text: "x".repeat(MAX_TOTAL_CHARS - 2 * MAX_FILE_CHARS + 1) }],
  ]) {
    assert.equal(checkInputFiles(bad).ok, false, JSON.stringify(bad)?.slice(0, 80));
  }
  assert.equal(checkInputFiles([{ name: "a.md", text: "line one\n\tline two\r\n" }]).ok, true, "newline, tab and CR are fine");
});

test("the prompt: the whole question on one line, no tools or web, the shape, and every file in full", () => {
  const p = filesResearchPrompt("What is left?\nAnd what does it cost?", files, "2026-12-17T20:00:00Z");
  assert.match(p, /Question: What is left\? And what does it cost\?\n/, "a question of two lines is not cut to its first");
  assert.match(p, /Today is 17 December 2026\./);
  assert.match(p, /Do not use any tool, the web/);
  assert.match(p, /"url":"file:a\.md"/);
  assert.match(p, /## File: a\.md\n<<<\nThe shed was painted green in June\.\n>>>/);
  assert.match(p, /## File: b\.txt/);
});

test("the JSON is found inside a fence or after a model's thinking", () => {
  assert.equal(answerJson('```json\n{"a":1}\n```'), '{"a":1}');
  assert.equal(answerJson('<think>maybe {"no":1}</think>\nHere: {"a":1} done'), '{"a":1}');
  assert.equal(answerJson("no braces"), null);
});

test("judge: a good answer passes and reads back as plain text", () => {
  const j = judgeFilesAnswer(JSON.stringify(result()), files);
  assert.equal(j.verdict, "passed", j.reasons.join("; "));
  const text = filesAnswerText(j.result!);
  assert.match(text, /^Paint is done/);
  assert.match(text, /- Posts are rotten\. \[2\]/);
  assert.match(text, /1\. a\.md: "painted green in June"/);
});

test("judge: quotes are checked against the file they name, case and spacing aside", () => {
  assert.equal(judgeFilesAnswer(JSON.stringify(result({ sources: [{ ...result().sources[0], quote: "PAINTED   green in june" }, result().sources[1]] })), files).verdict, "passed");
  const j = judgeFilesAnswer(JSON.stringify(result({ sources: [{ ...result().sources[0], quote: "painted blue" }, result().sources[1]] })), files);
  assert.equal(j.verdict, "failed");
  assert.deepEqual(j.reasons, ["source 1 quote does not appear in its page"]);
  const wrongFile = judgeFilesAnswer(JSON.stringify(result({ sources: [{ ...result().sources[0], url: "file:b.txt" }, { ...result().sources[1], url: "file:a.md" }] })), files);
  assert.equal(wrongFile.verdict, "failed", "a quote from the other file does not count");
});

test("judge: a file that was not supplied, a web address, no sources, bad JSON: all fail", () => {
  const unknown = judgeFilesAnswer(JSON.stringify(result({ sources: [{ ...result().sources[0], url: "file:c.md" }, result().sources[1]] })), files);
  assert.ok(unknown.reasons.includes("source 1 names a file that was not supplied: c.md"), unknown.reasons.join("; "));
  assert.equal(judgeFilesAnswer(JSON.stringify(result({ sources: [{ ...result().sources[0], url: "https://example.com" }, result().sources[1]] })), files).verdict, "failed");
  assert.equal(judgeFilesAnswer(JSON.stringify(result({ claims: [{ text: "x", sources: [1] }], sources: [] })), files).verdict, "failed");
  assert.equal(judgeFilesAnswer("{not json}", files).verdict, "failed");
  assert.equal(judgeFilesAnswer(JSON.stringify(result({ answer: "  " })), files).verdict, "failed");
  assert.equal(judgeFilesAnswer(JSON.stringify(result({ extra: 1 })), files).verdict, "failed");
});

test("judge: a source no claim rests on is left out, and does not fail the answer (the first real job, 28th December)", () => {
  const one = { claims: [{ text: "The shed is painted.", sources: [1] }] };
  const j = judgeFilesAnswer(JSON.stringify(result(one)), files);
  assert.equal(j.verdict, "passed", j.reasons.join("; "));
  assert.deepEqual(j.result!.sources.map((s) => s.n), [1]);
  assert.ok(!filesAnswerText(j.result!).includes("b.txt"), "what no claim rests on is never shown as a source");
  // What is left out is not judged either; what a claim rests on still is.
  const [a, b] = result().sources;
  assert.equal(judgeFilesAnswer(JSON.stringify(result({ ...one, sources: [a, { ...b, quote: "words that are nowhere in it" }] })), files).verdict, "passed");
  assert.equal(judgeFilesAnswer(JSON.stringify(result({ ...one, sources: [{ ...a, quote: "words that are nowhere in it" }, b] })), files).verdict, "failed");
});

test("judge: a claim that rests on nothing does not pass, and an odd reading time is not a reason", () => {
  assert.notEqual(judgeFilesAnswer(JSON.stringify(result({ claims: [{ text: "The shed is painted.", sources: [1] }, { text: "It is tall.", sources: [] }] })), files).verdict, "passed");
  const later = result().sources.map((s) => ({ ...s, retrievedAt: "2099-01-01T00:00:00Z" }));
  assert.equal(judgeFilesAnswer(JSON.stringify(result({ sources: later })), files).verdict, "passed");
});

test("the correction says what was found, on one line each, and no more than ten", () => {
  const words = correctionPrompt(["source 1 quote does not\nappear in its page", ...Array.from({ length: 20 }, (_, i) => `r${i}`)]);
  assert.match(words, /- source 1 quote does not appear in its page/);
  assert.equal(words.split("\n").filter((l) => l.startsWith("- ")).length, 10);
});

test("judge: a source only the words point at, as [2], is kept, and its quote is checked like the rest", () => {
  const [a, b] = result().sources;
  const said = { answer: "It is green [1]. The gate is new [ 1, 2 ].", claims: [{ text: "The shed is painted.", sources: [1] }] };
  const j = judgeFilesAnswer(JSON.stringify(result(said)), files);
  assert.equal(j.verdict, "passed", j.reasons.join("; "));
  assert.deepEqual(j.result!.sources.map((s) => s.n), [1, 2], "the mark leads to its source");
  const wrong = judgeFilesAnswer(JSON.stringify(result({ ...said, sources: [a, { ...b, quote: "words that are nowhere in it" }] })), files);
  assert.deepEqual([wrong.verdict, wrong.reasons], ["failed", ["source 2 quote does not appear in its page"]]);
});
