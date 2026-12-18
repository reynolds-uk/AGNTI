import { test } from "node:test";
import assert from "node:assert/strict";
import { parseRules, modelFor } from "../src/model-rules.ts";
import type { Rule } from "../src/model-rules.ts";

function expectRules(text: string): Rule[] {
  const parsed = parseRules(text);
  if (!parsed.ok) assert.fail(parsed.errors.join("; "));
  return parsed.rules;
}

test("blank lines and spaces around a line are ignored", () => {
  const rules = expectRules("\n   \n  research jobs use model-a  \n\t\n");
  assert.deepEqual(rules, [
    { lane: "research", maxPence: null, model: "model-a" },
  ]);
});

test("capitals are accepted", () => {
  const rules = expectRules("Research Jobs Use x");
  assert.deepEqual(rules, [
    { lane: "research", maxPence: null, model: "x" },
  ]);
});

test("£2 and £2.50 parse to 200 and 250 pence", () => {
  const rules = expectRules(
    "research jobs under £2 use a\nbuild jobs under £2.50 use b",
  );
  assert.deepEqual(rules, [
    { lane: "research", maxPence: 200, model: "a" },
    { lane: "build", maxPence: 250, model: "b" },
  ]);
});

test("£2.5 with one decimal is rejected", () => {
  const parsed = parseRules("research jobs under £2.5 use x");
  assert.equal(parsed.ok, false);
});

test("£0 parses to 0 pence and matches no non-negative budget", () => {
  const rules = expectRules("research jobs under £0 use free");
  assert.deepEqual(rules, [
    { lane: "research", maxPence: 0, model: "free" },
  ]);
  assert.equal(modelFor(rules, { lane: "research", budgetPence: 0 }), null);
  assert.equal(modelFor(rules, { lane: "research", budgetPence: 1 }), null);
});

test("a model name with / : and . is accepted", () => {
  const rules = expectRules("research jobs use vendor/model:tag.v1");
  assert.equal(rules.length, 1);
  assert.equal(rules[0].model, "vendor/model:tag.v1");
});

test("a model name of 81 characters is rejected", () => {
  const model = "a".repeat(81);
  const parsed = parseRules(`research jobs use ${model}`);
  assert.equal(parsed.ok, false);
});

test("a line with two use is rejected", () => {
  const parsed = parseRules("research jobs use model use other");
  assert.equal(parsed.ok, false);
});

test("under £2 matches budgets below 200 pence only", () => {
  const rules = expectRules("any jobs under £2 use cheap");
  assert.equal(modelFor(rules, { lane: "research", budgetPence: 200 }), null);
  assert.equal(modelFor(rules, { lane: "research", budgetPence: 199 }), "cheap");
});

test("first match wins when two match", () => {
  const rules = expectRules("any jobs use first\nresearch jobs use second");
  assert.equal(
    modelFor(rules, { lane: "research", budgetPence: 100 }),
    "first",
  );
});
