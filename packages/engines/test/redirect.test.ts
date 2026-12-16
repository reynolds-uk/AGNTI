import { test } from "node:test";
import assert from "node:assert/strict";
import { redirectPrompt } from "../src/redirect.ts";

test("a normal instruction becomes the redirect prompt", () => {
  assert.deepEqual(redirectPrompt("Check the tests instead."), {
    ok: true,
    text: "New instruction from the owner. Stop what you are doing and do this instead:\n\nCheck the tests instead.",
  });
});

test("the instruction is trimmed", () => {
  assert.deepEqual(redirectPrompt("  Fix the login page.\n"), {
    ok: true,
    text: "New instruction from the owner. Stop what you are doing and do this instead:\n\nFix the login page.",
  });
});

test("a last step is added when given", () => {
  assert.deepEqual(redirectPrompt("Fix the login page.", "  running the tests  "), {
    ok: true,
    text: "New instruction from the owner. Stop what you are doing and do this instead:\n\nFix the login page.\n\n(You were at: running the tests)",
  });
});

test("a long last step is cut to 200 characters", () => {
  const result = redirectPrompt("Fix the login page.", "x".repeat(300));
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(
      result.text,
      `New instruction from the owner. Stop what you are doing and do this instead:\n\nFix the login page.\n\n(You were at: ${"x".repeat(200)})`,
    );
  }
});

test("an empty instruction is refused", () => {
  assert.deepEqual(redirectPrompt("   \n\t "), {
    ok: false,
    error: "Write what the job should do instead.",
  });
});

test("an instruction over 2000 characters is refused", () => {
  assert.deepEqual(redirectPrompt("x".repeat(2001)), {
    ok: false,
    error: "Keep it under 2000 characters.",
  });
  assert.equal(redirectPrompt("x".repeat(2000)).ok, true);
});

test("hidden control characters are refused", () => {
  assert.deepEqual(redirectPrompt("Fix this\u0000now"), {
    ok: false,
    error: "Remove the hidden characters.",
  });
  assert.deepEqual(redirectPrompt("Fix this\u0007now"), {
    ok: false,
    error: "Remove the hidden characters.",
  });
});

test("newlines and tabs are allowed", () => {
  assert.equal(redirectPrompt("Line one\n\tLine two").ok, true);
});
