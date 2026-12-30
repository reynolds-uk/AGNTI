import { test } from "node:test";
import assert from "node:assert/strict";
import { stepLines } from "../src/job-steps-model.ts";

// The days and hours below are those of London, wherever this runs.
process.env.TZ = "Europe/London";

const now = new Date("2026-12-16T09:00:00Z");

test("an empty at text gives a dash", () => {
  const out = stepLines([{ at: "", line: "Empty time" }], now);
  assert.equal(out[0].time, "—");
});

test("a missing at field gives a key built from undefined", () => {
  const out = stepLines([{ line: "No time" } as never], now);
  assert.equal(out[0].key, "undefined#0");
});

test("a missing line field stays undefined", () => {
  const out = stepLines([{ at: "2026-12-16T06:31:00Z" } as never], now);
  assert.equal(out[0].line, undefined);
});

test("a number where text is expected is passed through", () => {
  const out = stepLines([{ at: "2026-12-16T06:31:00Z", line: 42 as never }], now);
  assert.equal(out[0].line, 42);
});

test("an array where a step object is expected is read as empty fields", () => {
  const out = stepLines([[] as never], now);
  assert.deepEqual(out, [{ key: `${String([].at)}#0`, time: "—", line: undefined }]);
});

test("null instead of a steps list throws a type error", () => {
  assert.throws(() => stepLines(null as never, now), TypeError);
});

test("exactly 50 steps fill the list with no earlier line", () => {
  const base = Date.UTC(2026, 11, 16, 8, 0, 0);
  const steps = Array.from({ length: 50 }, (_, i) => ({
    at: new Date(base - i * 60_000).toISOString(),
    line: `Step ${i + 1}`,
  }));
  const out = stepLines(steps, now);
  assert.equal(out.length, 50);
});

test("51 steps adds an earlier line saying one earlier step", () => {
  const base = Date.UTC(2026, 11, 16, 8, 0, 0);
  const steps = Array.from({ length: 51 }, (_, i) => ({
    at: new Date(base - i * 60_000).toISOString(),
    line: `Step ${i + 1}`,
  }));
  const out = stepLines(steps, now);
  assert.equal(out.at(-1)?.line, "and 1 earlier step");
});

test("50 valid steps plus one bad time still drops the bad time and counts it earlier", () => {
  const base = Date.UTC(2026, 11, 16, 8, 0, 0);
  const steps = Array.from({ length: 50 }, (_, i) => ({
    at: new Date(base - i * 60_000).toISOString(),
    line: `Step ${i + 1}`,
  }));
  steps.push({ at: "not a time", line: "Broken" });
  const out = stepLines(steps, now);
  assert.deepEqual(out.at(-1), { key: "earlier", time: "", line: "and 1 earlier step" });
});

test("49 steps have no earlier line", () => {
  const base = Date.UTC(2026, 11, 16, 8, 0, 0);
  const steps = Array.from({ length: 49 }, (_, i) => ({
    at: new Date(base - i * 60_000).toISOString(),
    line: `Step ${i + 1}`,
  }));
  const out = stepLines(steps, now);
  assert.equal(out.length, 49);
});

test("out-of-order steps come back newest first", () => {
  const steps = [
    { at: "2026-12-16T05:00:00Z", line: "Oldest" },
    { at: "2026-12-16T08:00:00Z", line: "Newest" },
    { at: "2026-12-16T06:00:00Z", line: "Middle" },
  ];
  const out = stepLines(steps, now);
  assert.deepEqual(out.map((s) => s.line), ["Newest", "Middle", "Oldest"]);
});

test("bad times sort after valid steps and keep their input order", () => {
  const steps = [
    { at: "bad one", line: "Bad first" },
    { at: "2026-12-16T05:00:00Z", line: "Older" },
    { at: "also bad", line: "Bad second" },
    { at: "2026-12-16T08:00:00Z", line: "Newer" },
  ];
  const out = stepLines(steps, now);
  assert.deepEqual(out.map((s) => s.line), ["Newer", "Older", "Bad first", "Bad second"]);
});

test("the same timestamp keeps its input order and original keys", () => {
  const at = "2026-12-16T06:00:00Z";
  const steps = [
    { at, line: "First" },
    { at, line: "Second" },
  ];
  const out = stepLines(steps, now);
  assert.deepEqual(out.map((s) => s.key), [`${at}#0`, `${at}#1`]);
});

test("keys keep the original index after sorting", () => {
  const oldAt = "2026-12-16T05:00:00Z";
  const newAt = "2026-12-16T08:00:00Z";
  const steps = [
    { at: oldAt, line: "Old" },
    { at: newAt, line: "New" },
  ];
  const out = stepLines(steps, now);
  assert.deepEqual(out.map((s) => s.key), [`${newAt}#1`, `${oldAt}#0`]);
});

test("text with spaces, quotes, emoji and other scripts is kept exactly", () => {
  const text = "  “Saved” — it's fine 🚀 日本語 Привет  ";
  const out = stepLines([{ at: "2026-12-16T06:31:00Z", line: text }], now);
  assert.equal(out[0].line, text);
});

test("a very long line is kept whole", () => {
  const long = "a".repeat(20000);
  const out = stepLines([{ at: "2026-12-16T06:31:00Z", line: long }], now);
  assert.equal(out[0].line, long);
});

test("an invalid now falls back to the full date form even for today", () => {
  const out = stepLines(
    [{ at: "2026-12-16T06:31:00Z", line: "Started" }],
    new Date("not a date"),
  );
  assert.equal(out[0].time, "Wed 16th, 06:31");
});

test("a step just after midnight in summer lands on the next UK day", () => {
  const summerNow = new Date("2026-07-01T22:30:00Z");
  const out = stepLines([{ at: "2026-07-01T23:30:00Z", line: "Late" }], summerNow);
  assert.equal(out[0].time, "Thu 2nd, 00:30");
});

test("seconds are dropped and the hour is padded", () => {
  const out = stepLines([{ at: "2026-12-16T00:05:59Z", line: "Early" }], now);
  assert.equal(out[0].time, "00:05");
});

test("calling twice with the same steps gives the same answer", () => {
  const steps = [
    { at: "2026-12-16T05:00:00Z", line: "Old" },
    { at: "2026-12-16T08:00:00Z", line: "New" },
    { at: "bad", line: "Broken" },
  ];
  assert.deepEqual(stepLines(steps, now), stepLines(steps, now));
});

test("calling does not reorder the input steps", () => {
  const steps = [
    { at: "2026-12-16T05:00:00Z", line: "Old" },
    { at: "2026-12-16T08:00:00Z", line: "New" },
  ];
  stepLines(steps, now);
  assert.deepEqual(steps.map((s) => s.line), ["Old", "New"]);
});
