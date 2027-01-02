import test from "node:test";
import assert from "node:assert/strict";
import { clock, money } from "../src/dates.ts";
import { promisesLeftOutWords, todayLines, withoutDay } from "../src/today-model.ts";
import type { TodayInput } from "../src/today-model.ts";

// The days and hours below are those of London, wherever this runs.
process.env.TZ = "Europe/London";

const now = new Date("2026-12-16T12:00:00.000Z");
const hoursFromNow = (hours: number) => new Date(now.getTime() + hours * 60 * 60 * 1000).toISOString();

test("orders approvals, stuck jobs and promises by group", () => {
  const expiresAt = hoursFromNow(2);
  const input: TodayInput = {
    approvals: [
      { id: "a1", jobTitle: "Rent run", amountPence: 120, expiresAt },
    ],
    stuck: [{ id: "s1", title: "Slow job", minutes: 45 }],
    jobs: [
      { id: "j1", title: "Done job", status: "passed", endedAt: hoursFromNow(-1) },
      { id: "j2", title: "Running job", status: "running", endedAt: null },
      { id: "j3", title: "Failed job", status: "failed", endedAt: hoursFromNow(-1) },
      { id: "j4", title: "Waiting job", status: "needs-you", endedAt: null },
    ],
    commitments: [
      { id: 2, text: "Call plumber", due: "2026-12-16" },
      { id: 1, text: "Send invoice", due: "2026-12-14" },
      { id: 3, text: "Think about goals", due: null },
    ],
  };

  const lines = todayLines(input, now);

  assert.deepEqual(
    lines.map((line) => ({
      rank: line.rank,
      group: line.group,
      key: line.key,
      title: line.title,
      figure: line.figure,
      detail: line.detail,
      overdue: line.overdue ?? false,
      go: line.go,
    })),
    [
      {
        rank: 1,
        group: "yes",
        key: "approval:a1",
        title: "Rent run",
        figure: money(120),
        detail: `By ${clock(new Date(expiresAt))}`,
        overdue: false,
        go: "approval",
      },
      {
        rank: 2,
        group: "stuck",
        key: "stuck-s1",
        title: "Slow job",
        figure: undefined,
        detail: "Running for 45 minutes",
        overdue: false,
        go: "work",
      },
      {
        rank: 3,
        group: "due",
        key: "commitment-1",
        title: "Send invoice",
        figure: undefined,
        detail: "Due the 14th",
        overdue: true,
        go: "work",
      },
      {
        rank: 4,
        group: "due",
        key: "commitment-2",
        title: "Call plumber",
        figure: undefined,
        detail: "Due today",
        overdue: false,
        go: "work",
      },
      {
        rank: 5,
        group: "due",
        key: "commitment-3",
        title: "Think about goals",
        figure: undefined,
        detail: "No due day",
        overdue: false,
        go: "work",
      },
    ],
  );
  assert.equal(lines[0]?.words, `Rent run · ${money(120)} · by ${clock(new Date(expiresAt))}`);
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
    lines.map((line) => [line.key, line.figure]),
    [
      ["approval:a1", money(100)],
      ["approval:a3", money(300)],
      ["approval:a5", money(500)],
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
  assert.equal(lines[0]?.title, "Current request");
  assert.equal(lines[0]?.figure, money(300));
});

test("jobs that are not stuck are left out of Today", () => {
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
      { id: "waiting", title: "Waiting", status: "needs-you", endedAt: null },
      { id: "running", title: "Running", status: "running", endedAt: null },
    ],
  };

  assert.deepEqual(todayLines(input, now), []);
});

test("returns at most max lines and ranks them from one", () => {
  const input: TodayInput = {
    approvals: [
      { id: "a1", jobTitle: "First", amountPence: 100, expiresAt: hoursFromNow(1) },
      { id: "a2", jobTitle: "Second", amountPence: 200, expiresAt: hoursFromNow(2) },
    ],
    jobs: [],
  };

  const lines = todayLines(input, now, 2);

  assert.equal(lines.length, 2);
  assert.deepEqual(lines.map((line) => line.rank), [1, 2]);
  assert.deepEqual(lines.map((line) => line.key), ["approval:a1", "approval:a2"]);
  assert.deepEqual(todayLines(input, now, 0), []);
});

test("lists promises with due dates in order, overdue first", () => {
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
      group: line.group,
      detail: line.detail,
      overdue: line.overdue ?? false,
    })),
    [
      { rank: 1, key: "approval:a1", group: "yes", detail: "By 14:00", overdue: false },
      { rank: 2, key: "commitment-1", group: "due", detail: "Due the 14th", overdue: true },
      { rank: 3, key: "commitment-2", group: "due", detail: "Due today", overdue: false },
      { rank: 4, key: "commitment-3", group: "due", detail: "Due on Saturday the 19th", overdue: false },
      { rank: 5, key: "commitment-4", group: "due", detail: "No due day", overdue: false },
    ],
  );
});

test("ranks a stuck job after approvals and before promises", () => {
  const expiresAt = hoursFromNow(2);
  const input: TodayInput = {
    approvals: [
      { id: "a1", jobTitle: "Rent run", amountPence: 120, expiresAt },
    ],
    stuck: [{ id: "s1", title: "Slow job", minutes: 45 }],
    jobs: [{ id: "j1", title: "Failed job", status: "failed", endedAt: hoursFromNow(-1) }],
    commitments: [{ id: 1, text: "Send invoice", due: "2026-12-14" }],
  };

  const lines = todayLines(input, now);

  assert.deepEqual(
    lines.map((line) => line.key),
    ["approval:a1", "stuck-s1", "commitment-1"],
  );
});

test("a stuck job says how long it has run in words", () => {
  const input: TodayInput = {
    approvals: [],
    jobs: [],
    stuck: [
      { id: "s1", title: "Slow job", minutes: 45 },
      { id: "s2", title: "Very slow job", minutes: 180 },
    ],
  };

  assert.deepEqual(
    todayLines(input, now).map((line) => line.detail),
    ["Running for 45 minutes", "Running for 3 hours"],
  );
});

test("promises that are left out are said when no list of those without a day is there to say it", () => {
  assert.match(promisesLeftOutWords(1), /^One more promise is not shown here, .* It is in its project/);
  assert.match(promisesLeftOutWords(1951), /^1,951 more promises are not shown here, .* They are in their projects/);
});

test("a promise is shown without its own day, which stands beside it, and keeps any other day", () => {
  const due = new Date(2027, 0, 3), said = (text: string): string => withoutDay(text, due);
  for (const end of [" by the 3rd of January 2027", " on 3rd January", ", 3 January 2027.", " before the 3rd of January"]) assert.equal(said(`Launch the site${end}`), "Launch the site", end);
  for (const kept of ["Launch the site by the 4th of January 2027", "Launch the site by the 3rd of January 2028", "The 3rd of January 2027", "Launch version 3", "Ask about the 3rd of January party"]) assert.equal(said(kept), kept);
});
