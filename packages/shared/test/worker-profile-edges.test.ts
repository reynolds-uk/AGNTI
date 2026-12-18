import test from "node:test";
import assert from "node:assert/strict";
import {
  checkProfile,
  profileLine,
} from "../src/worker-profile.ts";
import type { WorkerProfile } from "../src/worker-profile.ts";

function goodProfile(): WorkerProfile {
  return {
    profileVersion: 1,
    id: "build-worker-01",
    role: "Builder",
    lane: "build",
    adapter: "local-worker",
    model: "model-1.fast",
    budgetPence: 250,
    timeLimitSeconds: 300,
    mayAskFor: ["more-time", "a-decision"],
  };
}

function errorsFor(x: unknown): string[] {
  const result = checkProfile(x);
  if (result.ok) {
    assert.fail("expected the profile to be rejected");
  }
  return result.errors;
}

const requiredFields = [
  "profileVersion",
  "id",
  "role",
  "lane",
  "adapter",
  "model",
  "budgetPence",
  "timeLimitSeconds",
  "mayAskFor",
];

test("each required field missing in turn is refused with its own error", () => {
  for (const field of requiredFields) {
    const candidate: Record<string, unknown> = { ...goodProfile() };
    delete candidate[field];
    const errors = errorsFor(candidate);
    assert.equal(errors.length, 1, `${field}: ${errors.join("; ")}`);
    assert.equal(errors[0], `${field} is required`);
  }
});

test("budgetPence negative, fractional or a string is refused", () => {
  const cases: Array<[string, unknown]> = [
    ["negative", -1],
    ["fractional", 1.5],
    ["string", "250"],
  ];
  for (const [name, value] of cases) {
    const errors = errorsFor({ ...goodProfile(), budgetPence: value });
    assert.equal(errors.length, 1, `${name}: ${errors.join("; ")}`);
    assert.match(errors[0], /budgetPence/);
  }
});

test("timeLimitSeconds 0 is refused", () => {
  const errors = errorsFor({ ...goodProfile(), timeLimitSeconds: 0 });
  assert.equal(errors.length, 1);
  assert.match(errors[0], /timeLimitSeconds/);
});

test("mayAskFor with an unknown item is refused", () => {
  const errors = errorsFor({
    ...goodProfile(),
    mayAskFor: ["more-money"],
  });
  assert.equal(errors.length, 1);
  assert.match(errors[0], /unknown request/);
});

test("mayAskFor with a repeat is refused", () => {
  const errors = errorsFor({
    ...goodProfile(),
    mayAskFor: ["more-time", "more-time"],
  });
  assert.equal(errors.length, 1);
  assert.match(errors[0], /repeats: more-time/);
});

test("an unknown extra field is refused", () => {
  const errors = errorsFor({ ...goodProfile(), notes: "extra" });
  assert.equal(errors.length, 1);
  assert.match(errors[0], /unexpected key: notes/);
});

test("profileLine for a null model says model by rule", () => {
  const line = profileLine({
    ...goodProfile(),
    role: "Researcher",
    lane: "research",
    model: null,
    budgetPence: 5000,
  });
  assert.match(line, /model by rule/);
});

test("profileLine for 250 pence says up to £2.50", () => {
  const line = profileLine({
    ...goodProfile(),
    budgetPence: 250,
  });
  assert.match(line, /up to £2\.50/);
});
