import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { approvalCard } from "../src/approval-model.ts";
import { jobDetail, jobDetailApprovals } from "../src/job-detail-model.ts";
import type { JobApproval, JobDetailInput } from "../src/job-detail-model.ts";

const now = new Date(2026, 11, 26, 23, 35, 0);

function job(overrides: Partial<JobDetailInput> = {}): JobDetailInput {
  return {
    title: "Book the scaffold hire",
    status: "needs-you",
    lastStep: "Waiting for your yes to spend",
    spentPence: 120,
    budgetPence: 3500,
    startedAt: new Date(now.getTime() - 20 * 60_000).toISOString(),
    endedAt: null,
    ...overrides,
  };
}

function approval(overrides: Partial<JobApproval> = {}): JobApproval {
  return {
    id: "approval-scaffold-1",
    jobId: "job-scaffold",
    kind: "spend",
    amountPence: 3500,
    reason: "Spend up to £35.00 on: Book the scaffold hire",
    state: "waiting",
    createdAt: new Date(2026, 11, 26, 23, 30, 0).toISOString(),
    expiresAt: new Date(2026, 11, 27, 8, 0, 0).toISOString(),
    answeredAt: null,
    answeredHow: null,
    ...overrides,
  };
}

function source(name: string): string {
  return readFileSync(fileURLToPath(new URL(`../src/${name}`, import.meta.url)), "utf8");
}

test("a waiting approval is a card with both answers when the sheet can answer", () => {
  const view = jobDetailApprovals(job(), [approval()], now, true);
  assert.equal(view.lines.length, 0);
  assert.equal(view.cards.length, 1);
  const card = view.cards[0];
  assert.equal(card.id, "approval-scaffold-1");
  assert.equal(card.jobTitle, "Book the scaffold hire");
  assert.equal(card.amountPence, 3500);
  assert.equal(card.reason, "Spend up to £35.00 on: Book the scaffold hire");
  assert.equal(card.spentPence, 120);

  const drawn = approvalCard({
    jobTitle: card.jobTitle,
    amountMinor: card.amountPence,
    reason: card.reason,
    askedAt: card.createdAt,
    expiresAt: card.expiresAt,
    state: "waiting",
  }, now);
  assert.equal(drawn.approveLabel, "Approve £35.00");
  assert.equal(drawn.declineLabel, "Decline");
});

test("approved, declined and expired approvals stay quiet lines even when the sheet can answer", () => {
  const answered = [
    approval({
      id: "a-approved",
      state: "approved",
      answeredAt: new Date(2026, 11, 26, 23, 32, 0).toISOString(),
      answeredHow: "passkey",
    }),
    approval({
      id: "a-declined",
      state: "declined",
      answeredAt: new Date(2026, 11, 26, 23, 33, 0).toISOString(),
    }),
    approval({
      id: "a-expired",
      state: "expired",
      expiresAt: new Date(2026, 11, 26, 23, 34, 0).toISOString(),
    }),
  ];
  const view = jobDetailApprovals(job({ approvals: answered }), answered, now, true);
  assert.equal(view.cards.length, 0);
  assert.deepEqual(view.lines, [
    "£35.00 approved with Face ID at 23:32",
    "£35.00 declined at 23:33",
    "£35.00 ran out of time at 23:34",
  ]);
});

test("with no handler a waiting approval stays a quiet line only", () => {
  const waiting = [approval()];
  const view = jobDetailApprovals(job({ approvals: waiting }), waiting, now, false);
  assert.equal(view.cards.length, 0);
  assert.deepEqual(view.lines, ["£35.00 asked at 23:30 · waiting until 08:00 tomorrow"]);
  assert.deepEqual(view.lines, jobDetail(job({ approvals: waiting }), now).approvalLines);
});

test("a waiting time names tomorrow or the day when it ends on another day", () => {
  const sameDay = jobDetail(job({
    approvals: [approval({ expiresAt: new Date(2026, 11, 26, 23, 50, 0).toISOString() })],
  }), now);
  assert.deepEqual(sameDay.approvalLines, [
    "£35.00 asked at 23:30 · waiting until 23:50",
  ]);

  const tomorrow = jobDetail(job({ approvals: [approval()] }), now);
  assert.deepEqual(tomorrow.approvalLines, [
    "£35.00 asked at 23:30 · waiting until 08:00 tomorrow",
  ]);

  const later = jobDetail(job({
    approvals: [approval({ expiresAt: new Date(2026, 11, 28, 8, 0, 0).toISOString() })],
  }), now);
  assert.deepEqual(later.approvalLines, [
    "£35.00 asked at 23:30 · waiting until 08:00 on the 28th",
  ]);

  const nextMonth = jobDetail(job({
    approvals: [approval({ expiresAt: new Date(2027, 0, 2, 8, 0, 0).toISOString() })],
  }), now);
  assert.deepEqual(nextMonth.approvalLines, [
    "£35.00 asked at 23:30 · waiting until 08:00 on 2nd January",
  ]);
});

test("the sheet draws ApprovalCard from Work and hands Work its answer and answering state", () => {
  const detail = source("job-detail.tsx");
  assert.match(detail, /import\s*\{[^}]*\bApprovalCard\b[^}]*\}\s*from\s*"\.\/work\.tsx"/);
  assert.match(detail, /<ApprovalCard\b/);
  assert.match(detail, /onAnswer\?:/);
  assert.match(detail, /answering\?:/);
  assert.doesNotMatch(detail, /answerApproval/);

  const work = source("screens/Work.tsx");
  assert.match(work, /<JobDetailSheet[\s\S]*?onAnswer=\{answer\}[\s\S]*?answering=\{answering\}/);

  const gallery = source("gallery/job-detail-entries.tsx");
  assert.match(gallery, /<JobDetailSheet[\s\S]*?onAnswer=/);
});
