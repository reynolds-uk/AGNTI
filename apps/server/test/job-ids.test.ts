import { test } from "node:test";
import assert from "node:assert/strict";
import { isJobId, newJobId } from "../src/jobs/ids.ts";

test("an id has the documented shape and UTC time part", () => {
  const id = newJobId(new Date("2026-12-16T09:05:00Z"));
  assert.match(id, /^job-20261216-0905-[abcdefghijkmnpqrstuvwxyz23456789]{6}$/);
  assert.ok(isJobId(id));
  assert.equal(
    newJobId(new Date("2026-01-02T03:04:59Z")).slice(0, 18),
    "job-20260102-0304-",
  );
});

test("1,000 ids have no repeat", () => {
  const start = Date.parse("2026-12-16T09:00:00Z");
  const ids = new Set<string>();
  for (let i = 0; i < 1000; i += 1) {
    ids.add(newJobId(new Date(start + i * 60_000)));
  }
  assert.equal(ids.size, 1000);
});

test("ids sort by time", () => {
  const start = Date.parse("2026-12-16T09:00:00Z");
  const ids = Array.from({ length: 50 }, (_, i) => newJobId(new Date(start + i * 60_000)));
  assert.deepEqual([...ids].sort(), ids);
});

test("isJobId accepts older test ids", () => {
  for (const id of ["j1x", "job-123", "abc", "a".repeat(64), "job-abc-123"]) {
    assert.ok(isJobId(id), id);
  }
});

test("isJobId refuses capitals, slashes, dots, spaces and 65 characters", () => {
  for (const id of [
    "JOB-20261216-0905-abcdef",
    "Job-abc-123",
    "job-20261216-0905-ABCDEF",
    "job/20261216",
    "job-20261216-0905-ab/cde",
    "..",
    "job-..",
    "job 123",
    "job-20261216 0905-abcdef",
    "a".repeat(65),
  ]) {
    assert.equal(isJobId(id), false, JSON.stringify(id));
  }
});
