import test from "node:test";
import assert from "node:assert/strict";
import { clock, money } from "../src/dates.ts";
import { todayLines } from "../src/today-model.ts";
import type { TodayInput } from "../src/today-model.ts";

const now = new Date("2026-12-16T12:00:00.000Z");
const hoursFromNow = (hours: number) => new Date(now.getTime() + hours * 60 * 60 * 1000).toISOString();

test("orders lines across kinds", () => {
  const expiresAt = hoursFromNow(2);
  const recent = hoursFromNow(-1);
  const input: TodayInput = {
    approvals: [
      { id: "a1", jobTitle: "Rent run", amountPence: 120, expiresAt },
    ],
    jobs: [
      { id: "j1", title: "Done job", status: "passed", endedAt: recent },
      { id: "j2", title: "Running job", status: "running", endedAt: null },
      { id: "j3", title: "Failed job", status: "failed", endedAt: recent },
      { id: "j4", title: "Waiting job", status: "needs-you", endedAt: null },
      { id: "j5", title: "Queued job", status: "queued", endedAt: null },
    ],
  };

  const lines = todayLines(input, now);

  assert.deepEqual(
    lines.map((line) => ({
      rank: line.rank,
      words: line.words,
      go: line.go,
    })),
    [
      {
        rank: 1,
        words: `Approve ${money(120)} for Rent run by ${clock(new Date(expiresAt))}`,
        go: "approval",
      },
      { rank: 2, words: "Waiting job needs you", go: "work" },
      { rank: 3, words: "Failed job failed", go: "work" },
      { rank: 4, words: "Running job is running", go: "work" },
      { rank: 5, words: "Done job is done", go: "work" },
    ],
  );
});

test("orders approvals soonest to expire first", () => {
  const input: TodayInput = {
    approvals: [
      { id: "a5", jobTitle: "Five hours", amountPence: 500, expiresAt: hoursFromNow(5) },
      { id: "a1", jobTitle: "One hour", amountPence: 100, expiresAt: hoursFromNow(1) },
      { id: "a3", jobTitle: "Three hours", amountPence: 300, expiresAt: hoursFromNow(3) },
    ],
    jobs: [],
  };

  const lines = todayLines(input, now);

  assert.deepEqual(
    lines.map((line) => line.words),
    [
      `Approve ${money(100)} for One hour by ${clock(new Date(hoursFromNow(1)))}`,
      `Approve ${money(300)} for Three hours by ${clock(new Date(hoursFromNow(3)))}`,
      `Approve ${money(500)} for Five hours by ${clock(new Date(hoursFromNow(5)))}`,
    ],
  );
});

test("leaves out an expired approval", () => {
  const input: TodayInput = {
    approvals: [
      { id: "expired", jobTitle: "Old request", amountPence: 200, expiresAt: hoursFromNow(-1) },
      { id: "current", jobTitle: "Current request", amountPence: 300, expiresAt: hoursFromNow(1) },
    ],
    jobs: [],
  };

  const lines = todayLines(input, now);

  assert.equal(lines.length, 1);
  assert.equal(
    lines[0]?.words,
    `Approve ${money(300)} for Current request by ${clock(new Date(hoursFromNow(1)))}`,
  );
});

test("leaves out old finished jobs", () => {
  const old = hoursFromNow(-25);
  const recent = hoursFromNow(-23);
  const input: TodayInput = {
    approvals: [],
    jobs: [
      { id: "old-failed", title: "Old failure", status: "failed", endedAt: old },
      { id: "old-passed", title: "Old pass", status: "passed", endedAt: old },
      { id: "recent-failed", title: "Recent failure", status: "failed", endedAt: recent },
      { id: "recent-passed", title: "Recent pass", status: "passed", endedAt: recent },
      { id: "no-end", title: "No end", status: "passed", endedAt: null },
    ],
  };

  const lines = todayLines(input, now);

  assert.deepEqual(
    lines.map((line) => line.words),
    ["Recent failure failed", "Recent pass is done"],
  );
});

test("returns at most max lines and ranks them from one", () => {
  const input: TodayInput = {
    approvals: [
      { id: "a1", jobTitle: "First", amountPence: 100, expiresAt: hoursFromNow(1) },
      { id: "a2", jobTitle: "Second", amountPence: 200, expiresAt: hoursFromNow(2) },
    ],
    jobs: [
      { id: "j1", title: "Needs you", status: "needs-you", endedAt: null },
      { id: "j2", title: "Running", status: "running", endedAt: null },
    ],
  };

  const lines = todayLines(input, now, 2);

  assert.equal(lines.length, 2);
  assert.deepEqual(lines.map((line) => line.rank), [1, 2]);
  assert.deepEqual(
    lines.map((line) => line.key),
    ["approval:a1", "approval:a2"],
  );
  assert.deepEqual(todayLines(input, now, 0), []);
});
