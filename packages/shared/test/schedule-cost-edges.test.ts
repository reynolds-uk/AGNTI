import assert from "node:assert/strict";
import test from "node:test";

import {
  monthlyCostPence,
  runsInMonth,
} from "../src/schedule-cost.ts";

const daily = { kind: "daily", hour: 6, minute: 30 } as const;

test("month 0 is rejected with a RangeError", () => {
  assert.throws(
    () => runsInMonth(daily, 2026, 0),
    { name: "RangeError", message: "month must be between 1 and 12" },
  );
});

test("month 13 is rejected with a RangeError", () => {
  assert.throws(
    () => runsInMonth(daily, 2026, 13),
    { name: "RangeError", message: "month must be between 1 and 12" },
  );
});

test("month -1 is rejected with a RangeError", () => {
  assert.throws(
    () => runsInMonth(daily, 2026, -1),
    { name: "RangeError", message: "month must be between 1 and 12" },
  );
});

test("a fractional month is rejected with a RangeError", () => {
  assert.throws(
    () => runsInMonth(daily, 2026, 1.5),
    { name: "RangeError", message: "month must be between 1 and 12" },
  );
});

test("a NaN month is rejected with a RangeError", () => {
  assert.throws(
    () => runsInMonth(daily, 2026, Number.NaN),
    { name: "RangeError", message: "month must be between 1 and 12" },
  );
});

test("month 12 is accepted at the upper boundary", () => {
  assert.equal(runsInMonth(daily, 2026, 12), 31);
});

test("daily runs 29 times in leap February 2028", () => {
  assert.equal(runsInMonth(daily, 2028, 2), 29);
});

test("daily runs 28 times in February 2027", () => {
  assert.equal(runsInMonth(daily, 2027, 2), 28);
});

test("a zero budget costs 0 pence", () => {
  assert.equal(monthlyCostPence(daily, 0, 2026, 12), 0);
});

test("a negative budget gives a negative cost", () => {
  assert.equal(monthlyCostPence(daily, -250, 2026, 12), -7750);
});

test("a fractional budget is multiplied without rounding", () => {
  assert.equal(monthlyCostPence(daily, 2.5, 2026, 12), 77.5);
});

test("month validation happens before the schedule is read", () => {
  assert.throws(
    () => runsInMonth(null as never, 2026, 0),
    { name: "RangeError", message: "month must be between 1 and 12" },
  );
});

test("an unknown time zone is rejected with a RangeError", () => {
  assert.throws(
    () => runsInMonth(daily, 2026, 12, "Not/AZone"),
    { name: "RangeError" },
  );
});

test("a schedule with missing fields has no matching run", () => {
  assert.throws(
    () => runsInMonth({} as never, 2026, 12),
    { name: "Error", message: "No matching run found" },
  );
});

test("every with 0 hours is rejected with a RangeError", () => {
  assert.throws(
    () => runsInMonth({ kind: "every", hours: 0 }, 2026, 12),
    { name: "RangeError", message: "every hours must be at least 1" },
  );
});

test("every with negative hours is rejected with a RangeError", () => {
  assert.throws(
    () => runsInMonth({ kind: "every", hours: -1 }, 2026, 12),
    { name: "RangeError", message: "every hours must be at least 1" },
  );
});

test("the same call twice gives the same answer", () => {
  const first = monthlyCostPence(daily, 250, 2026, 12);
  const second = monthlyCostPence(daily, 250, 2026, 12);
  assert.equal(second, first);
});
