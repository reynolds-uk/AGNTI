import test from "node:test";
import assert from "node:assert/strict";
import { greeting, emptyLine } from "../src/today-words.ts";

test("greeting at midnight is morning", () => {
  assert.equal(greeting(new Date(2026, 0, 1, 0, 0)), "Good morning");
});

test("greeting at the last minute of the day is evening", () => {
  assert.equal(greeting(new Date(2026, 0, 1, 23, 59)), "Good evening");
});

test("greeting just inside noon is still morning", () => {
  assert.equal(greeting(new Date(2026, 2, 14, 11, 59, 59)), "Good morning");
});

test("greeting just inside six is still afternoon", () => {
  assert.equal(greeting(new Date(2026, 2, 14, 17, 59, 59)), "Good afternoon");
});

test("greeting just outside six is evening", () => {
  assert.equal(greeting(new Date(2026, 2, 14, 18, 0, 1)), "Good evening");
});

test("greeting gives the same answer on two calls with the same date", () => {
  const now = new Date(2026, 6, 8, 15, 30, 45);
  assert.equal(greeting(now), greeting(now));
});

test("greeting depends only on the hour, not the date or minute", () => {
  assert.equal(
    greeting(new Date(1999, 11, 31, 9, 0)),
    greeting(new Date(2030, 1, 2, 9, 59)),
  );
});

test("greeting throws when given null", () => {
  assert.throws(() => greeting(null as unknown as Date));
});

test("greeting throws when given a number instead of a date", () => {
  assert.throws(() => greeting(9 as unknown as Date));
});

test("empty line prefers one running job even when jobs finished today", () => {
  assert.equal(
    emptyLine({ running: 1, finishedToday: 3 }),
    "Nothing needs you. 1 job running.",
  );
});

test("empty line with several running and none finished today", () => {
  assert.equal(
    emptyLine({ running: 3, finishedToday: 0 }),
    "Nothing needs you. 3 running.",
  );
});

test("empty line with a very large running count", () => {
  assert.equal(
    emptyLine({ running: Number.MAX_SAFE_INTEGER, finishedToday: 0 }),
    "Nothing needs you. 9007199254740991 running.",
  );
});

test("empty line with a very large finished-today count", () => {
  assert.equal(
    emptyLine({ running: 0, finishedToday: Number.MAX_SAFE_INTEGER }),
    "Nothing needs you. 9007199254740991 finished today.",
  );
});

test("empty line gives the same answer on two calls with the same counts", () => {
  const counts = { running: 4, finishedToday: 6 };
  assert.equal(emptyLine(counts), emptyLine(counts));
});

test("empty line with a missing running field falls through to finished today", () => {
  assert.equal(
    emptyLine({ finishedToday: 2 } as unknown as {
      running: number;
      finishedToday: number;
    }),
    "Nothing needs you. 2 finished today.",
  );
});

test("empty line with both fields missing prints undefined", () => {
  assert.equal(
    emptyLine({} as unknown as { running: number; finishedToday: number }),
    "Nothing needs you. undefined finished today.",
  );
});

test("empty line with an array instead of an object prints undefined", () => {
  assert.equal(
    emptyLine([1, 2] as unknown as { running: number; finishedToday: number }),
    "Nothing needs you. undefined finished today.",
  );
});

test("empty line throws when given null", () => {
  assert.throws(
    () => emptyLine(null as unknown as { running: number; finishedToday: number }),
  );
});
