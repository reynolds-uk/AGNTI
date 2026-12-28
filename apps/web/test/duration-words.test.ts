import test from "node:test";
import assert from "node:assert/strict";
import { durationWords } from "../src/duration-words.ts";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

test("a time under one minute or a bad time reads as less than a minute", () => {
  assert.equal(durationWords(0), "less than a minute");
  assert.equal(durationWords(59_000), "less than a minute");
  assert.equal(durationWords(-MINUTE), "less than a minute");
  assert.equal(durationWords(Number.NaN), "less than a minute");
  assert.equal(durationWords(undefined as unknown as number), "less than a minute");
  assert.equal(durationWords(null as unknown as number), "less than a minute");
});

test("times up to 89 minutes are written in minutes", () => {
  assert.equal(durationWords(MINUTE), "1 minute");
  assert.equal(durationWords(45 * MINUTE), "45 minutes");
  assert.equal(durationWords(60 * MINUTE), "60 minutes");
  assert.equal(durationWords(89 * MINUTE), "89 minutes");
});

test("times from 90 minutes are written in hours and minutes", () => {
  assert.equal(durationWords(90 * MINUTE), "1 hour 30 minutes");
  assert.equal(durationWords(120 * MINUTE), "2 hours");
  assert.equal(durationWords(61 * MINUTE), "61 minutes");
  assert.equal(durationWords(121 * MINUTE), "2 hours 1 minute");
  assert.equal(durationWords(150 * MINUTE), "2 hours 30 minutes");
  assert.equal(durationWords(47 * HOUR + 59 * MINUTE), "47 hours 59 minutes");
});

test("times from 48 hours are written in whole days", () => {
  assert.equal(durationWords(48 * HOUR), "2 days");
  assert.equal(durationWords(72 * HOUR), "3 days");
});
