import { test } from "node:test";
import assert from "node:assert/strict";
import { RESULT_INSTRUCTION } from "../src/result.ts";
import { researchPrompt } from "../src/research-prompt.ts";

const base = { question: "What is the recorded answer?", maxSources: 5 };

test("includes the why line when why is given", () => {
  const prompt = researchPrompt({ ...base, why: "It decides the next step." });
  assert.match(prompt, /^# Research\n\nQuestion: What is the recorded answer\?$/m);
  assert.ok(prompt.includes("\n\nWhy it matters: It decides the next step.\n\n"));
});

test("omits the why line when why is not given", () => {
  const prompt = researchPrompt(base);
  assert.ok(!prompt.includes("Why it matters:"));
  assert.ok(prompt.startsWith("# Research\n\nQuestion: What is the recorded answer?\n\nUse public web pages only."));
});

test("a two-line question keeps only its first line", () => {
  const prompt = researchPrompt({ ...base, question: "First line?\nSecond line that should go." });
  assert.ok(prompt.includes("Question: First line?"));
  assert.ok(!prompt.includes("Second line"));
});

test("a two-line why keeps only its first line", () => {
  const prompt = researchPrompt({ ...base, why: "First why.\nSecond why." });
  assert.ok(prompt.includes("Why it matters: First why."));
  assert.ok(!prompt.includes("Second why"));
});

test("the source limit appears", () => {
  const prompt = researchPrompt({ ...base, maxSources: 3 });
  assert.ok(prompt.includes("Use public web pages only. Use at most 3 sources."));
});

test("the result instruction is last", () => {
  const prompt = researchPrompt(base);
  const parts = prompt.split("\n\n");
  assert.equal(parts[parts.length - 1], RESULT_INSTRUCTION);
});
