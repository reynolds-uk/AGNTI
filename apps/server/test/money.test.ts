import { test } from "node:test";
import assert from "node:assert/strict";
import { available, canReserve, monthKey, settle } from "../src/jobs/money.ts";

test("monthKey is the UTC year and month", () => {
  assert.equal(monthKey(new Date("2026-12-16T09:00:00Z")), "2026-12");
  assert.equal(monthKey(new Date("2026-01-01T00:00:00Z")), "2026-01");
});

test("monthKey at a month's last second in UTC", () => {
  assert.equal(monthKey(new Date("2026-12-31T23:59:59.999Z")), "2026-12");
  assert.equal(monthKey(new Date("2027-01-01T00:00:00.000Z")), "2027-01");
});

test("available is the ceiling less reserved and spent, never below 0", () => {
  assert.equal(available(10_000, 3_000, 2_000), 5_000);
  assert.equal(available(10_000, 0, 0), 10_000);
  assert.equal(available(0, 0, 0), 0);
  assert.equal(available(500, 600, 0), 0);
  assert.equal(available(500, 300, 300), 0);
});

test("canReserve says yes at the ceiling and one penny over", () => {
  assert.deepEqual(canReserve(10_000, 3_000, 2_000, 5_000), { ok: true });
  assert.deepEqual(canReserve(10_000, 3_000, 2_000, 5_001), { ok: false, short: 1 });
  assert.deepEqual(canReserve(0, 0, 0, 0), { ok: true });
  assert.deepEqual(canReserve(0, 0, 0, 1), { ok: false, short: 1 });
  assert.deepEqual(canReserve(500, 600, 0, 1), { ok: false, short: 1 });
});

test("settle releases the hold, adds the actual spend and flags going over the hold", () => {
  assert.deepEqual(settle(5_000, 1_000, 800), { reserved: 4_000, spentAdd: 800, over: false });
  assert.deepEqual(settle(5_000, 1_000, 1_000), { reserved: 4_000, spentAdd: 1_000, over: false });
  assert.deepEqual(settle(5_000, 1_000, 1_001), { reserved: 4_000, spentAdd: 1_001, over: true });
  assert.deepEqual(settle(0, 0, 0), { reserved: 0, spentAdd: 0, over: false });
});

test("a negative or fractional input throws", () => {
  assert.throws(() => available(-1, 0, 0), TypeError);
  assert.throws(() => available(1.5, 0, 0), TypeError);
  assert.throws(() => available(0, -1, 0), TypeError);
  assert.throws(() => available(0, 0, 0.5), TypeError);
  assert.throws(() => canReserve(-1, 0, 0, 0), TypeError);
  assert.throws(() => canReserve(100, 0, 0, 0.5), TypeError);
  assert.throws(() => canReserve(100, 0, 0, -1), TypeError);
  assert.throws(() => settle(-1, 0, 0), TypeError);
  assert.throws(() => settle(0, -1, 0), TypeError);
  assert.throws(() => settle(0, 0, 0.5), TypeError);
  assert.throws(() => available(Number.NaN, 0, 0), TypeError);
  assert.throws(() => available(Number.POSITIVE_INFINITY, 0, 0), TypeError);
});
