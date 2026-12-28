import { test } from "node:test";
import assert from "node:assert/strict";
import { resultCard, resultView } from "../src/result-model.ts";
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

test("each status gives its badge and needsYou", () => {
  const cases: Array<[ResultJob["status"], string, boolean]> = [
    ["passed", "Passed", false],
    ["failed", "Failed", false],
    ["stopped", "Stopped", false],
    ["needs-you", "Needs you", true],
  ];
  for (const [status, badge, needsYou] of cases) {
    const card = resultCard(job({ status }), now);
    assert.equal(card.badge, badge, status);
    assert.equal(card.needsYou, needsYou, status);
  }
});

test("a failed job with any reason needs you", () => {
  const card = resultCard(job({ status: "failed", reasons: ["Could not reach the Record machine"] }), now);
  assert.equal(card.badge, "Failed");
  assert.equal(card.needsYou, true);
  assert.deepEqual(card.reasons, ["Could not reach the Record machine"]);
});

test("a job with no times has no Took or Finished lines", () => {
  const card = resultCard(job({ startedAt: null, endedAt: null }), now);
  assert.deepEqual(card.lines, ["Research", "Cost £1.24 of £10.00"]);
});

test("lines include lane, duration, cost and finish day", () => {
  const card = resultCard(job({ lane: "build" }), now);
  assert.equal(card.title, "A job");
  assert.deepEqual(card.lines, [
    "Build",
    "Took 4m 12s",
    "Cost £1.24 of £10.00",
    "Finished the 16th",
  ]);
});

test("seven reasons give five and and 2 more", () => {
  const reasons = ["one", "two", "three", "four", "five", "six", "seven"];
  const card = resultCard(job({ status: "failed", reasons }), now);
  assert.deepEqual(card.reasons, ["one", "two", "three", "four", "five", "and 2 more"]);
  assert.equal(card.needsYou, true);
});

test("money text equals money()", () => {
  const card = resultCard(job({ spentPence: 320, budgetPence: 2500 }), now);
  assert.ok(card.lines.includes(`Cost ${money(320)} of ${money(2500)}`));
});

test("a job that read the web shows each page as a link with its words, and starts again on the web", () => {
  const text = 'About £9,000.\n\nSources:\n1. Costs, https://a.example.org/x: "nine thousand"';
  const job = { title: "What does it cost?", lane: "research" as const, status: "passed", verdict: null, result: text, spentPence: 0, budgetPence: 0, ask: "What does it cost?", web: true, answerItemId: 9 };
  const view = resultView(job)!;
  assert.equal(view.resultText, "About £9,000.");
  assert.deepEqual(view.sources.map((s) => [s.n, s.title, s.href, s.passage, s.canOpen]), [[1, "Costs", "https://a.example.org/x", "nine thousand", false]]);
  assert.equal(view.canKeep, false, "it is already kept");
  const failed = resultView({ ...job, status: "failed", result: null, answerItemId: null })!;
  assert.deepEqual(failed.restart, { title: "", ask: "What does it cost?", lane: "research", pounds: "0", reads: "web" });
});
