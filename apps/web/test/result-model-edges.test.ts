import { test } from "node:test";
import assert from "node:assert/strict";
import { resultCard } from "../src/result-model.ts";
import type { ResultJob } from "../src/result-model.ts";
import { money } from "../src/dates.ts";

function job(overrides: Partial<ResultJob> = {}): ResultJob {
  return {
    title: "A job",
    lane: "research",
    status: "passed",
    spentPence: 124,
    budgetPence: 1000,
    startedAt: "2026-12-16T09:00:00.000Z",
    endedAt: "2026-12-16T09:04:12.000Z",
    reasons: [],
    ...overrides,
  };
}

const now = new Date(2026, 11, 16, 12, 0, 0);

test("empty title and empty reasons are kept as given", () => {
  const card = resultCard(job({ title: "", reasons: [] }), now);
  assert.equal(card.title, "");
  assert.deepEqual(card.reasons, []);
});

test("failed with an empty reasons list does not need you", () => {
  const card = resultCard(job({ status: "failed", reasons: [] }), now);
  assert.equal(card.needsYou, false);
});

test("passed with reasons still does not need you", () => {
  const card = resultCard(job({ status: "passed", reasons: ["slow"] }), now);
  assert.equal(card.needsYou, false);
});

test("failed with one reason needs you", () => {
  const card = resultCard(job({ status: "failed", reasons: ["gate failed"] }), now);
  assert.equal(card.needsYou, true);
});

test("missing startedAt and endedAt omit the took and finished lines", () => {
  const card = resultCard(job({ startedAt: null, endedAt: null }), now);
  assert.equal(card.lines.length, 2);
});

test("endedAt without startedAt omits took but keeps finished", () => {
  const card = resultCard(job({ startedAt: null }), now);
  assert.equal(card.lines.length, 3);
  assert.ok(card.lines[2]?.startsWith("Finished "));
});

test("startedAt without endedAt omits both took and finished", () => {
  const card = resultCard(job({ endedAt: null }), now);
  assert.equal(card.lines.length, 2);
});

test("exactly five reasons has no more-count suffix", () => {
  const card = resultCard(
    job({ reasons: ["a", "b", "c", "d", "e"] }),
    now,
  );
  assert.deepEqual(card.reasons, ["a", "b", "c", "d", "e"]);
});

test("six reasons keeps five and appends one more", () => {
  const card = resultCard(
    job({ reasons: ["a", "b", "c", "d", "e", "f"] }),
    now,
  );
  assert.deepEqual(card.reasons, ["a", "b", "c", "d", "e", "and 1 more"]);
});

test("very long reason text is kept in full", () => {
  const long = "x".repeat(5000);
  const card = resultCard(job({ reasons: [long] }), now);
  assert.equal(card.reasons[0], long);
});

test("reasons with spaces, quotes, emoji and non-English letters are kept in order", () => {
  const items = ['  two  spaces ', 'say "hi"', "done ✓ 🚀", "café — naïve 日本語"];
  const card = resultCard(job({ reasons: items }), now);
  assert.deepEqual(card.reasons, items);
});

test("unknown lane is rendered as Build", () => {
  const card = resultCard(
    job({ lane: "other" as unknown as ResultJob["lane"] }),
    now,
  );
  assert.equal(card.lines[0], "Build");
});

test("cost line uses money for zero and large amounts", () => {
  const card = resultCard(job({ spentPence: 0, budgetPence: 999999 }), now);
  assert.equal(card.lines[2], `Cost ${money(0)} of ${money(999999)}`);
});

test("a non-string title is passed through unchanged", () => {
  const card = resultCard(
    job({ title: 42 as unknown as string }),
    now,
  );
  assert.equal(card.title as unknown, 42);
});

test("the same call twice gives an equal answer without mutating the input reasons", () => {
  const reasons = ["a", "b", "c", "d", "e", "f", "g"];
  const input = job({ status: "failed", reasons });
  const first = resultCard(input, now);
  const second = resultCard(input, now);
  assert.deepEqual(first, second);
  assert.deepEqual(reasons, ["a", "b", "c", "d", "e", "f", "g"]);
});
