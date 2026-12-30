import { test } from "node:test";
import assert from "node:assert/strict";
import { stepLines } from "../src/job-steps-model.ts";

// The days and hours below are those of London, wherever this runs.
process.env.TZ = "Europe/London";

const now = new Date("2026-12-16T09:00:00Z");

test("today shows only the UK time", () => {
  const out = stepLines([{ at: "2026-12-16T06:31:00Z", line: "Started" }], now);
  assert.deepEqual(out.map((s) => [s.time, s.line]), [["06:31", "Started"]]);
});

test("another day shows weekday, day and time", () => {
  const out = stepLines([{ at: "2026-12-15T23:05:00Z", line: "Saved" }], now);
  assert.deepEqual(out.map((s) => [s.time, s.line]), [["Tue 15th, 23:05", "Saved"]]);
});

test("a bad time shows a dash", () => {
  const out = stepLines([{ at: "not a time", line: "Unknown" }], now);
  assert.equal(out[0].time, "—");
  assert.equal(out[0].line, "Unknown");
});

test("newest first, at most 50 lines with an earlier count", () => {
  const base = Date.UTC(2026, 11, 16, 8, 0, 0);
  const steps = Array.from({ length: 60 }, (_, i) => ({
    at: new Date(base - i * 60_000).toISOString(),
    line: `Step ${i + 1}`,
  }));
  const out = stepLines(steps, now);
  assert.equal(out.length, 51);
  assert.equal(out[0].line, "Step 1");
  assert.equal(out[49].line, "Step 50");
  assert.equal(out[50].line, "and 10 earlier steps");
});

test("no steps gives no lines", () => {
  assert.deepEqual(stepLines([], now), []);
});
