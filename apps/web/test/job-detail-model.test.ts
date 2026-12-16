import { test } from "node:test";
import assert from "node:assert/strict";
import { jobDetail } from "../src/job-detail-model.ts";
import type { JobDetailInput } from "../src/job-detail-model.ts";

const now = new Date(2026, 11, 16, 12, 0, 0);
const startedAt = new Date(now.getTime() - 4 * 60_000 - 12_000).toISOString();

function job(overrides: Partial<JobDetailInput> = {}): JobDetailInput {
  return {
    title: "Find suppliers",
    status: "queued",
    lastStep: null,
    spentPence: 0,
    budgetPence: 1000,
    startedAt: null,
    endedAt: null,
    ...overrides,
  };
}

test("each status names its state", () => {
  const statuses: Array<[JobDetailInput["status"], string]> = [
    ["queued", "Waiting to start"],
    ["running", "Working"],
    ["needs-you", "Needs you"],
    ["stopping", "Stopping"],
    ["passed", "Passed"],
    ["failed", "Failed"],
    ["stopped", "Stopped"],
  ];
  for (const [status, state] of statuses) {
    assert.equal(jobDetail(job({ status }), now).state, state, status);
  }
});

test("title passes through", () => {
  assert.equal(jobDetail(job({ title: "Renew the licence" }), now).title, "Renew the licence");
});

test("a job not started shows only its spend", () => {
  const d = jobDetail(job({ spentPence: 0, budgetPence: 1000 }), now);
  assert.deepEqual(d.lines, ["Spent £0.00 of £10.00"]);
});

test("running with a last step, duration and spend", () => {
  const d = jobDetail(
    job({
      status: "running",
      lastStep: "Reading the brief",
      spentPence: 250,
      budgetPence: 1000,
      startedAt,
    }),
    now,
  );
  assert.deepEqual(d.lines, [
    "Now: Reading the brief",
    "Running for 4m 12s",
    "Spent £2.50 of £10.00",
  ]);
});

test("running without a last step leaves out the now line", () => {
  const d = jobDetail(job({ status: "running", startedAt }), now);
  assert.deepEqual(d.lines, ["Running for 4m 12s", "Spent £0.00 of £10.00"]);
});

test("an ended job shows how long it took", () => {
  const endedAt = new Date(new Date(startedAt).getTime() + 65_000).toISOString();
  const d = jobDetail(job({ status: "passed", startedAt, endedAt }), now);
  assert.deepEqual(d.lines, ["Took 1m 05s", "Spent £0.00 of £10.00"]);
});

test("stop and redirect controls follow the status", () => {
  assert.equal(jobDetail(job({ status: "queued" }), now).canStop, true);
  assert.equal(jobDetail(job({ status: "running" }), now).canStop, true);
  assert.equal(jobDetail(job({ status: "needs-you" }), now).canStop, true);
  for (const status of ["stopping", "passed", "failed", "stopped"] as const) {
    assert.equal(jobDetail(job({ status }), now).canStop, false, status);
  }
  assert.equal(jobDetail(job({ status: "running" }), now).canRedirect, true);
  for (const status of ["queued", "needs-you", "stopping", "passed", "failed", "stopped"] as const) {
    assert.equal(jobDetail(job({ status }), now).canRedirect, false, status);
  }
});

test("spent share is 0 at nothing spent and half at halfway", () => {
  assert.equal(jobDetail(job({ spentPence: 0, budgetPence: 1000 }), now).spentShare, 0);
  assert.equal(jobDetail(job({ spentPence: 500, budgetPence: 1000 }), now).spentShare, 0.5);
});

test("spent share stays 1 over budget and is 0 with no budget", () => {
  assert.equal(jobDetail(job({ spentPence: 1500, budgetPence: 1000 }), now).spentShare, 1);
  assert.equal(jobDetail(job({ spentPence: 500, budgetPence: 0 }), now).spentShare, 0);
});
