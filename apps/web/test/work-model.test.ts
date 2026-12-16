import { test } from "node:test";
import assert from "node:assert/strict";
import { counts, inFilter, spentToday, visible } from "../src/work-model.ts";
import type { JobRow } from "../src/work-model.ts";

function job(overrides: Partial<JobRow> & Pick<JobRow, "id" | "status">): JobRow {
  return {
    title: overrides.id,
    lane: "research",
    spentPence: 0,
    budgetPence: 1000,
    model: null,
    lastStep: null,
    verdict: null,
    createdAt: "2026-12-16T09:00:00.000Z",
    startedAt: null,
    endedAt: null,
    ...overrides,
  };
}

test("each status falls in the right filter", () => {
  const statuses: Array<[JobRow["status"], string]> = [
    ["queued", "running"],
    ["running", "running"],
    ["stopping", "running"],
    ["needs-you", "needs-you"],
    ["passed", "finished"],
    ["failed", "finished"],
    ["stopped", "finished"],
  ];
  for (const [status, filter] of statuses) {
    const j = job({ id: status, status });
    assert.equal(inFilter(j, "running"), filter === "running", status);
    assert.equal(inFilter(j, "needs-you"), filter === "needs-you", status);
    assert.equal(inFilter(j, "finished"), filter === "finished", status);
  }
});

test("running order is oldest started first", () => {
  const jobs = [
    job({ id: "late", status: "running", startedAt: "2026-12-16T10:00:00.000Z" }),
    job({ id: "early", status: "running", startedAt: "2026-12-16T08:00:00.000Z" }),
    job({ id: "middle", status: "stopping", startedAt: "2026-12-16T09:00:00.000Z" }),
  ];
  assert.deepEqual(
    visible(jobs, "running").map((j) => j.id),
    ["early", "middle", "late"],
  );
});

test("needs-you order is oldest first", () => {
  const jobs = [
    job({ id: "newer", status: "needs-you", createdAt: "2026-12-16T10:00:00.000Z" }),
    job({ id: "older", status: "needs-you", createdAt: "2026-12-16T08:00:00.000Z" }),
  ];
  assert.deepEqual(
    visible(jobs, "needs-you").map((j) => j.id),
    ["older", "newer"],
  );
});

test("finished order is newest ended first", () => {
  const jobs = [
    job({ id: "first", status: "passed", endedAt: "2026-12-16T08:00:00.000Z" }),
    job({ id: "third", status: "failed", endedAt: "2026-12-16T12:00:00.000Z" }),
    job({ id: "second", status: "stopped", endedAt: "2026-12-16T10:00:00.000Z" }),
  ];
  assert.deepEqual(
    visible(jobs, "finished").map((j) => j.id),
    ["third", "second", "first"],
  );
});

test("visible excludes jobs in other filters", () => {
  const jobs = [
    job({ id: "run", status: "running", startedAt: "2026-12-16T08:00:00.000Z" }),
    job({ id: "ask", status: "needs-you" }),
    job({ id: "done", status: "passed", endedAt: "2026-12-16T08:00:00.000Z" }),
  ];
  assert.deepEqual(visible(jobs, "running").map((j) => j.id), ["run"]);
  assert.deepEqual(visible(jobs, "needs-you").map((j) => j.id), ["ask"]);
  assert.deepEqual(visible(jobs, "finished").map((j) => j.id), ["done"]);
});

test("counts each filter", () => {
  const jobs = [
    job({ id: "a", status: "queued" }),
    job({ id: "b", status: "running" }),
    job({ id: "c", status: "stopping" }),
    job({ id: "d", status: "needs-you" }),
    job({ id: "e", status: "passed" }),
    job({ id: "f", status: "failed" }),
    job({ id: "g", status: "stopped" }),
  ];
  assert.deepEqual(counts(jobs), { running: 3, "needs-you": 1, finished: 3 });
  assert.deepEqual(counts([]), { running: 0, "needs-you": 0, finished: 0 });
});

test("spentToday sums only jobs started today in local time", () => {
  const now = new Date(2026, 11, 16, 12, 0, 0);
  const todayMorning = new Date(2026, 11, 16, 0, 5, 0).toISOString();
  const todayNoon = new Date(2026, 11, 16, 11, 30, 0).toISOString();
  const yesterdayLate = new Date(2026, 11, 15, 23, 55, 0).toISOString();
  const tomorrowEarly = new Date(2026, 11, 17, 0, 5, 0).toISOString();
  const jobs = [
    job({ id: "a", status: "passed", spentPence: 120, startedAt: todayMorning }),
    job({ id: "b", status: "running", spentPence: 80, startedAt: todayNoon }),
    job({ id: "c", status: "passed", spentPence: 500, startedAt: yesterdayLate }),
    job({ id: "d", status: "passed", spentPence: 40, startedAt: tomorrowEarly }),
    job({ id: "e", status: "queued", spentPence: 60, startedAt: null }),
  ];
  assert.equal(spentToday(jobs, now), 200);
});
