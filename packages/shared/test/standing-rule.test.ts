import { test } from "node:test";
import assert from "node:assert/strict";
import { nextTime, readRule, ruleWords } from "../src/standing-rule.ts";
import type { StandingRule } from "../src/standing-rule.ts";

const rule = (every: StandingRule["every"], day: number | null, hour = 7, minute = 0): StandingRule => ({ every, day, hour, minute });
const local = (y: number, m: number, d: number, h = 0, min = 0): Date => new Date(y, m - 1, d, h, min);

test("the next time is the first one after now, on the computer's own clock", () => {
  const tuesday = local(2026, 12, 29, 16, 30);
  assert.deepEqual(nextTime(rule("day", null), tuesday), local(2026, 12, 30, 7));
  assert.deepEqual(nextTime(rule("day", null, 18), tuesday), local(2026, 12, 29, 18));
  assert.deepEqual(nextTime(rule("weekday", null), local(2027, 1, 1, 9)), local(2027, 1, 4, 7));
  assert.deepEqual(nextTime(rule("week", 1), tuesday), local(2027, 1, 4, 7));
  assert.deepEqual(nextTime(rule("week", 2, 16, 30), tuesday), local(2027, 1, 5, 16, 30), "the very minute is not after itself");
  assert.deepEqual(nextTime(rule("month", 28), local(2027, 1, 28, 8)), local(2027, 2, 28, 7));
  assert.deepEqual(nextTime(rule("month", 1), tuesday), local(2027, 1, 1, 7));
});

test("a rule is read whole or refused in plain words", () => {
  assert.deepEqual(readRule({ every: "week", day: 1, hour: 7, minute: 5 }), rule("week", 1, 7, 5));
  assert.deepEqual(readRule({ every: "day", day: 4, hour: 0, minute: 0 }), rule("day", null, 0, 0));
  for (const bad of [{}, { every: "hour", hour: 1, minute: 0 }, { every: "day", hour: 24, minute: 0 }, { every: "day", hour: 1.5, minute: 0 }, { every: "week", hour: 7, minute: 0 }, { every: "month", day: 29, hour: 7, minute: 0 }]) assert.equal(typeof readRule(bad), "string");
});

test("a rule is said as a person would", () => {
  assert.deepEqual([rule("day", null), rule("weekday", null, 18, 5), rule("week", 1), rule("month", 1), rule("month", 22), rule("month", 13)].map(ruleWords),
    ["Every day at 07:00", "Every weekday at 18:05", "Every Monday at 07:00", "On the 1st of each month at 07:00", "On the 22nd of each month at 07:00", "On the 13th of each month at 07:00"]);
});
