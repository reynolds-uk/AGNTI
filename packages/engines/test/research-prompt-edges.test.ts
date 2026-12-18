import { test } from "node:test";
import assert from "node:assert/strict";
import { RESULT_INSTRUCTION } from "../src/result.ts";
import { researchPrompt } from "../src/research-prompt.ts";

const base = { question: "What is the recorded answer?", maxSources: 5 };

test("an empty question still produces the full prompt", () => {
  const prompt = researchPrompt({ ...base, question: "" });
  assert.ok(prompt.startsWith("# Research\n\nQuestion: \n\nUse public web pages only."));
});

test("an empty why string omits the why line", () => {
  const prompt = researchPrompt({ ...base, why: "" });
  assert.ok(!prompt.includes("Why it matters:"));
});

test("a whitespace-only why string is kept", () => {
  const prompt = researchPrompt({ ...base, why: "   " });
  assert.ok(prompt.includes("\n\nWhy it matters:    \n\n"));
});

test("a question of exactly 500 characters is kept whole", () => {
  const question = "q".repeat(500);
  const prompt = researchPrompt({ ...base, question });
  assert.ok(prompt.includes(`Question: ${question}`));
});

test("a question of 501 characters is cut to 500", () => {
  const question = "q".repeat(501);
  const prompt = researchPrompt({ ...base, question });
  assert.ok(prompt.includes(`Question: ${"q".repeat(500)}\n\n`));
  assert.ok(!prompt.includes(`Question: ${question}`));
});

test("a why of 501 characters is cut to 500", () => {
  const why = "w".repeat(501);
  const prompt = researchPrompt({ ...base, why });
  assert.ok(prompt.includes(`Why it matters: ${"w".repeat(500)}\n\n`));
  assert.ok(!prompt.includes(why));
});

test("CRLF endings keep only the first line without a carriage return", () => {
  const prompt = researchPrompt({ ...base, question: "First?\r\nSecond line" });
  assert.ok(prompt.includes("Question: First?\n\n"));
  assert.ok(!prompt.includes("\r"));
  assert.ok(!prompt.includes("Second line"));
});

test("quotes, emoji and non-English letters are kept as given", () => {
  const question = 'What does "café" mean — 日本語 🙂?';
  const prompt = researchPrompt({ ...base, question });
  assert.ok(prompt.includes(`Question: ${question}`));
});

test("a very long input is truncated to the field limit", () => {
  const question = "a".repeat(10000);
  const prompt = researchPrompt({ ...base, question });
  assert.ok(prompt.includes(`Question: ${"a".repeat(500)}\n\n`));
  assert.ok(!prompt.includes("a".repeat(501)));
});

test("maxSources is written as the given number", () => {
  const prompt = researchPrompt({ ...base, maxSources: 0 });
  assert.ok(prompt.includes("Use public web pages only. Use at most 0 sources."));
});

test("the same brief called twice gives the same answer", () => {
  const brief = { question: "Same?", why: "Because.", maxSources: 3 };
  assert.equal(researchPrompt(brief), researchPrompt(brief));
});

test("the prompt ends with the result instruction", () => {
  const prompt = researchPrompt(base);
  assert.ok(prompt.endsWith(`\n\n${RESULT_INSTRUCTION}`));
});

test("a null question throws a TypeError", () => {
  assert.throws(
    () => researchPrompt({ question: null as unknown as string, maxSources: 5 }),
    TypeError,
  );
});

test("an array passed as the brief throws a TypeError", () => {
  assert.throws(
    () => researchPrompt([] as unknown as Parameters<typeof researchPrompt>[0]),
    TypeError,
  );
});
