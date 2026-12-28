// Edge cases for how the factory screen writes the freshness of its copied-in status file.
import test from "node:test";
import assert from "node:assert/strict";
import {
  FACTORY_PROBLEM_CHECK,
  factoryDisplay,
  factoryView,
  freshness,
} from "../src/factory-model.ts";
import type { FactoryStatus } from "../src/factory-model.ts";

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const UPDATED = "2026-12-18T19:30:00Z";
const UNKNOWN = { words: "Updated time unknown", warning: true };

function at(offsetMs: number): Date {
  return new Date(Date.parse(UPDATED) + offsetMs);
}

function status(overrides: Partial<FactoryStatus> = {}): FactoryStatus {
  return {
    updatedAt: UPDATED,
    loop: "running",
    today: { passed: 0, failed: 0 },
    tasks: [],
    ...overrides,
  };
}

test("empty or blank update times are unknown with the warning", () => {
  for (const value of ["", "   ", "\t\n", null, undefined]) {
    assert.deepEqual(freshness(value, at(0)), UNKNOWN, JSON.stringify(value));
  }
});

test("update times that are not text are unknown with the warning", () => {
  const values: unknown[] = [
    0,
    123,
    Number.NaN,
    true,
    false,
    {},
    [],
    [UPDATED],
    new Date(UPDATED),
    new String(UPDATED),
    () => UPDATED,
    Symbol("date"),
  ];
  for (const value of values) {
    assert.deepEqual(
      freshness(value as unknown as string, at(0)),
      UNKNOWN,
      String(value),
    );
  }
});

test("text that is not a readable date is unknown with the warning", () => {
  for (const value of ["not a date", "yesterday", "2026-13-01", "2026-12-18T25:00:00Z", "12:00"]) {
    assert.deepEqual(freshness(value, at(0)), UNKNOWN, value);
  }
});

test("quotes, emoji and non-English letters cannot pass as a date", () => {
  const values = [
    '"2026-12-18T19:30:00Z"',
    "🚀 2026-12-18T19:30:00Z",
    "2026年12月18日 19:30",
    "18 décembre 2026 19:30",
    "18 декабря 2026",
  ];
  for (const value of values) {
    assert.deepEqual(freshness(value, at(0)), UNKNOWN, value);
  }
});

test("the largest valid timestamp is accepted and one past it is unknown with the warning", () => {
  const largest = 8.64e15;
  const largestIso = new Date(largest).toISOString();
  assert.deepEqual(freshness(largestIso, new Date(largest)), {
    words: "Updated just now",
    warning: false,
  });

  const onePast = "+275760-09-13T00:00:00.001Z";
  assert.deepEqual(freshness(onePast, new Date(largest)), UNKNOWN);
});

test("under two minutes including a whole minute is just now and two minutes is plural", () => {
  assert.deepEqual(freshness(UPDATED, at(59_999)), { words: "Updated just now", warning: false });
  assert.deepEqual(freshness(UPDATED, at(MINUTE)), { words: "Updated just now", warning: false });
  assert.deepEqual(freshness(UPDATED, at(2 * MINUTE - 1)), {
    words: "Updated just now",
    warning: false,
  });
  assert.deepEqual(freshness(UPDATED, at(2 * MINUTE)), { words: "Updated 2 minutes ago", warning: false });
});

// Fault: an unreadable or non-Date now was treated as a valid clock and gave a date line without a warning.
test("an unreadable clock time is unknown with the warning", () => {
  assert.deepEqual(freshness(UPDATED, new Date("not a time")), UNKNOWN);
  assert.deepEqual(freshness(UPDATED, null as unknown as Date), UNKNOWN);
  assert.deepEqual(freshness(UPDATED, 123 as unknown as Date), UNKNOWN);
});

test("more than five minutes ahead is unknown and exactly five minutes ahead is just now", () => {
  assert.deepEqual(freshness(UPDATED, at(-5 * MINUTE)), { words: "Updated just now", warning: false });
  assert.deepEqual(freshness(UPDATED, at(-5 * MINUTE + 1)), {
    words: "Updated just now",
    warning: false,
  });
  assert.deepEqual(freshness(UPDATED, at(-5 * MINUTE - 1)), UNKNOWN);
  assert.deepEqual(freshness(UPDATED, at(-10 * MINUTE)), UNKNOWN);
});

test("an update across midnight is still counted in minutes", () => {
  const view = freshness("2026-12-18T23:55:00Z", new Date("2026-12-19T00:10:00Z"));
  assert.deepEqual(view, { words: "Updated 15 minutes ago", warning: false });
});

test("an update on the last day of a month keeps that month's words", () => {
  const later = freshness("2026-01-31T12:00:00Z", new Date("2026-02-02T12:00:00Z"));
  assert.deepEqual(later, {
    words: "Updated on 31st January. This may be out of date.",
    warning: true,
  });

  const minutes = freshness("2026-01-31T23:50:00Z", new Date("2026-02-01T00:05:00Z"));
  assert.deepEqual(minutes, { words: "Updated 15 minutes ago", warning: false });
});

test("an update on the last day of a year keeps its old year's words", () => {
  const later = freshness("2026-12-31T12:00:00Z", new Date("2027-01-02T12:00:00Z"));
  assert.deepEqual(later, {
    words: "Updated on 31st December. This may be out of date.",
    warning: true,
  });

  const minutes = freshness("2026-12-31T23:50:00Z", new Date("2027-01-01T00:05:00Z"));
  assert.deepEqual(minutes, { words: "Updated 15 minutes ago", warning: false });
});

test("an update on a leap day is dated 29th February", () => {
  const later = freshness("2028-02-29T12:00:00Z", new Date("2028-03-02T12:00:00Z"));
  assert.deepEqual(later, {
    words: "Updated on 29th February. This may be out of date.",
    warning: true,
  });

  const minutes = freshness("2028-02-29T23:50:00Z", new Date("2028-03-01T00:10:00Z"));
  assert.deepEqual(minutes, { words: "Updated 20 minutes ago", warning: false });
});

test("a time with no zone is read as local time", () => {
  const localNow = new Date(2026, 11, 18, 12, 3, 0, 0);
  assert.deepEqual(freshness("2026-12-18T12:00:00", localNow), {
    words: "Updated 3 minutes ago",
    warning: false,
  });
});

test("a time in another zone is read as the same moment", () => {
  const sameMoment = new Date("2026-12-18T14:00:00Z");
  assert.deepEqual(freshness("2026-12-18T19:30:00+05:30", sameMoment), {
    words: "Updated just now",
    warning: false,
  });

  const later = new Date("2026-12-18T15:05:00Z");
  assert.deepEqual(freshness("2026-12-18T19:30:00+05:30", later), {
    words: "Updated 1 hour ago. This may be out of date.",
    warning: true,
  });
});

test("when the clock goes back an hour an update is still read by the moment it was made", () => {
  // 01:30 with the summer offset is 00:30 UTC; 01:15 UTC is later even though the wall clock looks earlier.
  const now = new Date("2026-10-25T01:15:00Z");
  assert.deepEqual(freshness("2026-10-25T01:30:00+01:00", now), {
    words: "Updated 45 minutes ago",
    warning: false,
  });
});

test("the out of date warning starts just after an hour old", () => {
  assert.deepEqual(freshness(UPDATED, at(59 * MINUTE)), {
    words: "Updated 59 minutes ago",
    warning: false,
  });
  assert.deepEqual(freshness(UPDATED, at(HOUR)), {
    words: "Updated 1 hour ago",
    warning: false,
  });
  assert.deepEqual(freshness(UPDATED, at(HOUR + 1)), {
    words: "Updated 1 hour ago. This may be out of date.",
    warning: true,
  });
});

test("an update exactly a day old switches to date words with the warning", () => {
  assert.deepEqual(freshness(UPDATED, at(DAY - 1)), {
    words: "Updated 23 hours ago. This may be out of date.",
    warning: true,
  });
  assert.deepEqual(freshness(UPDATED, at(DAY)), {
    words: "Updated on the 18th. This may be out of date.",
    warning: true,
  });
});

test("repeated calls give the same answer and do not change the clock", () => {
  const now = at(3 * HOUR);
  const before = now.getTime();
  const first = freshness(UPDATED, now);
  const second = freshness(UPDATED, now);
  const third = freshness(UPDATED, now);

  assert.deepEqual(first, second);
  assert.deepEqual(second, third);
  assert.equal(now.getTime(), before);
  assert.deepEqual(factoryView(status(), now).fresh, first);
});

test("an unreadable update time leaves the rest of the factory view working", () => {
  const tasks = [{ id: "t1", title: 'Ship 🚀 "now"', state: "failed" as const }];
  const view = factoryView(
    status({
      updatedAt: "not a date",
      loop: "stopped",
      today: { passed: 1, failed: 2 },
      tasks,
    }),
    at(0),
  );

  assert.deepEqual(view.fresh, UNKNOWN);
  assert.equal(view.updated, "Last updated not known");
  assert.equal(view.old, false);
  assert.equal(view.loopWords, "The loop is stopped");
  assert.equal(view.today.words, "Today: 1 passed, 2 failed");
  assert.equal(view.groups.length, 1);
  assert.equal(view.groups[0].title, "Failed");
  assert.deepEqual(view.groups[0].tasks, tasks);
});

test("a problem message with quotes, emoji and non-English letters is kept exactly", () => {
  const problem = `It's "broken" 🚀 — 建设 Задача`;
  const display = factoryDisplay({ on: true, problem }, at(0));

  assert.equal(display.kind, "problem");
  if (display.kind !== "problem") throw new Error("expected a problem");
  assert.equal(display.problem, problem);
  assert.equal(display.check, FACTORY_PROBLEM_CHECK);
});
