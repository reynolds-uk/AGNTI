import test from "node:test";
import assert from "node:assert/strict";
import { when } from "../src/dates.ts";
import { briefView } from "../src/brief-model.ts";
import type { Brief } from "../src/brief-model.ts";

function at(hours: number, minutes: number): Date {
  return new Date(2026, 11, 17, hours, minutes, 0, 0);
}

function brief(overrides: Partial<Brief> = {}): Brief {
  return {
    headline: "Today",
    sections: [{ title: "Work", lines: ["One"] }],
    madeAt: at(9, 0).toISOString(),
    ...overrides,
  };
}

test("greeting at 11:59 is good morning", () => {
  assert.equal(briefView(brief(), at(11, 59)).title, "Good morning");
});

test("greeting at 12:00 is good afternoon", () => {
  assert.equal(briefView(brief(), at(12, 0)).title, "Good afternoon");
});

test("greeting at 17:59 is good afternoon", () => {
  assert.equal(briefView(brief(), at(17, 59)).title, "Good afternoon");
});

test("greeting at 18:00 is good evening", () => {
  assert.equal(briefView(brief(), at(18, 0)).title, "Good evening");
});

test("7 lines give 5 and more is 2", () => {
  const lines = ["One", "Two", "Three", "Four", "Five", "Six", "Seven"];
  const view = briefView(
    brief({ sections: [{ title: "Work", lines }] }),
    at(10, 0),
  );
  assert.equal(view.sections[0].lines.length, 5);
  assert.deepEqual(view.sections[0].lines, lines.slice(0, 5));
  assert.equal(view.sections[0].more, 2);
});

test("stale at 12 hours and one minute", () => {
  const view = briefView(brief({ madeAt: at(9, 0).toISOString() }), at(21, 1));
  assert.equal(view.stale, true);
  assert.equal(view.time, `${when(at(9, 0))}, over 12 hours ago`);
});

test("not stale at exactly 12 hours", () => {
  const view = briefView(brief({ madeAt: at(9, 0).toISOString() }), at(21, 0));
  assert.equal(view.stale, false);
  assert.equal(view.time, when(at(9, 0)));
});

test("not stale at 11 hours 59 minutes", () => {
  const view = briefView(brief({ madeAt: at(9, 0).toISOString() }), at(20, 59));
  assert.equal(view.stale, false);
  assert.equal(view.time, when(at(9, 0)));
});
