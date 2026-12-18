import { test } from "node:test";
import assert from "node:assert/strict";
import { newJobId, isJobId } from "../src/jobs/ids.ts";

const NEW_SHAPE = /^job-\d{8}-\d{4}-[abcdefghijkmnpqrstuvwxyz23456789]{6}$/;

test("newJobId pads UTC date fields with zeros", () => {
  const id = newJobId(new Date(Date.UTC(2026, 0, 2, 3, 4, 56)));
  assert.ok(id.startsWith("job-20260102-0304-"));
});

test("newJobId uses UTC even when the date carries an offset", () => {
  const id = newJobId(new Date("2026-03-04T23:05:00-02:00"));
  assert.ok(id.startsWith("job-20260305-0105-"));
});

test("newJobId returns a string in the new shape that is a valid job id", () => {
  const id = newJobId(new Date(Date.UTC(2026, 11, 16, 9, 0, 0)));
  assert.match(id, NEW_SHAPE);
  assert.equal(isJobId(id), true);
});

test("newJobId called twice in the same minute keeps the same time prefix", () => {
  const now = new Date(Date.UTC(2026, 5, 7, 8, 9, 0));
  const first = newJobId(now);
  const second = newJobId(now);
  assert.equal(first.slice(0, 17), second.slice(0, 17));
});

test("isJobId accepts the shortest old id of three characters", () => {
  assert.equal(isJobId("abc"), true);
});

test("isJobId rejects an old id two characters long", () => {
  assert.equal(isJobId("ab"), false);
});

test("isJobId accepts an old id of exactly 64 characters", () => {
  assert.equal(isJobId("a".repeat(64)), true);
});

test("isJobId rejects an old id of 65 characters", () => {
  assert.equal(isJobId("a".repeat(65)), false);
});

test("isJobId accepts digits and hyphens but rejects uppercase, underscore and slash", () => {
  assert.equal(isJobId("job-123"), true);
  assert.equal(isJobId("Job-123"), false);
  assert.equal(isJobId("job_123"), false);
  assert.equal(isJobId("job/123"), false);
});

test("isJobId rejects empty input and whitespace", () => {
  assert.equal(isJobId(""), false);
  assert.equal(isJobId("   "), false);
  assert.equal(isJobId("abc\n"), false);
});

test("isJobId accepts a well-formed new id with a six-character suffix", () => {
  assert.equal(isJobId("job-20261216-0900-abcdef"), true);
});

test("isJobId rejects a new-looking id whose suffix contains an underscore", () => {
  assert.equal(isJobId("job-20261216-0900-abc_def"), false);
});

test("isJobId still accepts a new-looking id using a letter outside the new alphabet", () => {
  assert.equal(isJobId("job-20261216-0900-llllll"), true);
});

test("isJobId rejects text with spaces, quotes, emoji and non-English letters", () => {
  assert.equal(isJobId("job café"), false);
  assert.equal(isJobId('job-"123"'), false);
  assert.equal(isJobId("job-😀"), false);
  assert.equal(isJobId("任务-123"), false);
});

test("isJobId rejects a very long valid-character string", () => {
  assert.equal(isJobId("a".repeat(10000)), false);
});

test("isJobId coerces non-string values before matching", () => {
  assert.equal(isJobId(42 as unknown as string), false);
  assert.equal(isJobId({} as unknown as string), false);
  assert.equal(isJobId(null as unknown as string), true);
});

test("isJobId returns the same answer when the same input is checked twice", () => {
  const inputs = ["job-20261216-0900-abcdef", "abc", "ab", "Job-123"];
  for (const input of inputs) {
    assert.equal(isJobId(input), isJobId(input));
  }
});
