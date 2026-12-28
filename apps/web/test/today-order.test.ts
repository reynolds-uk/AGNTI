import test from "node:test";
import assert from "node:assert/strict";
import { todayLines } from "../src/today-model.ts";
import type { TodayInput } from "../src/today-model.ts";

const now = new Date(2026, 11, 16, 12, 0, 0);
const hoursFromNow = (hours: number) => new Date(now.getTime() + hours * 60 * 60 * 1000).toISOString();

const input: TodayInput = {
  approvals: [
    { id: "a1", jobTitle: "Rent run", amountPence: 120, expiresAt: hoursFromNow(2) },
    { id: "a2", jobTitle: "Bill run", amountPence: 250, expiresAt: hoursFromNow(1) },
  ],
  stuck: [{ id: "s1", title: "Long job", minutes: 90 }],
  jobs: [
    { id: "j-fail", title: "Failed job", status: "failed", endedAt: hoursFromNow(-1) },
    { id: "j-run", title: "Running job", status: "running", endedAt: null },
    { id: "j-needs", title: "Waiting job", status: "needs-you", endedAt: null },
  ],
  commitments: [
    { id: 2, text: "Today promise", due: "2026-12-16" },
    { id: 3, text: "Future promise", due: "2026-12-20" },
    { id: 1, text: "Overdue promise", due: "2026-12-15" },
    { id: 4, text: "Undated promise", due: null },
  ],
};

test("orders the whole day: approvals, stuck jobs, then promises", () => {
  const lines = todayLines(input, now, 20);

  assert.deepEqual(
    lines.map((line) => line.key),
    [
      "approval:a2",
      "approval:a1",
      "stuck-s1",
      "commitment-1",
      "commitment-2",
      "commitment-3",
      "commitment-4",
    ],
  );
  assert.deepEqual(
    lines.map((line) => line.rank),
    [1, 2, 3, 4, 5, 6, 7],
  );
  assert.deepEqual(
    lines.map((line) => line.group),
    ["yes", "yes", "stuck", "due", "due", "due", "due"],
  );
});

test("returns only the first three when max is 3", () => {
  const lines = todayLines(input, now, 3);

  assert.deepEqual(
    lines.map((line) => line.key),
    ["approval:a2", "approval:a1", "stuck-s1"],
  );
  assert.deepEqual(
    lines.map((line) => line.rank),
    [1, 2, 3],
  );
});
