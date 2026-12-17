import test from "node:test";
import assert from "node:assert/strict";
import { greeting, emptyLine } from "../src/today-words.ts";

test("greeting changes at local noon and six", () => {
  assert.equal(greeting(new Date(2026, 0, 1, 11, 59)), "Good morning");
  assert.equal(greeting(new Date(2026, 0, 1, 12, 0)), "Good afternoon");
  assert.equal(greeting(new Date(2026, 0, 1, 17, 59)), "Good afternoon");
  assert.equal(greeting(new Date(2026, 0, 1, 18, 0)), "Good evening");
});

test("empty line when nothing needs you and nothing ran", () => {
  assert.equal(
    emptyLine({ running: 0, finishedToday: 0 }),
    "Nothing needs you. Start a job from Work.",
  );
});

test("empty line when jobs are running", () => {
  assert.equal(
    emptyLine({ running: 1, finishedToday: 0 }),
    "Nothing needs you. 1 job running.",
  );
  assert.equal(
    emptyLine({ running: 2, finishedToday: 3 }),
    "Nothing needs you. 2 running.",
  );
});

test("empty line when jobs finished today", () => {
  assert.equal(
    emptyLine({ running: 0, finishedToday: 1 }),
    "Nothing needs you. 1 finished today.",
  );
  assert.equal(
    emptyLine({ running: 0, finishedToday: 2 }),
    "Nothing needs you. 2 finished today.",
  );
});
