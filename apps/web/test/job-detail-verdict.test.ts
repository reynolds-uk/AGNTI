import { test } from "node:test";
import assert from "node:assert/strict";
import { jobDetail, verdictCard } from "../src/job-detail-model.ts";
import type { JobApproval, JobDetailInput, VerdictTone } from "../src/job-detail-model.ts";

const now = new Date(2026, 11, 26, 12, 0, 0);
const startedAt = new Date(now.getTime() - 4 * 60_000 - 12_000).toISOString();
const endedAt = new Date(now.getTime() - 3 * 60_000).toISOString();

function job(overrides: Partial<JobDetailInput> = {}): JobDetailInput {
  return {
    title: "Find suppliers",
    status: "queued",
    lastStep: null,
    spentPence: 0,
    budgetPence: 0,
    startedAt: null,
    endedAt: null,
    ...overrides,
  };
}

function approval(overrides: Partial<JobApproval> = {}): JobApproval {
  return {
    id: "a1",
    jobId: "j1",
    kind: "spend",
    amountPence: 3500,
    reason: "Spend up to £35.00 on: Book the scaffold hire",
    state: "waiting",
    createdAt: new Date(now.getTime() - 10 * 60_000).toISOString(),
    expiresAt: new Date(now.getTime() + 50 * 60_000).toISOString(),
    answeredAt: null,
    answeredHow: null,
    ...overrides,
  };
}

function words(value: string): string[] {
  return value.trim().split(/\s+/).filter(Boolean);
}

test("every verdict has one heading in its tone and a sentence that adds words", () => {
  const table: Array<[JobDetailInput["status"], string, VerdictTone]> = [
    ["queued", "Waiting", "neutral"],
    ["running", "Running", "accent"],
    ["needs-you", "Needs your yes", "attention"],
    ["stopping", "Stopping", "neutral"],
    ["passed", "Passed", "ok"],
    ["failed", "Failed", "danger"],
    ["stopped", "Stopped", "neutral"],
  ];

  for (const [status, heading, tone] of table) {
    const card = verdictCard(job({ status, lastStep: "Reading the brief" }), now);
    assert.equal(card.heading, heading, status);
    assert.equal(card.tone, tone, status);
    assert.match(card.heading, /^[A-Z][a-z]*(?: [a-z]+)*$/, status);
    assert.match(card.sentence, /^[A-Z][^.!?]*\.$/, status);
    assert.notEqual(card.sentence, card.heading, status);
    assert.notEqual(card.sentence, `${card.heading}.`, status);
    assert.ok(words(card.sentence).length > words(card.heading).length, status);
  }
});

test("a passed job says every check passed and a failed job uses its verdict words", () => {
  assert.equal(verdictCard(job({ status: "passed" }), now).sentence, "Every check passed.");
  assert.equal(
    verdictCard(job({ status: "failed", verdict: "The workshop could not be reached" }), now).sentence,
    "The workshop could not be reached.",
  );
  assert.equal(
    verdictCard(job({ status: "failed", verdict: null }), now).sentence,
    "It did not finish and gave no reason.",
  );
  assert.equal(
    verdictCard(job({ status: "stopped", verdict: "Not approved in time" }), now).sentence,
    "Not approved in time.",
  );
  assert.equal(
    verdictCard(job({ status: "stopped", verdict: null }), now).sentence,
    "You ended it before it finished.",
  );
});

test("running, waiting and needs-you say what is happening or awaited", () => {
  assert.equal(
    verdictCard(job({ status: "running", lastStep: "Reading the brief" }), now).sentence,
    "Reading the brief.",
  );
  assert.equal(
    verdictCard(job({ status: "running", lastStep: null }), now).sentence,
    "Work is under way.",
  );
  const waiting = verdictCard(job({
    status: "needs-you",
    approvals: [approval()],
  }), now);
  assert.equal(waiting.sentence, "It asks for an answer to spend £35.00.");
  assert.doesNotMatch(waiting.sentence.toLowerCase(), /\byes\b/);
  assert.equal(
    verdictCard(job({ status: "needs-you", approvals: [] }), now).sentence,
    "It asks for an answer before it goes on.",
  );
  assert.doesNotMatch(
    verdictCard(job({ status: "queued" }), now).sentence.toLowerCase(),
    /\bwaiting\b/,
  );
});

test("facts show money, time and worker only when known and in that order", () => {
  const card = verdictCard(job({
    status: "passed",
    spentPence: 37,
    budgetPence: 120,
    startedAt,
    endedAt,
    worker: "Workshop helper",
  }), now);
  assert.deepEqual(card.facts, [
    "Spent £0.37 of £1.20",
    "Took 1 minute",
    "Workshop helper",
  ]);
});

test("a job with nothing spent and no limit shows no money part", () => {
  const card = verdictCard(job({ status: "queued", spentPence: 0, budgetPence: 0 }), now);
  assert.deepEqual(card.facts, []);
  assert.equal(card.facts.some((part) => part.includes("£")), false);

  const spentOnly = verdictCard(job({ status: "stopped", spentPence: 150, budgetPence: 0 }), now);
  assert.deepEqual(spentOnly.facts, ["Spent £1.50"]);

  const limitOnly = verdictCard(job({ status: "queued", spentPence: 0, budgetPence: 400 }), now);
  assert.deepEqual(limitOnly.facts, ["Spent £0.00 of £4.00"]);
});

test("facts leave out unknown times, workers and unreadable values", () => {
  const running = verdictCard(job({
    status: "running",
    startedAt,
    spentPence: 0,
    budgetPence: 0,
    model: "local model",
  }), now);
  assert.deepEqual(running.facts, ["Running for 4 minutes", "local model"]);

  const passedWithOpenEnd = verdictCard(job({
    status: "passed",
    startedAt,
    endedAt: null,
    spentPence: 0,
    budgetPence: 0,
    worker: "",
    model: "   ",
  }), now);
  assert.deepEqual(passedWithOpenEnd.facts, []);

  const wrong = verdictCard({
    status: "running",
    lastStep: 42,
    spentPence: "250",
    budgetPence: null,
    startedAt: {},
    endedAt: 12,
    worker: 9,
    model: null,
  } as unknown as JobDetailInput, now);
  assert.equal(wrong.heading, "Running");
  assert.equal(wrong.sentence, "Work is under way.");
  assert.deepEqual(wrong.facts, []);
  assert.doesNotMatch(JSON.stringify(wrong), /NaN|undefined/);
});

test("the worker's name prefers worker over model and the card is pure", () => {
  const input = job({
    status: "passed",
    spentPence: 37,
    budgetPence: 120,
    startedAt,
    endedAt,
    worker: "Site reader",
    model: "local model",
  });
  const snapshot = structuredClone(input);
  const first = verdictCard(input, now);
  const second = verdictCard(input, now);
  assert.deepEqual(first, second);
  assert.deepEqual(input, snapshot);
  assert.deepEqual(first.facts.at(-1), "Site reader");
  assert.equal(verdictCard({ ...input, worker: null }, now).facts.at(-1), "local model");
  assert.throws(() => verdictCard(null as never, now), TypeError);
  assert.throws(() => verdictCard([] as never, now), TypeError);
});

test("the old detail words server tests pin keep their exact form", () => {
  const detail = jobDetail(job({
    status: "passed",
    verdict: "Found three suppliers",
    spentPence: 37,
    budgetPence: 120,
    startedAt,
    endedAt,
  }), now);
  assert.equal(detail.state, "Passed");
  assert.ok(detail.lines.includes("Spent £0.37 of £1.20"));
  assert.match(detail.lines[0] ?? "", /^Took /);
  assert.deepEqual(detail.resultLines, ["Found three suppliers"]);
});
