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

test("checkScheduleForm returns a trimmed body and pence", () => {
  assert.deepEqual(checkScheduleForm({
    ...validForm,
    title: "  Read the record  ",
    ask: "  Summarise what changed.  ",
    rule: "  daily 06:30  ",
  }), {
    ok: true,
    body: {
      title: "Read the record",
      lane: "research",
      ask: "Summarise what changed.",
      budgetPence: 250,
      rule: "daily 06:30",
    },
  });
});

test("checkScheduleForm reports every field's error", () => {
  assert.deepEqual(checkScheduleForm({ title: "", lane: "", ask: "", budget: "lots", rule: "sometimes" }), {
    ok: false,
    errors: {
      title: "Give it a short title.",
      lane: "Choose a lane.",
      ask: "Say what the job should do.",
      budget: "Enter an amount from £0 to £50.",
      rule: 'Write a schedule as "daily 06:30", "weekdays 07:00" or "every 2h".',
    },
  });
});

test("checkScheduleForm checks title and ask lengths and the lane", () => {
  const longTitle = checkScheduleForm({ ...validForm, title: "x".repeat(121) });
  assert.equal(longTitle.ok, false);
  if (!longTitle.ok) assert.equal(longTitle.errors.title, "Keep the title under 120 characters.");

  const longAsk = checkScheduleForm({ ...validForm, ask: "x".repeat(4001) });
  assert.equal(longAsk.ok, false);
  if (!longAsk.ok) assert.equal(longAsk.errors.ask, "Say what the job should do.");

  const unknownLane = checkScheduleForm({ ...validForm, lane: "other" });
  assert.equal(unknownLane.ok, false);
  if (!unknownLane.ok) assert.equal(unknownLane.errors.lane, "Choose a lane.");
});

test("checkScheduleForm turns pounds into pence", () => {
  for (const [budget, budgetPence] of [["", 0], ["0", 0], ["0.00", 0], ["2.50", 250], ["2.5", 250], [".50", 50], ["12", 1200]] as const) {
    const result = checkScheduleForm({ ...validForm, budget });
    assert.deepEqual(result, {
      ok: true,
      body: { title: validForm.title, lane: validForm.lane, ask: validForm.ask, budgetPence, rule: validForm.rule },
    });
  }
});

test("checkScheduleForm refuses invalid budgets", () => {
  for (const budget of ["-1", "1.234", "1,000", "one", "NaN", "1e2", "50.01"]) {
    const result = checkScheduleForm({ ...validForm, budget });
    assert.equal(result.ok, false, budget);
    if (!result.ok) assert.equal(result.errors.budget, "Enter an amount from £0 to £50.");
  }
});

test("ruleWords describes each schedule rule", () => {
  assert.equal(ruleWords("daily 06:30"), "Every day at 06:30");
  assert.equal(ruleWords("weekdays 07:00"), "Weekdays at 07:00");
  assert.equal(ruleWords("every 2h"), "Every 2 hours");
  assert.equal(ruleWords("every 1h"), "Every hour");
});

test("scheduleLine describes tomorrow's run in UK time", () => {
  const now = new Date("2025-12-17T12:00:00.000Z");
  assert.equal(scheduleLine({
    rule: "daily 06:30",
    nextRunAt: "2025-12-18T06:30:00.000Z",
    paused: false,
    endedAt: null,
  }, now), "Every day at 06:30 · next Thu 18th, 06:30");
});

test("scheduleLine gives a paused schedule its rule alone", () => {
  const now = new Date("2026-12-17T12:00:00.000Z");
  assert.equal(scheduleLine({
    rule: "weekdays 07:00",
    nextRunAt: "2026-12-18T07:00:00.000Z",
    paused: true,
    endedAt: null,
  }, now), "Weekdays at 07:00");
});

test("scheduleLine describes an ended schedule", () => {
  const now = new Date("2026-12-17T12:00:00.000Z");
  assert.equal(scheduleLine({
    rule: "every 2h",
    nextRunAt: "2026-12-18T08:00:00.000Z",
    paused: false,
    endedAt: "2026-12-17T10:00:00.000Z",
  }, now), "Every 2 hours · ended");
});

test("costLine shows the monthly cost for a daily schedule", () => {
  const now = new Date("2026-12-17T12:00:00.000Z");
  assert.equal(
    costLine("daily 06:30", 250, now),
    "Up to £77.50 in December, if every run spends its budget",
  );
});

test("costLine returns null for a zero budget or a bad rule", () => {
  const now = new Date("2026-12-17T12:00:00.000Z");
  assert.equal(costLine("daily 06:30", 0, now), null);
  assert.equal(costLine("sometimes", 250, now), null);
});

test("checkScheduleForm refuses a title or ask made only of spaces", () => {
  const blanks = ["", "   ", "\t", "\n", "\r\n", "\u00a0", " \t\n\u00a0 "];
  for (const blank of blanks) {
    const titleResult = checkScheduleForm({ ...validForm, title: blank });
    assert.equal(titleResult.ok, false, `title ${JSON.stringify(blank)}`);
    if (!titleResult.ok) assert.equal(titleResult.errors.title, "Give it a short title.");

    const askResult = checkScheduleForm({ ...validForm, ask: blank });
    assert.equal(askResult.ok, false, `ask ${JSON.stringify(blank)}`);
    if (!askResult.ok) assert.equal(askResult.errors.ask, "Say what the job should do.");
  }
});
