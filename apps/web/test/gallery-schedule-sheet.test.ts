import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { NOW, states } from "../src/gallery/schedule-sheet-data.ts";
import { scheduleSheet } from "../src/schedule-model.ts";

// The days and hours below are those of London, wherever this runs.
process.env.TZ = "Europe/London";

type GalleryState = (typeof states)[number];

const STATE_NAMES = [
  "Running",
  "Paused",
  "Never run",
  "Last run failed",
  "Long name and ask",
  "Pause in progress",
  "Refused",
  "Offline",
];

function stateNamed(name: string): GalleryState {
  const found = states.find((state) => state.state === name);
  if (!found) throw new Error(`missing schedule sheet gallery state: ${name}`);
  return found;
}

test("the schedule sheet gallery lists its eight named states with one lead and a plain note each", () => {
  assert.equal(states.every((state) => state.surface === "A schedule's sheet"), true);
  assert.deepEqual(states.map((state) => state.state), STATE_NAMES);
  assert.equal(new Set(states.map((state) => state.state)).size, states.length);

  const leads = states.filter((state) => state.lead === true);
  assert.equal(leads.length, 1);
  assert.equal(leads[0]?.state, "Running");

  for (const state of states) {
    assert.equal(typeof state.note, "string", state.state);
    assert.match(state.note, /^[A-Z].*\.$/, state.state);
    assert.doesNotMatch(state.note, /!/, state.state);
    assert.doesNotMatch(state.note, /\n/, state.state);
    assert.deepEqual(state.replies, {}, state.state);
    assert.equal(state.now.getTime(), NOW.getTime(), state.state);
  }
});

test("no state depends on the clock and the fixed made-up time is passed in", () => {
  const data = readFileSync(
    fileURLToPath(new URL("../src/gallery/schedule-sheet-data.ts", import.meta.url)),
    "utf8",
  );
  assert.doesNotMatch(data, /new Date\(\s*\)/);
  assert.equal(NOW.toISOString(), "2026-12-20T08:00:00.000Z");
});

test("each state's data is what its name says", () => {
  const running = stateNamed("Running");
  assert.equal(running.online, true);
  assert.equal(running.schedule.paused, false);
  assert.equal(running.schedule.endedAt, null);
  assert.equal(running.busy, null);
  assert.equal(running.actionError, null);
  assert.equal(running.lastRun, null);
  assert.ok(Date.parse(running.schedule.nextRunAt) > running.now.getTime());
  const runningSheet = scheduleSheet(running.schedule, { online: running.online, now: running.now });
  assert.equal(runningSheet.kind, "ready");
  assert.equal(runningSheet.actionLabel, "Pause");
  assert.equal(runningSheet.disabled, false);
  assert.equal(runningSheet.lines[2]?.value, "Mon 21st, 07:00");

  const paused = stateNamed("Paused");
  assert.equal(paused.schedule.paused, true);
  const pausedSheet = scheduleSheet(paused.schedule, { online: paused.online, now: paused.now });
  assert.equal(pausedSheet.actionLabel, "Resume");
  assert.equal(pausedSheet.lines[2]?.value, "Paused");

  const neverRun = stateNamed("Never run");
  assert.equal(neverRun.schedule.lastJobId, null);
  assert.equal(neverRun.lastRun, "Not run yet");
  const neverRunSheet = scheduleSheet(neverRun.schedule, { online: neverRun.online, now: neverRun.now });
  assert.equal(neverRunSheet.actionLabel, "Pause");
  assert.match(neverRunSheet.lines[2]?.value ?? "", /21st/);

  const failed = stateNamed("Last run failed");
  assert.notEqual(failed.schedule.lastJobId, null);
  assert.equal(failed.lastRun, "Failed");
  assert.notEqual(failed.lastRun, neverRun.lastRun);

  const long = stateNamed("Long name and ask");
  assert.ok(long.schedule.title.length > 80, "long title");
  assert.ok(long.schedule.title.length <= 120, "valid title");
  assert.ok(long.schedule.ask.length > 200, "long ask");
  assert.ok(long.schedule.ask.length <= 4000, "valid ask");
  assert.equal(long.schedule.paused, false);
  assert.equal(long.lastRun, null);

  const pausing = stateNamed("Pause in progress");
  assert.equal(pausing.busy, `${pausing.schedule.id}-pause`);
  assert.equal(pausing.online, true);
  assert.equal(pausing.actionError, null);
  assert.equal(pausing.lastRun, null);

  const refused = stateNamed("Refused");
  assert.equal(refused.busy, null);
  assert.equal(refused.online, true);
  assert.equal(typeof refused.actionError, "string");
  assert.ok((refused.actionError ?? "").trim().length > 0);
  assert.match(refused.actionError ?? "", /could not be paused/);

  const offline = stateNamed("Offline");
  assert.equal(offline.online, false);
  assert.equal(offline.busy, null);
  assert.equal(offline.actionError, null);
  const offlineSheet = scheduleSheet(offline.schedule, { online: offline.online, now: offline.now });
  assert.equal(offlineSheet.kind, "offline");
  assert.equal(offlineSheet.disabled, true);
  assert.equal(offlineSheet.why, "You're offline");
  assert.equal(offlineSheet.actionLabel, "Pause");
  assert.equal(offlineSheet.endLabel, "End schedule");
});

test("no two states are the same", () => {
  const pictures = states.map((state) => JSON.stringify({
    schedule: state.schedule,
    online: state.online,
    busy: state.busy,
    actionError: state.actionError,
    lastRun: state.lastRun,
    now: state.now.toISOString(),
  }));
  assert.equal(new Set(pictures).size, states.length);
});

test("the entries draw the real schedule sheet from the made-up data", () => {
  const entries = readFileSync(
    fileURLToPath(new URL("../src/gallery/schedule-sheet-entries.tsx", import.meta.url)),
    "utf8",
  );
  assert.match(entries, /from "\.\.\/schedule-sheet\.tsx"/);
  assert.match(entries, /<ScheduleSheet\b/);
  assert.match(entries, /schedule=\{state\.schedule\}/);
  assert.match(entries, /online=\{state\.online\}/);
  assert.match(entries, /busy=\{state\.busy\}/);
  assert.match(entries, /actionError=\{state\.actionError\}/);
  assert.match(entries, /lastRun=\{state\.lastRun\}/);
  assert.match(entries, /now=\{state\.now\}/);
  assert.match(entries, /onClose=\{/);
  assert.match(entries, /onTogglePause=\{/);
  assert.match(entries, /onEnd=\{/);
  assert.doesNotMatch(entries, /new Date\(/);
});

test("the schedule sheet takes one optional last run line that changes nothing when left out", () => {
  const component = readFileSync(
    fileURLToPath(new URL("../src/schedule-sheet.tsx", import.meta.url)),
    "utf8",
  );
  assert.match(component, /lastRun\?: string \| null/);
  assert.match(component, /\{lastRun && \(/);
  assert.match(component, /\{lastRun\}/);
  assert.match(component, /Last run/);
  assert.match(component, /state\.lines\.map/);
  assert.match(component, /from "\.\/schedule-model\.ts"/);
});
