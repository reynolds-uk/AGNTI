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

test("a good profile passes", () => {
  const profile = goodProfile();
  const result = checkProfile(profile);
  assert.equal(result.ok, true);
  if (!result.ok) {
    assert.fail(result.errors.join("; "));
  }
  assert.deepEqual(result.profile, profile);
});

test("a null model is allowed", () => {
  const result = checkProfile({ ...goodProfile(), model: null });
  assert.equal(result.ok, true);
});

test("each rule broken once", () => {
  const cases: Array<[string, unknown]> = [
    ["version", { ...goodProfile(), profileVersion: 2 }],
    ["id too short", { ...goodProfile(), id: "ab" }],
    ["id has bad characters", { ...goodProfile(), id: "Build_01" }],
    ["id too long", { ...goodProfile(), id: "a".repeat(41) }],
    ["role is empty", { ...goodProfile(), role: "" }],
    ["role too long", { ...goodProfile(), role: "a".repeat(41) }],
    ["role spans lines", { ...goodProfile(), role: "two\nlines" }],
    ["lane", { ...goodProfile(), lane: "ops" }],
    ["adapter has bad characters", { ...goodProfile(), adapter: "Local_Worker" }],
    ["adapter is empty", { ...goodProfile(), adapter: "" }],
    ["model has bad characters", { ...goodProfile(), model: "bad model" }],
    ["model is too long", { ...goodProfile(), model: "a".repeat(81) }],
    ["budget is negative", { ...goodProfile(), budgetPence: -1 }],
    ["budget is too high", { ...goodProfile(), budgetPence: 5001 }],
    ["budget is not whole", { ...goodProfile(), budgetPence: 1.5 }],
    ["time limit is too short", { ...goodProfile(), timeLimitSeconds: 59 }],
    ["time limit is too long", { ...goodProfile(), timeLimitSeconds: 7201 }],
    ["unknown request", { ...goodProfile(), mayAskFor: ["more-money"] }],
    ["repeated request", {
      ...goodProfile(),
      mayAskFor: ["more-time", "more-time", "a-decision"],
    }],
    ["mayAskFor is not a list", { ...goodProfile(), mayAskFor: "more-time" }],
    ["extra key", { ...goodProfile(), notes: "extra" }],
  ];

  for (const [name, candidate] of cases) {
    const errors = errorsFor(candidate);
    assert.equal(errors.length, 1, `${name}: ${errors.join("; ")}`);
  }
});

test("a missing key is reported", () => {
  const profile = goodProfile();
  const candidate: Record<string, unknown> = { ...profile };
  delete candidate.id;
  const errors = errorsFor(candidate);
  assert.equal(errors.length, 1);
  assert.match(errors[0], /id/);
});

test("a value that is not an object is rejected", () => {
  assert.equal(errorsFor(null).length, 1);
  assert.equal(errorsFor([]).length, 1);
  assert.equal(errorsFor("profile").length, 1);
});

test("two rules broken at once both show up", () => {
  const errors = errorsFor({
    ...goodProfile(),
    budgetPence: -10,
    timeLimitSeconds: 10,
  });
  assert.equal(errors.length, 2);
  assert.ok(errors.some((message) => message.includes("budgetPence")));
  assert.ok(errors.some((message) => message.includes("timeLimitSeconds")));
});

test("profileLine with a model", () => {
  assert.equal(
    profileLine({
      ...goodProfile(),
      role: "Builder",
      lane: "build",
      model: "model-1.fast",
      budgetPence: 250,
    }),
    "Builder · build · model-1.fast · up to £2.50",
  );
});

test("profileLine without a model", () => {
  assert.equal(
    profileLine({
      ...goodProfile(),
      role: "Researcher",
      lane: "research",
      model: null,
      budgetPence: 5000,
    }),
    "Researcher · research · model by rule · up to £50.00",
  );
});
