import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { jobDetail, verdictCard } from "../src/job-detail-model.ts";
import type { JobDetailInput } from "../src/job-detail-model.ts";
import { states } from "../src/gallery/job-detail-data.ts";

const NOW = new Date(2026, 11, 26, 23, 35, 0);
const STARTED = new Date(NOW.getTime() - 23 * 60_000).toISOString();
const ENDED = new Date(NOW.getTime() - 21 * 60_000).toISOString();

const TIME_WORDS = /\b(?:Running for|Took) \d/;
const MONEY_WORDS = /\bSpent £/;

function job(overrides: Partial<JobDetailInput> = {}): JobDetailInput {
  return {
    title: "Book the scaffold hire for the roof repair",
    status: "needs-you",
    lastStep: "Waiting for your yes to spend",
    spentPence: 120,
    budgetPence: 3500,
    startedAt: STARTED,
    endedAt: null,
    model: "small model",
    verdict: null,
    ...overrides,
  };
}

/** The sheet's words in reading order: the verdict card's two lines, Progress, then Spend with the model beside it. */
function sheetLines(j: JobDetailInput): string[] {
  const card = verdictCard(j, NOW);
  const detail = jobDetail(j, NOW);
  const worker = typeof j.worker === "string" ? j.worker.trim() : "";
  const model = typeof j.model === "string" ? j.model.trim() : "";
  return [
    card.heading,
    card.sentence,
    ...(detail.nowLine === null ? [] : [detail.nowLine]),
    ...(detail.timeLine === null ? [] : [detail.timeLine]),
    detail.spendLine,
    worker || model,
  ].filter((line) => line !== "");
}

function countMatches(lines: string[], pattern: RegExp): number {
  return lines.reduce((total, line) => total + (line.match(pattern)?.length ?? 0), 0);
}

function assertSaidOnce(j: JobDetailInput, label: string): void {
  const lines = sheetLines(j);
  const card = verdictCard(j, NOW);
  const detail = jobDetail(j, NOW);
  assert.ok(countMatches(lines, TIME_WORDS) <= 1, `${label}: time said more than once in ${JSON.stringify(lines)}`);
  assert.ok(countMatches(lines, MONEY_WORDS) <= 1, `${label}: spending said more than once in ${JSON.stringify(lines)}`);
  assert.ok(countMatches(lines, /small model/g) <= 1, `${label}: model said more than once in ${JSON.stringify(lines)}`);
  if (detail.timeLine !== null) {
    assert.equal(countMatches(lines, TIME_WORDS), 1, `${label}: time is still shown`);
    assert.ok(lines.indexOf(detail.timeLine) > 1, `${label}: time follows the card`);
    assert.ok(lines.indexOf(detail.timeLine) < lines.indexOf(detail.spendLine), `${label}: time precedes spending`);
  }
  assert.equal(countMatches(lines, MONEY_WORDS), 1, `${label}: spending is still shown`);
  assert.ok(lines.indexOf(detail.spendLine) > 1, `${label}: spending follows the card`);
  assert.deepEqual(lines.slice(0, 2), [card.heading, card.sentence], `${label}: card is heading and sentence only`);
}

test("every state of the sheet says its time, spending and model once", () => {
  const cases: Array<[string, JobDetailInput]> = [
    ["running", job({ status: "running" })],
    ["stopping", job({ status: "stopping" })],
    ["waiting for a yes", job({ status: "needs-you" })],
    ["finished well", job({ status: "passed", endedAt: ENDED, verdict: "Found three suppliers" })],
    ["finished poorly", job({ status: "failed", endedAt: ENDED, verdict: "The workshop could not be reached" })],
    ["stopped", job({ status: "stopped", endedAt: ENDED, verdict: "You ended it before it finished" })],
    ["failed", job({ status: "failed", endedAt: ENDED, verdict: null })],
  ];
  for (const [label, input] of cases) assertSaidOnce(input, label);

  // The card at the top says what is needed, not the running time or the amount already spent.
  const waiting = verdictCard(job({ status: "needs-you" }), NOW);
  assert.equal(waiting.heading, "Needs your yes");
  assert.equal(waiting.sentence, "It asks for an answer before it goes on.");
  const detail = jobDetail(job({ status: "needs-you" }), NOW);
  assert.equal(detail.timeLine, "Running for 23 minutes");
  assert.equal(detail.spendLine, "Spent £1.20 of £35.00");
});

test("a running job says its present step once above the steps list", () => {
  const running = job({ status: "running", lastStep: "Reading the brief" });
  const card = verdictCard(running, NOW);
  assert.equal(card.sentence, "Reading the brief.");
  const detail = jobDetail(running, NOW);
  assert.equal(detail.nowLine, null);
  assert.equal(detail.timeLine, "Running for 23 minutes");
  const lines = sheetLines(running);
  assert.equal(lines.filter((line) => line.includes("Reading the brief")).length, 1);
  assert.deepEqual(lines.slice(0, 2), ["Running", "Reading the brief."]);
});

test("every gallery state says its time and spending at most once", () => {
  for (const state of states) {
    const replies = Object.entries(state.replies).filter(([key, reply]) => (
      key.startsWith("GET /api/jobs/") && !("wait" in reply) && !("fail" in reply) && reply.status < 400
    ));
    for (const [, reply] of replies) {
      const body = reply.body as { job: JobDetailInput };
      const input: JobDetailInput = {
        title: body.job.title,
        status: body.job.status,
        lastStep: body.job.lastStep,
        spentPence: body.job.spentPence,
        budgetPence: body.job.budgetPence,
        startedAt: body.job.startedAt,
        endedAt: body.job.endedAt,
        model: body.job.model,
        verdict: body.job.verdict,
      };
      const lines = sheetLines(input);
      assert.ok(countMatches(lines, TIME_WORDS) <= 1, `${state.state}: time said more than once`);
      assert.ok(countMatches(lines, MONEY_WORDS) <= 1, `${state.state}: spending said more than once`);
    }
  }
});

test("the screen reader hears the card, then Progress, then Spend with the model beside it", () => {
  const sheet = readFileSync(fileURLToPath(new URL("../src/job-detail.tsx", import.meta.url)), "utf8");
  const cardAt = sheet.indexOf("<JobVerdictCard");
  const progressAt = sheet.indexOf("<section aria-label=\"Progress\">");
  const spendAt = sheet.indexOf("<section aria-label=\"Spend\">");
  assert.ok(cardAt > 0 && progressAt > cardAt && spendAt > progressAt, "card, Progress, Spend stay in order");
  assert.match(sheet, /const verdict: VerdictCard = \{ \.\.\.verdictCard\(detailJob, now, workshopSetUp\), facts: \[\] \};/, "the card has no facts line");
  assert.doesNotMatch(sheet, /!ended && \((detail\.nowLine|<section aria-label="Spend">)/, "Progress and Spend must not be hidden for ended jobs");
  assert.match(sheet, /<BudgetBar\s+spent=\{detailJob\.spentPence\}\s+budget=\{detailJob\.budgetPence\}\s+model=\{workerWords\(detailJob\)\}/);
  assert.match(sheet, /\[&>section>p:last-of-type\]:hidden/, "ResultView's own spend line is hidden");
});
