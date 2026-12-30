import test from "node:test";
import assert from "node:assert/strict";
import { parseSchedule, nextRun } from "../src/schedule.ts";

// The days and hours below are those of London, wherever this runs.
process.env.TZ = "Europe/London";

const errorMessage =
  'Write a schedule as "daily 06:30", "weekdays 07:00" or "every 2h".';

test("parses each schedule form", () => {
  assert.deepEqual(parseSchedule("daily 06:30"), {
    ok: true,
    schedule: { kind: "daily", hour: 6, minute: 30 },
  });
  assert.deepEqual(parseSchedule("weekdays 07:00"), {
    ok: true,
    schedule: { kind: "weekdays", hour: 7, minute: 0 },
  });
  assert.deepEqual(parseSchedule("every 2h"), {
    ok: true,
    schedule: { kind: "every", hours: 2 },
  });
});

test("parsing is case-insensitive and ignores extra spaces", () => {
  assert.deepEqual(parseSchedule("  DAILY   06:30  "), {
    ok: true,
    schedule: { kind: "daily", hour: 6, minute: 30 },
  });
  assert.deepEqual(parseSchedule("WeekDays 07:00"), {
    ok: true,
    schedule: { kind: "weekdays", hour: 7, minute: 0 },
  });
  assert.deepEqual(parseSchedule("  EVERY   24h "), {
    ok: true,
    schedule: { kind: "every", hours: 24 },
  });
  assert.deepEqual(parseSchedule("every 1h"), {
    ok: true,
    schedule: { kind: "every", hours: 1 },
  });
});

test("bad forms give the words", () => {
  const bad = [
    "",
    "hourly",
    "daily 24:00",
    "daily 06:60",
    "daily 6:30",
    "weekdays 7:00",
    "every 0h",
    "every 25h",
    "every 2",
    "daily",
  ];
  for (const text of bad) {
    assert.deepEqual(parseSchedule(text), {
      ok: false,
      error: errorMessage,
    });
  }
});

test("daily nextRun before and after today's time", () => {
  const schedule = { kind: "daily" as const, hour: 6, minute: 30 };

  assert.equal(
    nextRun(schedule, new Date("2026-01-15T06:00:00.000Z")).toISOString(),
    "2026-01-15T06:30:00.000Z",
  );
  assert.equal(
    nextRun(schedule, new Date("2026-01-15T06:30:00.000Z")).toISOString(),
    "2026-01-16T06:30:00.000Z",
  );
  assert.equal(
    nextRun(schedule, new Date("2026-01-15T06:45:00.000Z")).toISOString(),
    "2026-01-16T06:30:00.000Z",
  );
});

test("weekdays nextRun from a Friday evening gives Monday", () => {
  const schedule = { kind: "weekdays" as const, hour: 7, minute: 0 };

  assert.equal(
    nextRun(schedule, new Date("2026-01-16T18:00:00.000Z")).toISOString(),
    "2026-01-19T07:00:00.000Z",
  );
});

test("every 3h counts from the start of the local day", () => {
  const schedule = { kind: "every" as const, hours: 3 };

  assert.equal(
    nextRun(schedule, new Date("2026-01-15T07:10:00.000Z")).toISOString(),
    "2026-01-15T09:00:00.000Z",
  );
  assert.equal(
    nextRun(schedule, new Date("2026-01-15T09:00:00.000Z")).toISOString(),
    "2026-01-15T12:00:00.000Z",
  );
  assert.equal(
    nextRun(schedule, new Date("2026-01-15T21:30:00.000Z")).toISOString(),
    "2026-01-16T00:00:00.000Z",
  );
});

test("daily nextRun keeps the wall-clock time across the March clock change", () => {
  const schedule = { kind: "daily" as const, hour: 6, minute: 30 };

  assert.equal(
    nextRun(schedule, new Date("2026-03-28T07:00:00.000Z")).toISOString(),
    "2026-03-29T05:30:00.000Z",
  );
});

test("daily nextRun keeps the wall-clock time across the October clock change", () => {
  const schedule = { kind: "daily" as const, hour: 6, minute: 30 };

  assert.equal(
    nextRun(schedule, new Date("2026-10-24T06:00:00.000Z")).toISOString(),
    "2026-10-25T06:30:00.000Z",
  );
});
