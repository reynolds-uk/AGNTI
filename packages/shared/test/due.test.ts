import { test } from "node:test";
import assert from "node:assert/strict";
import { dueDate } from "../src/due.ts";

// Wednesday 7 January 2026, on this computer's clock.
const now = new Date("2026-01-07T12:00:00");

test("today, tonight and tomorrow", () => {
  assert.equal(dueDate("today", now), "2026-01-07");
  assert.equal(dueDate("tonight", now), "2026-01-07");
  assert.equal(dueDate("tomorrow", now), "2026-01-08");
});

test("weekdays with by, on, this and next", () => {
  assert.equal(dueDate("Send the quote by Friday", now), "2026-01-09");
  assert.equal(dueDate("Call on monday", now), "2026-01-12");
  assert.equal(dueDate("by friday", now), dueDate("this friday", now));
  assert.equal(dueDate("this friday", now), "2026-01-09");
  assert.equal(dueDate("next friday", now), "2026-01-16");
  assert.equal(dueDate("NEXT FRIDAY", now), "2026-01-16");
});

// "Next monday" said on a Wednesday was read as the Monday after the coming one, twelve days away.
test("next is the week that starts on Monday", () => {
  assert.equal(dueDate("on monday", now), "2026-01-12");
  assert.equal(dueDate("next monday", now), "2026-01-12");
});

test("day of the month", () => {
  assert.equal(dueDate("by the 15th", now), "2026-01-15");
  assert.equal(dueDate("on the 21st", now), "2026-01-21");
  assert.equal(dueDate("on the 7th", now), "2026-01-07");
});

test("a past day of the month rolls to next month", () => {
  assert.equal(dueDate("by the 5th", now), "2026-02-05");
  assert.equal(dueDate("ON THE 1ST", now), "2026-02-01");
});

test("day and month dates", () => {
  assert.equal(dueDate("by 5th December", now), "2026-12-05");
  assert.equal(dueDate("on 21 December", now), "2026-12-21");
  assert.equal(dueDate("by December 5", now), "2026-12-05");
  assert.equal(dueDate("by december 5th", now), "2026-12-05");
});

test("a date that went by a week ago or less is late, and an older one rolls to next year", () => {
  assert.equal(dueDate("by 5th January", now), "2026-01-05");
  assert.equal(dueDate("on January 5", now), "2026-01-05");
  assert.equal(dueDate("by 31st December", now), "2025-12-31");
  assert.equal(dueDate("by 30th December", now), "2026-12-30");
});

test("no date gives null", () => {
  assert.equal(dueDate("send the quote soon", now), null);
  assert.equal(dueDate("", now), null);
});

test("words inside other words do not count", () => {
  assert.equal(dueDate("todayish", now), null);
  assert.equal(dueDate("tomorrowland", now), null);
  assert.equal(dueDate("tonight's", now), "2026-01-07");
});

test("the first match wins", () => {
  assert.equal(dueDate("tomorrow or today", now), "2026-01-08");
  assert.equal(dueDate("today not tomorrow", now), "2026-01-07");
  assert.equal(dueDate("by friday or on monday", now), "2026-01-09");
  assert.equal(dueDate("by friday then tomorrow", now), "2026-01-09");
  assert.equal(dueDate("tomorrow then by friday", now), "2026-01-08");
});
