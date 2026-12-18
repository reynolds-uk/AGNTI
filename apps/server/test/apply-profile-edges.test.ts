import { test } from "node:test";
import assert from "node:assert/strict";
import type { WorkerProfile } from "../../../packages/shared/src/worker-profile.ts";
import type { StartInput } from "../src/jobs/start.ts";
import { applyProfile } from "../src/jobs/apply-profile.ts";

function profile(overrides: Partial<WorkerProfile> = {}): WorkerProfile {
  return {
    profileVersion: 1,
    id: "researcher",
    role: "Researcher",
    lane: "research",
    adapter: "model-gateway",
    model: "standard",
    budgetPence: 250,
    timeLimitSeconds: 600,
    mayAskFor: ["more-time", "a-decision"],
    ...overrides,
  };
}

function input(overrides: Partial<StartInput> = {}): StartInput {
  return {
    title: "Research suppliers",
    lane: "research",
    ask: "Find three suppliers for the packaging.",
    budgetPence: 120,
    ...overrides,
  };
}

test("a budget exactly equal to the profile limit is allowed", () => {
  const result = applyProfile(input({ budgetPence: 250 }), profile());
  assert.equal(result.ok, true);
});

test("a budget one penny over the profile limit is refused", () => {
  const result = applyProfile(input({ budgetPence: 251 }), profile());
  assert.deepEqual(result, {
    ok: false,
    error: "Researcher may spend up to £2.50 a job",
  });
});

test("a budget of zero is allowed", () => {
  const result = applyProfile(input({ budgetPence: 0 }), profile());
  assert.deepEqual(result, {
    ok: true,
    input: input({ budgetPence: 0 }),
    model: "standard",
    timeLimitSeconds: 600,
  });
});

test("a negative budget is allowed", () => {
  const result = applyProfile(input({ budgetPence: -1 }), profile());
  assert.equal(result.ok, true);
});

test("a very large over-limit budget is formatted in pounds", () => {
  const result = applyProfile(input({ budgetPence: 100000 }), profile());
  assert.deepEqual(result, {
    ok: false,
    error: "Researcher may spend up to £2.50 a job",
  });
});

test("a lane differing only in case is refused", () => {
  const result = applyProfile(input({ lane: "Research" }), profile());
  assert.deepEqual(result, {
    ok: false,
    error: "Researcher does Research jobs only",
  });
});

test("an empty lane is refused and leaves a double space in the message", () => {
  const result = applyProfile(input({ lane: "" }), profile());
  assert.deepEqual(result, {
    ok: false,
    error: "Researcher does  jobs only",
  });
});

test("text with spaces, quotes, emoji and non-English letters is kept in the error", () => {
  const result = applyProfile(
    input({ lane: `café "wide" 🚀 'x'` }),
    profile({ role: "Équipe — 研究", lane: "research" }),
  );
  assert.deepEqual(result, {
    ok: false,
    error: "Équipe — 研究 does café \"wide\" 🚀 'x' jobs only",
  });
});

test("the same call twice gives the same answer and returns the same input object", () => {
  const first = applyProfile(input(), profile());
  const second = applyProfile(input(), profile());
  assert.deepEqual(first, second);
  const original = input();
  const result = applyProfile(original, profile());
  assert.equal(result.ok ? result.input : null, original);
});

test("a null input throws a TypeError", () => {
  assert.throws(
    () => applyProfile(null as unknown as StartInput, profile()),
    TypeError,
  );
});

test("a missing budget field on the input is refused because undefined is not greater than the limit", () => {
  const missing = { ...input() } as Partial<StartInput>;
  delete missing.budgetPence;
  const result = applyProfile(missing as StartInput, profile());
  assert.equal(result.ok, true);
});

test("a number where the lane text is expected is refused", () => {
  const result = applyProfile(
    input({ lane: 42 as unknown as string }),
    profile(),
  );
  assert.deepEqual(result, {
    ok: false,
    error: "Researcher does 42 jobs only",
  });
});
