import assert from "node:assert/strict";
import test from "node:test";

import { dueDate } from "../src/due.ts";

const tz = "Europe/London";

test("by the 31st in a 30-day month returns null", () => {
  const now = new Date("2026-11-15T12:00:00Z");
  assert.equal(dueDate("by the 31st", now, tz), null);
});

// It was read as two weeks away.
test("next Friday said on a Friday", () => {
  const now = new Date("2026-07-03T12:00:00Z");
  assert.equal(dueDate("next Friday", now, tz), "2026-07-10");
});

test("on Friday said on a Friday", () => {
  const now = new Date("2026-07-03T12:00:00Z");
  assert.equal(dueDate("on Friday", now, tz), "2026-07-10");
});

test("29th February in 2027 resolves to the next leap year", () => {
  const now = new Date("2027-01-15T12:00:00Z");
  assert.equal(dueDate("by 29th February", now, tz), "2028-02-29");
});

test("tomorrow said at 23:30 UK time on 31st December 2026", () => {
  const now = new Date("2026-12-31T23:30:00Z");
  assert.equal(dueDate("tomorrow", now, tz), "2027-01-01");
});

test("today near midnight UTC in British Summer Time", () => {
  const now = new Date("2027-06-30T23:30:00Z");
  assert.equal(dueDate("today", now, tz), "2027-07-01");
});

test("capital letters By FRIDAY", () => {
  const now = new Date("2026-07-01T12:00:00Z");
  assert.equal(dueDate("By FRIDAY", now, tz), "2026-07-03");
});

test("5 November with no ordinal", () => {
  const now = new Date("2026-07-01T12:00:00Z");
  assert.equal(dueDate("by 5 November", now, tz), "2026-11-05");
});
