import test from "node:test";
import assert from "node:assert/strict";
import { parseSchedule, nextRun } from "../src/schedule.ts";

// The days and hours below are those of London, wherever this runs.
process.env.TZ = "Europe/London";

function run(text: string, after: string): string {
  const parsed = parseSchedule(text);
  assert.equal(parsed.ok, true);
  if (!parsed.ok) throw new Error(parsed.error);
  return nextRun(parsed.schedule, new Date(after)).toISOString();
}

test("daily 06:30 after the last day of 2026 gives New Year's Day", () => {
  assert.equal(
    run("daily 06:30", "2026-12-31T07:00:00.000Z"),
    "2027-01-01T06:30:00.000Z",
  );
});

test("daily 06:30 after the 28th of February 2028 gives the leap day", () => {
  assert.equal(
    run("daily 06:30", "2028-02-28T12:00:00.000Z"),
    "2028-02-29T06:30:00.000Z",
  );
});

test("weekdays 07:00 after New Year's Day 2027 gives the following Monday", () => {
  assert.equal(
    run("weekdays 07:00", "2027-01-01T08:00:00.000Z"),
    "2027-01-04T07:00:00.000Z",
  );
});

test("every 3h after the last evening of 2026 gives midnight on New Year's Day", () => {
  assert.equal(
    run("every 3h", "2026-12-31T22:30:00.000Z"),
    "2027-01-01T00:00:00.000Z",
  );
});

test("daily 23:59 stays on the same day at the year's end", () => {
  assert.equal(
    run("daily 23:59", "2026-12-31T23:58:00.000Z"),
    "2026-12-31T23:59:00.000Z",
  );
});
