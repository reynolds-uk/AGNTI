import test from "node:test";
import assert from "node:assert/strict";
import { freshness, factoryView } from "../src/factory-model.ts";
import type { FactoryStatus } from "../src/factory-model.ts";

const updatedAt = new Date(2026, 11, 18, 12, 0, 0, 0).toISOString();

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;

function at(offsetMs: number): Date {
  return new Date(Date.parse(updatedAt) + offsetMs);
}

function status(overrides: Partial<FactoryStatus> = {}): FactoryStatus {
  return {
    updatedAt,
    loop: "running",
    today: { passed: 0, failed: 0 },
    tasks: [],
    ...overrides,
  };
}

test("under two minutes says just now", () => {
  assert.deepEqual(freshness(updatedAt, at(0)), { words: "Updated just now", warning: false });
  assert.deepEqual(freshness(updatedAt, at(119 * SECOND)), { words: "Updated just now", warning: false });
});

test("two minutes says two minutes ago", () => {
  assert.deepEqual(freshness(updatedAt, at(120 * SECOND)), { words: "Updated 2 minutes ago", warning: false });
  assert.deepEqual(freshness(updatedAt, at(14 * MINUTE)), { words: "Updated 14 minutes ago", warning: false });
});

test("59 minutes is still minutes and not yet a warning", () => {
  assert.deepEqual(freshness(updatedAt, at(59 * MINUTE)), { words: "Updated 59 minutes ago", warning: false });
});

test("61 minutes switches to hours and warns that it may be out of date", () => {
  assert.deepEqual(freshness(updatedAt, at(61 * MINUTE)), {
    words: "Updated 1 hour ago. This may be out of date.",
    warning: true,
  });
});

test("three hours is written in hours with the warning", () => {
  assert.deepEqual(freshness(updatedAt, at(3 * HOUR)), {
    words: "Updated 3 hours ago. This may be out of date.",
    warning: true,
  });
});

test("23 hours is still hours with the warning", () => {
  assert.deepEqual(freshness(updatedAt, at(23 * HOUR)), {
    words: "Updated 23 hours ago. This may be out of date.",
    warning: true,
  });
});

test("25 hours uses the date words with the warning", () => {
  assert.deepEqual(freshness(updatedAt, at(25 * HOUR)), {
    words: "Updated on the 18th. This may be out of date.",
    warning: true,
  });
});

test("a day old uses the date words even without a warning boundary", () => {
  const now = new Date(2026, 11, 19, 13, 0, 0, 0);
  assert.equal(freshness(updatedAt, now).words, "Updated on the 18th. This may be out of date.");
});

test("a time in another month uses dates.ts day and month words", () => {
  const now = new Date(2027, 0, 2, 12, 0, 0, 0);
  assert.equal(freshness(updatedAt, now).words, "Updated on 18th December. This may be out of date.");
});

test("a missing or unreadable updatedAt says the time is unknown with the warning", () => {
  for (const value of ["not a date", "", "   ", null, undefined]) {
    assert.deepEqual(freshness(value, at(0)), { words: "Updated time unknown", warning: true });
  }
});

test("a time ten minutes ahead is unknown with the warning", () => {
  assert.deepEqual(freshness(updatedAt, at(-10 * MINUTE)), {
    words: "Updated time unknown",
    warning: true,
  });
});

test("a time up to five minutes ahead is still just now", () => {
  assert.deepEqual(freshness(updatedAt, at(-5 * MINUTE)), { words: "Updated just now", warning: false });
});

test("the factory view carries the freshness line", () => {
  const view = factoryView(status(), at(3 * HOUR));
  assert.deepEqual(view.fresh, freshness(updatedAt, at(3 * HOUR)));
  assert.equal(view.fresh.warning, true);
  assert.match(view.fresh.words, /This may be out of date\./);
});
