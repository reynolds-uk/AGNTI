import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  SCHEDULE_BUSY_WHY,
  SCHEDULE_END_BODY,
  SCHEDULE_END_LABEL,
  SCHEDULE_END_QUESTION,
  SCHEDULE_OFFLINE_WHY,
  SCHEDULE_PAUSE_LABEL,
  SCHEDULE_PAUSED_BADGE,
  SCHEDULE_RESUME_LABEL,
  SCHEDULE_SHEET_NEXT_LABEL,
  SCHEDULE_SHEET_RULE_LABEL,
  SCHEDULE_SHEET_WHAT_LABEL,
  scheduleRow,
  scheduleSheet,
} from "../src/schedule-model.ts";
import type { ScheduleRow } from "../src/schedules-api.ts";

// The days and hours below are those of London, wherever this runs.
process.env.TZ = "Europe/London";

const NOW = new Date("2026-12-20T08:00:00.000Z");

function row(overrides: Partial<ScheduleRow> = {}): ScheduleRow {
  return {
    id: 1,
    title: "Check the timber delivery",
    lane: "build",
    ask: "Read the delivery note and list what changed.",
    budgetPence: 150,
    rule: "weekdays 07:00",
    nextRunAt: "2026-12-21T07:00:00.000Z",
    lastJobId: null,
    paused: false,
    createdAt: "2026-12-18T08:00:00.000Z",
    endedAt: null,
    ...overrides,
  };
}

function source(name: string): string {
  return readFileSync(fileURLToPath(new URL(`../src/${name}.tsx`, import.meta.url)), "utf8");
}

test("the row shows a running schedule with its rule and next start and no paused badge", () => {
  const view = scheduleRow(row(), NOW);
  assert.deepEqual(view, {
    title: "Check the timber delivery",
    line: "Weekdays at 07:00 · next Mon 21st, 07:00",
    paused: false,
    badge: null,
  });
});

test("a paused row's line is its rule alone and the badge says Paused once", () => {
  const view = scheduleRow(row({ paused: true }), NOW);
  assert.equal(view.paused, true);
  assert.equal(view.badge, SCHEDULE_PAUSED_BADGE);
  assert.equal(view.badge, "Paused");
  assert.equal(view.line, "Weekdays at 07:00");
  assert.doesNotMatch(view.line, /paused/i);
});

test("the row does not badge an ended schedule as paused", () => {
  const view = scheduleRow(row({ paused: true, endedAt: "2026-12-19T09:00:00.000Z" }), NOW);
  assert.equal(view.paused, false);
  assert.equal(view.badge, null);
  assert.match(view.line, / · ended$/);
});

test("the sheet shows what it does, its rule and its next start on their own lines", () => {
  const state = scheduleSheet(row(), { online: true, now: NOW });
  assert.equal(state.kind, "ready");
  assert.equal(state.title, "Check the timber delivery");
  assert.deepEqual(state.lines, [
    { label: SCHEDULE_SHEET_WHAT_LABEL, value: "Read the delivery note and list what changed." },
    { label: SCHEDULE_SHEET_RULE_LABEL, value: "Weekdays at 07:00" },
    { label: SCHEDULE_SHEET_NEXT_LABEL, value: "Mon 21st, 07:00" },
  ]);
  assert.equal(state.actionLabel, SCHEDULE_PAUSE_LABEL);
  assert.equal(state.actionLabel, "Pause");
  assert.equal(state.endLabel, SCHEDULE_END_LABEL);
  assert.equal(state.endLabel, "End schedule");
  assert.equal(state.disabled, false);
  assert.equal(state.why, null);
});

test("the sheet of a paused schedule offers Resume and says it is paused next", () => {
  const state = scheduleSheet(row({ paused: true }), { online: true, now: NOW });
  assert.equal(state.kind, "ready");
  assert.equal(state.paused, true);
  assert.equal(state.actionLabel, SCHEDULE_RESUME_LABEL);
  assert.equal(state.actionLabel, "Resume");
  assert.equal(state.lines[2]?.label, SCHEDULE_SHEET_NEXT_LABEL);
  assert.equal(state.lines[2]?.value, "Paused");
  assert.equal(state.disabled, false);
  assert.equal(state.why, null);
});

test("offline disables the sheet's actions with the usual reason", () => {
  const state = scheduleSheet(row(), { online: false, now: NOW });
  assert.equal(state.kind, "offline");
  assert.equal(state.disabled, true);
  assert.equal(state.why, SCHEDULE_OFFLINE_WHY);
  assert.equal(state.why, "You're offline");
  assert.equal(state.actionLabel, "Pause");
  assert.equal(state.endLabel, "End schedule");
});

test("the sheet and row model give plain words for bad shapes and never throw", () => {
  const bad = null as unknown as ScheduleRow;
  const view = scheduleRow(bad, NOW);
  assert.equal(view.title, "");
  assert.equal(view.line, "Rule not known · next time not known");
  assert.equal(view.paused, false);
  assert.equal(view.badge, null);

  const state = scheduleSheet(
    { ...row(), ask: "", rule: "sometimes", nextRunAt: "not a date" } as ScheduleRow,
    { online: true, now: NOW },
  );
  assert.deepEqual(state.lines, [
    { label: "What it does", value: "Not given" },
    { label: "Rule", value: "Rule not known" },
    { label: "Next start", value: "time not known" },
  ]);
  assert.doesNotMatch(JSON.stringify(state), /undefined|NaN|Invalid Date|\[object/);

  const noInput = scheduleSheet(row(), null as unknown as { online: boolean; now: Date });
  assert.equal(noInput.kind, "offline");
  assert.equal(noInput.why, SCHEDULE_OFFLINE_WHY);
});

test("the end question and busy reason keep the same plain words", () => {
  assert.equal(SCHEDULE_END_QUESTION, "End this schedule?");
  assert.equal(SCHEDULE_END_BODY, "It will not run again. It stays in the list of what ran.");
  assert.equal(SCHEDULE_BUSY_WHY, "Wait for the other schedule change to finish.");
  for (const words of [SCHEDULE_END_QUESTION, SCHEDULE_END_BODY, SCHEDULE_BUSY_WHY, SCHEDULE_OFFLINE_WHY]) {
    assert.doesNotMatch(words, /!/);
  }
});

test("a schedule row has no action buttons and the sheet holds Pause, Resume and End schedule", () => {
  const schedules = source("schedules");
  assert.doesNotMatch(schedules, /danger-quiet/);
  assert.match(schedules, /<ScheduleSheet\b/);
  assert.match(schedules, /onClick=\{\(\) => openSchedule\(schedule\)\}/);
  assert.match(schedules, /<ChevronRight\b/);
  assert.match(schedules, /\{badge && <Tag>\{badge\}<\/Tag>\}/);
  assert.doesNotMatch(schedules, /onClick=\{\(\) => \{ void togglePause\(schedule\); \}\}[\s\S]*?Pause/);

  const sheet = source("schedule-sheet");
  assert.match(sheet, /from "\.\/overlays\.tsx"/);
  assert.match(sheet, /<Sheet\b/);
  assert.match(sheet, /state\.actionLabel/);
  assert.match(sheet, /state\.endLabel/);
  assert.match(sheet, /look="danger-quiet"/);
  assert.doesNotMatch(sheet, /look="danger"/);
  assert.doesNotMatch(sheet, /wide look="danger-quiet"/);
  assert.match(sheet, /SCHEDULE_BUSY_WHY/);
});
