import { test } from "node:test";
import assert from "node:assert/strict";
import { jobDetail } from "../src/job-detail-model.ts";
import type { JobDetailInput } from "../src/job-detail-model.ts";

const now = new Date(2026, 11, 17, 12, 0, 0);

function job(overrides: Partial<JobDetailInput> = {}): JobDetailInput {
  return {
    title: "Find suppliers",
    status: "queued",
    lastStep: null,
    spentPence: 0,
    budgetPence: 500,
    startedAt: null,
    endedAt: null,
    ...overrides,
  };
}

test("every status has its state, stop and redirect controls", () => {
  const table: Array<
    [JobDetailInput["status"], string, boolean, boolean]
  > = [
    ["queued", "Waiting to start", true, false],
    ["running", "Working", true, true],
    ["needs-you", "Needs you", true, false],
    ["stopping", "Stopping", false, false],
    ["passed", "Passed", false, false],
    ["failed", "Failed", false, false],
    ["stopped", "Stopped", false, false],
  ];

  for (const [status, state, canStop, canRedirect] of table) {
    const d = jobDetail(job({ status }), now);
    assert.deepEqual(
      { state: d.state, canStop: d.canStop, canRedirect: d.canRedirect },
      { state, canStop, canRedirect },
      status,
    );
  }
});

test("spent share follows spend against budget", () => {
  const table: Array<[number, number, number]> = [
    [0, 500, 0],
    [250, 500, 0.5],
    [600, 500, 1],
    [0, 0, 0],
  ];

  for (const [spentPence, budgetPence, spentShare] of table) {
    const d = jobDetail(job({ spentPence, budgetPence }), now);
    assert.equal(
      d.spentShare,
      spentShare,
      `${spentPence} of ${budgetPence}`,
    );
  }
});
