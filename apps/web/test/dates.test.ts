import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ordinal,
  clock,
  dayMonth,
  longDay,
  when,
  shortDay,
  recentDay,
  duration,
  money,
} from "../src/dates.ts";

test("ordinal adds the right ending", () => {
  assert.equal(ordinal(1), "1st");
  assert.equal(ordinal(2), "2nd");
  assert.equal(ordinal(3), "3rd");
  assert.equal(ordinal(4), "4th");
  assert.equal(ordinal(11), "11th");
  assert.equal(ordinal(12), "12th");
  assert.equal(ordinal(13), "13th");
  assert.equal(ordinal(21), "21st");
  assert.equal(ordinal(22), "22nd");
  assert.equal(ordinal(23), "23rd");
  assert.equal(ordinal(31), "31st");
});

test("clock formats hours and minutes with two digits", () => {
  assert.equal(clock(new Date(2026, 11, 15, 9, 5)), "09:05");
  assert.equal(clock(new Date(2026, 11, 15, 14, 32)), "14:32");
  assert.equal(clock(new Date(2026, 11, 15, 0, 0)), "00:00");
});

test("dayMonth writes the ordinal and month", () => {
  assert.equal(dayMonth(new Date(2026, 11, 15, 14, 32)), "15th December");
  assert.equal(dayMonth(new Date(2026, 0, 1, 0, 0)), "1st January");
});

test("longDay writes the weekday before the date", () => {
  assert.equal(longDay(new Date(2026, 11, 15, 14, 32)), "Tuesday 15th December");
  assert.equal(longDay(new Date(2026, 0, 1, 0, 0)), "Thursday 1st January");
});

test("when writes the date and time together", () => {
  assert.equal(when(new Date(2026, 11, 15, 14, 32)), "15th December, 14:32");
});

test("shortDay names today and yesterday in this month", () => {
  const now = new Date(2026, 11, 16, 12, 0);
  assert.equal(shortDay(new Date(2026, 11, 16, 9, 0), now), "the 16th");
  assert.equal(shortDay(new Date(2026, 11, 15, 9, 0), now), "the 15th");
  assert.equal(shortDay(new Date(2026, 10, 12, 9, 0), now), "12th November");
});

test("recentDay names today, yesterday, this month, another month and another year", () => {
  const now = new Date(2026, 11, 16, 12, 0);
  assert.equal(recentDay(new Date(2026, 11, 16, 0, 5), now), "today");
  assert.equal(recentDay(new Date(2026, 11, 15, 23, 59), now), "yesterday");
  assert.equal(recentDay(new Date(2026, 11, 5, 9, 0), now), "the 5th");
  assert.equal(recentDay(new Date(2026, 10, 5, 9, 0), now), "5th November");
  assert.equal(recentDay(new Date(2025, 10, 5, 9, 0), now), "5th November 2025");
});

test("recentDay names yesterday across the new year and gives nothing for a bad date", () => {
  const now = new Date(2026, 0, 1, 8, 0);
  assert.equal(recentDay(new Date(2025, 11, 31, 23, 0), now), "yesterday");
  assert.equal(recentDay(new Date("not a date"), now), "");
});

test("duration writes seconds, minutes and hours", () => {
  assert.equal(duration(12 * 1000), "12s");
  assert.equal(duration(4 * 60 * 1000 + 12 * 1000), "4m 12s");
  assert.equal(duration(60 * 60 * 1000 + 3 * 60 * 1000), "1h 03m");
});

test("money writes whole pence as pounds", () => {
  assert.equal(money(0), "£0.00");
  assert.equal(money(5), "£0.05");
  assert.equal(money(99), "£0.99");
  assert.equal(money(100), "£1.00");
  assert.equal(money(1234), "£12.34");
  assert.equal(money(100000), "£1000.00");
});
