import test from "node:test";
import assert from "node:assert/strict";

import { checkScheduleForm, costLine, ruleWords, scheduleLine } from "../src/schedule-model.ts";

// The days and hours below are those of London, wherever this runs.
process.env.TZ = "Europe/London";

const validForm = {
  title: "Read the record",
  lane: "research",
  ask: "Summarise what changed.",
  budget: "2.50",
  rule: "daily 06:30",
};

const scheduleError = 'Write a schedule as "daily 06:30", "weekdays 07:00" or "every 2h".';

test("checkScheduleForm accepts a title of exactly 120 characters and an ask of exactly 4000", () => {
  const result = checkScheduleForm({
    ...validForm,
    title: "x".repeat(120),
    ask: "y".repeat(4000),
  });
  assert.equal(result.ok, true);
});

test("checkScheduleForm counts title length in UTF-16 code units for emoji", () => {
  const atLimit = checkScheduleForm({ ...validForm, title: "😀".repeat(60) });
  const overLimit = checkScheduleForm({ ...validForm, title: "😀".repeat(61) });
  assert.equal(atLimit.ok, true);
  assert.equal(overLimit.ok, false);
  if (!overLimit.ok) assert.equal(overLimit.errors.title, "Keep the title under 120 characters.");
});

test("checkScheduleForm accepts the exact maximum budget and nearby pence", () => {
  for (const [budget, budgetPence] of [["50", 5000], ["50.00", 5000], ["49.99", 4999], [".01", 1], ["0.1", 10]] as const) {
    const result = checkScheduleForm({ ...validForm, budget });
    assert.equal(result.ok, true, budget);
    if (result.ok) assert.equal(result.body.budgetPence, budgetPence, budget);
  }
});

test("checkScheduleForm trims surrounding spaces from the budget", () => {
  const result = checkScheduleForm({ ...validForm, budget: "  2.50  " });
  assert.equal(result.ok, true);
  if (result.ok) assert.equal(result.body.budgetPence, 250);
});

test("checkScheduleForm trims the build lane and returns the trimmed rule", () => {
  const result = checkScheduleForm({
    ...validForm,
    lane: " build ",
    rule: "  weekdays 07:00  ",
  });
  assert.deepEqual(result, {
    ok: true,
    body: {
      title: validForm.title,
      lane: "build",
      ask: validForm.ask,
      budgetPence: 250,
      rule: "weekdays 07:00",
    },
  });
});

test("checkScheduleForm treats whitespace-only text as empty", () => {
  const result = checkScheduleForm({
    ...validForm,
    title: "   ",
    lane: " ",
    ask: "\t\n",
    rule: "  ",
  });
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.errors.title, "Give it a short title.");
    assert.equal(result.errors.lane, "Choose a lane.");
    assert.equal(result.errors.ask, "Say what the job should do.");
    assert.equal(result.errors.rule, scheduleError);
  }
});

test("checkScheduleForm keeps spaces, quotes, emoji and non-English letters inside text", () => {
  const result = checkScheduleForm({
    ...validForm,
    title: '  "Café ☕" — 日本語  ',
    ask: "  Keep  two  spaces\nand “quotes” — naïve résumé.  ",
  });
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.body.title, '"Café ☕" — 日本語');
    assert.equal(result.body.ask, "Keep  two  spaces\nand “quotes” — naïve résumé.");
  }
});

test("checkScheduleForm rejects a very long budget string without crashing", () => {
  const result = checkScheduleForm({ ...validForm, budget: "9".repeat(100000) });
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.errors.budget, "Enter an amount from £0 to £50.");
});

test("checkScheduleForm rejects null, missing, numeric and array inputs with a TypeError", () => {
  type Form = Parameters<typeof checkScheduleForm>[0];
  assert.throws(() => checkScheduleForm({ ...validForm, title: null as unknown as string }), TypeError);
  assert.throws(() => checkScheduleForm({ ...validForm, ask: undefined as unknown as string }), TypeError);
  assert.throws(() => checkScheduleForm({ ...validForm, budget: 250 as unknown as string }), TypeError);
  assert.throws(() => checkScheduleForm(null as unknown as Form), TypeError);
  assert.throws(() => checkScheduleForm([] as unknown as Form), TypeError);
});

test("ruleWords normalises whitespace and ignores letter case", () => {
  assert.equal(ruleWords(" DAILY 06:30 "), "Every day at 06:30");
  assert.equal(ruleWords("Weekdays   23:59"), "Weekdays at 23:59");
  assert.equal(ruleWords("every 12H"), "Every 12 hours");
});

test("ruleWords pads single clock digits from the two-digit schedule", () => {
  assert.equal(ruleWords("daily 00:05"), "Every day at 00:05");
  assert.equal(ruleWords("weekdays 09:00"), "Weekdays at 09:00");
});

test("ruleWords handles the every-hours boundaries", () => {
  assert.equal(ruleWords("every 1h"), "Every hour");
  assert.equal(ruleWords("every 01h"), "Every hour");
  assert.equal(ruleWords("every 24h"), "Every 24 hours");
});

test("ruleWords rejects out-of-range hours and minutes", () => {
  for (const rule of ["daily 24:00", "daily 23:60", "weekdays 24:00", "weekdays 07:60", "every 0h", "every 25h"]) {
    assert.throws(() => ruleWords(rule), { message: scheduleError }, rule);
  }
});

test("ruleWords rejects malformed schedule spellings", () => {
  for (const rule of ["daily 6:30", "daily 06:3", "weekdays 7:00", "every 024h", "every 2", "sometimes"]) {
    assert.throws(() => ruleWords(rule), { message: scheduleError }, rule);
  }
});

test("scheduleLine formats London summer time and ordinal days", () => {
  const now = new Date("2026-06-30T12:00:00.000Z");
  assert.equal(scheduleLine({
    rule: "daily 06:30",
    nextRunAt: "2026-07-01T05:30:00.000Z",
    paused: false,
    endedAt: null,
  }, now), "Every day at 06:30 · next Wed 1st, 06:30");
  assert.equal(scheduleLine({
    rule: "daily 06:30",
    nextRunAt: "2026-12-18T00:00:00.000Z",
    paused: false,
    endedAt: null,
  }, now), "Every day at 06:30 · next Fri 18th, 00:00");
  assert.equal(scheduleLine({
    rule: "daily 06:30",
    nextRunAt: "2026-12-21T06:30:00.000Z",
    paused: false,
    endedAt: null,
  }, now), "Every day at 06:30 · next Mon 21st, 06:30");
});

test("scheduleLine gives ended priority over paused and ignores nextRunAt for both", () => {
  const now = new Date("2026-12-17T12:00:00.000Z");
  assert.equal(scheduleLine({
    rule: "every 2h",
    nextRunAt: "not a date",
    paused: true,
    endedAt: "2026-12-17T10:00:00.000Z",
  }, now), "Every 2 hours · ended");
  assert.equal(scheduleLine({
    rule: "every 2h",
    nextRunAt: "not a date",
    paused: true,
    endedAt: null,
  }, now), "Every 2 hours");
});

test("scheduleLine gives the same answer twice regardless of now", () => {
  const schedule = {
    rule: "weekdays 07:00",
    nextRunAt: "2026-12-18T07:00:00.000Z",
    paused: false,
    endedAt: null,
  };
  const first = scheduleLine(schedule, new Date("2026-12-17T12:00:00.000Z"));
  const second = scheduleLine(schedule, new Date("2030-01-01T00:00:00.000Z"));
  assert.equal(first, second);
});

test("costLine returns null for negative, NaN and infinite budgets", () => {
  const now = new Date("2026-12-17T12:00:00.000Z");
  for (const budgetPence of [-1, -250, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
    assert.equal(costLine("daily 06:30", budgetPence, now), null, String(budgetPence));
  }
});

test("costLine returns null for a schedule with out-of-range time", () => {
  const now = new Date("2026-12-17T12:00:00.000Z");
  assert.equal(costLine("daily 24:00", 250, now), null);
});

test("costLine uses the London month at a UTC month boundary", () => {
  const now = new Date("2026-06-30T23:30:00.000Z");
  assert.equal(
    costLine("daily 06:30", 250, now),
    "Up to £77.50 in July, if every run spends its budget",
  );
});

test("costLine shows weekdays and hourly schedules and is repeatable", () => {
  const now = new Date("2026-12-17T12:00:00.000Z");
  assert.equal(
    costLine("weekdays 07:00", 250, now),
    "Up to £57.50 in December, if every run spends its budget",
  );
  const hourly = costLine("every 2h", 1, now);
  assert.equal(hourly, "Up to £3.72 in December, if every run spends its budget");
  assert.equal(costLine("every 2h", 1, now), hourly);
});
