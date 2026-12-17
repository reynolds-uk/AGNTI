import test from "node:test";
import assert from "node:assert/strict";
import { modelFor, parseRules } from "../src/model-rules.ts";
import type { Rule } from "../src/model-rules.ts";

test("parses each sentence form", () => {
  const result = parseRules(
    [
      "Research jobs use cheap-model.",
      "Build jobs use build/model:v1",
      "Any jobs under £5 use five-pounds.",
      "Research jobs under £12.50 use research.v2",
      "build jobs under £0.05 use tiny",
      "ANY JOBS USE DEFAULT.",
    ].join("\n"),
  );
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(result.rules, [
    { lane: "research", maxPence: null, model: "cheap-model" },
    { lane: "build", maxPence: null, model: "build/model:v1" },
    { lane: "any", maxPence: 500, model: "five-pounds" },
    { lane: "research", maxPence: 1250, model: "research.v2" },
    { lane: "build", maxPence: 5, model: "tiny" },
    { lane: "any", maxPence: null, model: "DEFAULT" },
  ]);
});

test("ignores comments and blank lines", () => {
  const result = parseRules(
    [
      "# a comment",
      "",
      "   ",
      "  # indented comment",
      "Research jobs use model-a.",
      "",
    ].join("\n"),
  );
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(result.rules, [
    { lane: "research", maxPence: null, model: "model-a" },
  ]);
});

test("reports bad lines with their numbers", () => {
  const result = parseRules(
    [
      "# heading",
      "Research jobs use model-a.",
      "Research jobs use",
      "Build jobs under £5.999 use model-b.",
      "Any jobs under £-1 use model-c.",
      "Any jobs use " + "a".repeat(81) + ".",
    ].join("\n"),
  );
  assert.equal(result.ok, false);
  if (result.ok) return;
  assert.equal(result.errors.length, 4);
  assert.equal(result.errors[0], "line 3: Research jobs use is not a rule I understand.");
  assert.equal(
    result.errors[1],
    "line 4: Build jobs under £5.999 use model-b. is not a rule I understand.",
  );
  assert.equal(
    result.errors[2],
    "line 5: Any jobs under £-1 use model-c. is not a rule I understand.",
  );
  assert.equal(
    result.errors[3],
    `line 6: Any jobs use ${"a".repeat(81)}. is not a rule I understand.`,
  );
});

test("first matching rule wins", () => {
  const rules: Rule[] = [
    { lane: "research", maxPence: 500, model: "research-cheap" },
    { lane: "any", maxPence: null, model: "fallback" },
    { lane: "build", maxPence: null, model: "build" },
  ];
  assert.equal(response(rules, "research", 499), "research-cheap");
  assert.equal(response(rules, "research", 500), "fallback");
  assert.equal(response(rules, "build", 100), "fallback");
});

test("a budget at the limit does not match under", () => {
  const rules: Rule[] = [{ lane: "any", maxPence: 1000, model: "under-ten" }];
  assert.equal(modelFor(rules, { lane: "research", budgetPence: 999 }), "under-ten");
  assert.equal(modelFor(rules, { lane: "research", budgetPence: 1000 }), null);
  assert.equal(modelFor(rules, { lane: "build", budgetPence: 1001 }), null);
});

test("no matching rule gives null", () => {
  assert.equal(modelFor([], { lane: "research", budgetPence: 0 }), null);
  const onlyResearch: Rule[] = [
    { lane: "research", maxPence: null, model: "r" },
  ];
  assert.equal(
    modelFor(onlyResearch, { lane: "build", budgetPence: 0 }),
    null,
  );
});

function response(
  rules: Rule[],
  lane: "research" | "build",
  budgetPence: number,
): string | null {
  return modelFor(rules, { lane, budgetPence });
}
