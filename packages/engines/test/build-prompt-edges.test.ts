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

test("empty strings and empty lists produce the base sections only", () => {
  const prompt = buildPrompt(
    spec({
      title: "",
      goal: "",
      mayTouch: [],
      frozenTests: [],
      doneWhen: [],
      timeLimitSeconds: 0,
    }),
  );
  assert.equal(
    prompt,
    [
      "# ",
      "",
      "You may change only these files:",
      "Your work is done when every one of these commands exits 0:",
      "You have 0 minutes.",
      "Do not commit, push, install anything or reach the internet.",
      RESULT_INSTRUCTION,
    ].join("\n\n"),
  );
});

test("an empty frozenTests list omits the fixed-tests section", () => {
  const prompt = buildPrompt(spec({ frozenTests: [] }));
  assert.ok(!prompt.includes("These tests are fixed."));
});

test("an empty mayTouch list keeps the files heading with no bullets", () => {
  const prompt = buildPrompt(spec({ mayTouch: [] }));
  assert.ok(
    prompt.includes("You may change only these files:\n\nThese tests are fixed."),
  );
});

test("goal lines starting with a hash gain one leading space and others stay unchanged", () => {
  const prompt = buildPrompt(spec({ title: "T", goal: "# First\nplain\n # spaced\n## Second" }));
  assert.ok(prompt.startsWith("# T\n\n # First\nplain\n # spaced\n ## Second\n\nYou may"));
});

test("a time limit of 0 seconds gives 0 minutes", () => {
  const prompt = buildPrompt(spec({ timeLimitSeconds: 0 }));
  assert.ok(prompt.includes("You have 0 minutes."));
});

test("a time limit of 1 second rounds up to 1 minute", () => {
  const prompt = buildPrompt(spec({ timeLimitSeconds: 1 }));
  assert.ok(prompt.includes("You have 1 minutes."));
});

test("a time limit of exactly 60 seconds gives 1 minute", () => {
  const prompt = buildPrompt(spec({ timeLimitSeconds: 60 }));
  assert.ok(prompt.includes("You have 1 minutes."));
});

test("a time limit of 61 seconds rounds up to 2 minutes", () => {
  const prompt = buildPrompt(spec({ timeLimitSeconds: 61 }));
  assert.ok(prompt.includes("You have 2 minutes."));
});

test("quotes, emoji and non-English letters are kept verbatim", () => {
  const title = "Fix \"double\" 'single' café 日本語 🐛";
  const goal = "Handle «guillemets» and ✓ marks — 中文";
  const prompt = buildPrompt(spec({ title, goal }));
  assert.ok(prompt.startsWith(`# ${title}\n\n${goal}\n\nYou may`));
});

test("a very long goal is kept in full", () => {
  const goal = "x".repeat(50_000);
  const prompt = buildPrompt(spec({ goal }));
  assert.ok(prompt.includes(`# Fix the parser\n\n${goal}\n\nYou may change only`));
});

test("repeated and out-of-order file paths keep their exact order and duplicates", () => {
  const prompt = buildPrompt(spec({ mayTouch: ["z.ts", "a.ts", "z.ts"] }));
  assert.ok(
    prompt.includes("You may change only these files:\n- z.ts\n- a.ts\n- z.ts\n\nThese tests"),
  );
});

test("calling buildPrompt twice with the same spec returns the same text", () => {
  const value = spec();
  assert.equal(buildPrompt(value), buildPrompt(value));
});

test("a number where the title text is expected is stringified", () => {
  const prompt = buildPrompt(spec({ title: 42 as unknown as string }));
  assert.equal(prompt.split("\n")[0], "# 42");
});

test("a null spec throws a TypeError", () => {
  assert.throws(() => buildPrompt(null as unknown as PromptSpec), TypeError);
});
