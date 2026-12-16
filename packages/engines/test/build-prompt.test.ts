import { test } from "node:test";
import assert from "node:assert/strict";
import { buildPrompt } from "../src/build-prompt.ts";
import type { PromptSpec } from "../src/build-prompt.ts";
import { RESULT_INSTRUCTION } from "../src/result.ts";

function spec(overrides: Partial<PromptSpec> = {}): PromptSpec {
  return {
    title: "Fix the parser",
    goal: "Make the parser handle empty input.",
    mayTouch: ["packages/parser/src/parse.ts", "packages/parser/test/parse.test.ts"],
    frozenTests: ["packages/parser/test/contract.test.ts"],
    doneWhen: ["npm test", "npm run typecheck:web"],
    timeLimitSeconds: 300,
    ...overrides,
  };
}

test("a spec with frozen tests lists them", () => {
  const prompt = buildPrompt(spec());
  assert.match(prompt, /^# Fix the parser\n\nMake the parser handle empty input\.\n\n/);
  assert.match(
    prompt,
    /You may change only these files:\n- packages\/parser\/src\/parse\.ts\n- packages\/parser\/test\/parse\.test\.ts/,
  );
  assert.match(
    prompt,
    /These tests are fixed\. Do not change, move or delete them; make the code pass them:\n- packages\/parser\/test\/contract\.test\.ts/,
  );
  assert.match(
    prompt,
    /Your work is done when every one of these commands exits 0:\n- `npm test`\n- `npm run typecheck:web`/,
  );
  assert.match(prompt, /You have 5 minutes\./);
  assert.match(prompt, /Do not commit, push, install anything or reach the internet\./);
});

test("a spec without frozen tests leaves that part out", () => {
  const prompt = buildPrompt(spec({ frozenTests: [] }));
  assert.doesNotMatch(prompt, /These tests are fixed/);
  assert.doesNotMatch(prompt, /frozen/i);
});

test("90 seconds gives 2 minutes", () => {
  const prompt = buildPrompt(spec({ timeLimitSeconds: 90 }));
  assert.match(prompt, /You have 2 minutes\./);
});

test("a goal line starting with # is indented", () => {
  const prompt = buildPrompt(spec({ goal: "Do this.\n# Not a heading\nAnd this." }));
  assert.match(prompt, /\nDo this\.\n # Not a heading\nAnd this\.\n\n/);
  assert.doesNotMatch(prompt, /\n# Not a heading/);
});

test("the result instruction is last", () => {
  const prompt = buildPrompt(spec());
  assert.ok(prompt.endsWith(`\n\n${RESULT_INSTRUCTION}`));
  const parts = prompt.split("\n\n");
  assert.equal(parts[parts.length - 1], RESULT_INSTRUCTION);
});

test("every part is separated by one blank line", () => {
  const prompt = buildPrompt(spec());
  const parts = prompt.split("\n\n");
  assert.equal(parts.length, 8);
  assert.equal(parts[0], "# Fix the parser");
  assert.equal(parts[1], "Make the parser handle empty input.");
  assert.equal(parts[2], "You may change only these files:\n- packages/parser/src/parse.ts\n- packages/parser/test/parse.test.ts");
  assert.equal(
    parts[3],
    "These tests are fixed. Do not change, move or delete them; make the code pass them:\n- packages/parser/test/contract.test.ts",
  );
  assert.equal(
    parts[4],
    "Your work is done when every one of these commands exits 0:\n- `npm test`\n- `npm run typecheck:web`",
  );
  assert.equal(parts[5], "You have 5 minutes.");
  assert.equal(parts[6], "Do not commit, push, install anything or reach the internet.");
  assert.equal(parts[7], RESULT_INSTRUCTION);
});
