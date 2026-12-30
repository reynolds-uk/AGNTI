import assert from "node:assert/strict";
import test from "node:test";

import {
  monthlyCostPence,
  runsInMonth,
} from "../src/schedule-cost.ts";

// The days and hours below are those of London, wherever this runs.
process.env.TZ = "Europe/London";

test("daily 06:30 runs 31 times in December 2026", () => {
  const schedule = { kind: "daily", hour: 6, minute: 30 } as const;
  assert.equal(runsInMonth(schedule, 2026, 12), 31);
});

test("weekdays 07:00 runs 23 times in December 2026", () => {
  const schedule = { kind: "weekdays", hour: 7, minute: 0 } as const;
  assert.equal(runsInMonth(schedule, 2026, 12), 23);
});

test("every 2h runs 336 times in February 2027", () => {
  assert.equal(runsInMonth({ kind: "every", hours: 2 }, 2027, 2), 336);
});

test("every 1h runs 743 times in March 2027", () => {
  assert.equal(runsInMonth({ kind: "every", hours: 1 }, 2027, 3), 743);
});

test("a 250p daily schedule costs 7750p in December 2026", () => {
  const schedule = { kind: "daily", hour: 6, minute: 30 } as const;
  assert.equal(monthlyCostPence(schedule, 250, 2026, 12), 7750);
});
