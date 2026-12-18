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

test("lists promises with due dates in order", () => {
  const fixedNow = new Date(2026, 11, 16, 12, 0, 0);
  const expiresAt = new Date(fixedNow.getTime() + 2 * 60 * 60 * 1000).toISOString();
  const input: TodayInput = {
    approvals: [
      { id: "a1", jobTitle: "Rent run", amountPence: 120, expiresAt },
    ],
    jobs: [
      { id: "j1", title: "Waiting job", status: "needs-you", endedAt: null },
      { id: "j2", title: "Running job", status: "running", endedAt: null },
    ],
    commitments: [
      { id: 1, text: "Send invoice", due: "2026-12-14" },
      { id: 2, text: "Call plumber", due: "2026-12-16" },
      { id: 3, text: "Book MOT", due: "2026-12-19" },
      { id: 4, text: "Think about goals", due: null },
    ],
  };

  const lines = todayLines(input, fixedNow);

  assert.deepEqual(
    lines.map((line) => ({
      rank: line.rank,
      key: line.key,
      words: line.words,
      go: line.go,
    })),
    [
      {
        rank: 1,
        key: "approval:a1",
        words: `Approve ${money(120)} for Rent run by ${clock(new Date(expiresAt))}`,
        go: "approval",
      },
      { rank: 2, key: "commitment-1", words: "Send invoice · overdue", go: "work" },
      { rank: 3, key: "commitment-2", words: "Call plumber · due today", go: "work" },
      { rank: 4, key: "commitment-3", words: "Book MOT · due Sat 19th", go: "work" },
      { rank: 5, key: "job:j1", words: "Waiting job needs you", go: "work" },
      { rank: 6, key: "job:j2", words: "Running job is running", go: "work" },
      { rank: 7, key: "commitment-4", words: "Think about goals", go: "work" },
    ],
  );
});

test("ranks a stuck job after an approval and before a failed job", () => {
  const expiresAt = hoursFromNow(2);
  const recent = hoursFromNow(-1);
  const input: TodayInput = {
    approvals: [
      { id: "a1", jobTitle: "Rent run", amountPence: 120, expiresAt },
    ],
    stuck: [
      { id: "s1", title: "Slow job", minutes: 45 },
    ],
    jobs: [
      { id: "j1", title: "Failed job", status: "failed", endedAt: recent },
    ],
  };

  const lines = todayLines(input, now);

  assert.deepEqual(
    lines.map((line) => ({
      rank: line.rank,
      key: line.key,
      words: line.words,
      go: line.go,
    })),
    [
      {
        rank: 1,
        key: "approval:a1",
        words: `Approve ${money(120)} for Rent run by ${clock(new Date(expiresAt))}`,
        go: "approval",
      },
      {
        rank: 2,
        key: "stuck-s1",
        words: "Slow job has run for 45 minutes, longer than expected",
        go: "work",
      },
      { rank: 3, key: "job:j1", words: "Failed job failed", go: "work" },
    ],
  );
});

test("without a stuck key gives the same lines as before", () => {
  const input: TodayInput = {
    approvals: [],
    jobs: [
      { id: "j1", title: "Waiting job", status: "needs-you", endedAt: null },
      { id: "j2", title: "Running job", status: "running", endedAt: null },
    ],
  };

  assert.deepEqual(
    todayLines(input, now).map((line) => line.key),
    ["job:j1", "job:j2"],
  );
});
