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

test("visible returns an empty list for an empty input", () => {
  assert.deepEqual(visible([], "running"), []);
});

test("spentToday is zero for an empty list", () => {
  const now = new Date(2026, 11, 16, 12, 0, 0);
  assert.equal(spentToday([], now), 0);
});

test("running order falls back to createdAt when startedAt is missing", () => {
  const jobs = [
    job({ id: "late", status: "running", startedAt: "2026-12-16T10:00:00.000Z" }),
    job({ id: "earlyNoStart", status: "running", startedAt: null, createdAt: "2026-12-16T07:00:00.000Z" }),
  ];
  assert.deepEqual(visible(jobs, "running").map((j) => j.id), ["earlyNoStart", "late"]);
});

test("an unparseable startedAt sorts as the oldest running job", () => {
  const jobs = [
    job({ id: "real", status: "running", startedAt: "2026-12-16T08:00:00.000Z" }),
    job({ id: "garbage", status: "running", startedAt: "not a date" }),
  ];
  assert.deepEqual(visible(jobs, "running").map((j) => j.id), ["garbage", "real"]);
});

test("visible does not reorder the input array", () => {
  const jobs = [
    job({ id: "b", status: "running", startedAt: "2026-12-16T10:00:00.000Z" }),
    job({ id: "a", status: "running", startedAt: "2026-12-16T08:00:00.000Z" }),
  ];
  visible(jobs, "running");
  visible(jobs, "running");
  assert.deepEqual(jobs.map((j) => j.id), ["b", "a"]);
});

test("counts puts an unrecognised status in the finished bucket", () => {
  const jobs = [job({ id: "odd", status: "unexpected" as JobRow["status"] })];
  assert.deepEqual(counts(jobs), { running: 0, "needs-you": 0, finished: 1 });
});

test("an unrecognised status is excluded from every visible list", () => {
  const jobs = [job({ id: "odd", status: "unexpected" as JobRow["status"] })];
  assert.deepEqual(visible(jobs, "finished"), []);
});

test("counts tallies repeated jobs", () => {
  const jobs = [
    job({ id: "a", status: "needs-you" }),
    job({ id: "b", status: "needs-you" }),
    job({ id: "c", status: "needs-you" }),
  ];
  assert.deepEqual(counts(jobs), { running: 0, "needs-you": 3, finished: 0 });
});

test("counts handles a long list", () => {
  const jobs = Array.from({ length: 1000 }, (_, i) =>
    job({ id: `job-${i}`, status: i % 2 === 0 ? "queued" : "failed" }),
  );
  assert.deepEqual(counts(jobs), { running: 500, "needs-you": 0, finished: 500 });
});

test("spentToday skips an unparseable startedAt", () => {
  const now = new Date(2026, 11, 16, 12, 0, 0);
  const today = new Date(2026, 11, 16, 9, 0, 0).toISOString();
  const jobs = [
    job({ id: "bad", status: "passed", spentPence: 999, startedAt: "not a date" }),
    job({ id: "good", status: "passed", spentPence: 25, startedAt: today }),
  ];
  assert.equal(spentToday(jobs, now), 25);
});

test("spentToday adds negative and zero pence", () => {
  const now = new Date(2026, 11, 16, 12, 0, 0);
  const today = new Date(2026, 11, 16, 9, 0, 0).toISOString();
  const jobs = [
    job({ id: "negative", status: "failed", spentPence: -50, startedAt: today }),
    job({ id: "zero", status: "passed", spentPence: 0, startedAt: today }),
  ];
  assert.equal(spentToday(jobs, now), -50);
});

test("spentToday ignores a numeric startedAt", () => {
  const now = new Date(2026, 11, 16, 12, 0, 0);
  const jobs = [
    job({ id: "number", status: "passed", spentPence: 7, startedAt: 123 as unknown as string }),
  ];
  assert.equal(spentToday(jobs, now), 0);
});

test("visible passes through text with spaces, quotes, emoji and non-English letters unchanged", () => {
  const title = "  résumé \"quoted\" 🚀 中文  ";
  const j = job({ id: "text", status: "needs-you", title });
  assert.deepEqual(visible([j], "needs-you")[0], j);
});

test("needs-you keeps input order when createdAt is unparseable", () => {
  const jobs = [
    job({ id: "invalid", status: "needs-you", createdAt: "not a date" }),
    job({ id: "valid", status: "needs-you", createdAt: "2026-12-16T08:00:00.000Z" }),
  ];
  assert.deepEqual(visible(jobs, "needs-you").map((j) => j.id), ["invalid", "valid"]);
});

test("repeated inFilter calls give the same answer", () => {
  const j = job({ id: "ask", status: "needs-you" });
  assert.equal(inFilter(j, "needs-you"), inFilter(j, "needs-you"));
});
