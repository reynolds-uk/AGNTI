import { test } from "node:test";
import assert from "node:assert/strict";
import type { WorkerProfile } from "../../../packages/shared/src/worker-profile.ts";
import type { StartInput } from "../src/jobs/start.ts";
import { applyProfile } from "../src/jobs/apply-profile.ts";

function profile(): WorkerProfile {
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
  };
}

function input(): StartInput {
  return {
    title: "Research suppliers",
    lane: "research",
    ask: "Find three suppliers for the packaging.",
    budgetPence: 120,
  };
}

test("a lane different from the profile's is refused", () => {
  const result = applyProfile({ ...input(), lane: "build" }, profile());
  assert.deepEqual(result, { ok: false, error: "Researcher does build jobs only" });
});

test("a budget above the profile's is refused", () => {
  const result = applyProfile({ ...input(), budgetPence: 251 }, profile());
  assert.deepEqual(result, { ok: false, error: "Researcher may spend up to £2.50 a job" });
});

test("a budget exactly at the profile's limit is allowed", () => {
  const given = { ...input(), budgetPence: 250 };
  const result = applyProfile(given, profile());
  assert.deepEqual(result, {
    ok: true,
    input: given,
    model: "standard",
    timeLimitSeconds: 600,
  });
});

test("a budget of £0 is allowed", () => {
  const given = { ...input(), budgetPence: 0 };
  const result = applyProfile(given, profile());
  assert.deepEqual(result, {
    ok: true,
    input: given,
    model: "standard",
    timeLimitSeconds: 600,
  });
});
