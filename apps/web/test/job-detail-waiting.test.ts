// A job that waits for your yes shows the approval card at the top, without a
// second copy of the ask or its question, and keeps Stop quiet beside the answers.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { approvalCard, approvalReason } from "../src/approval-model.ts";
import type { ApprovalRequest } from "../src/approval-model.ts";
import { jobDetailStopLook, jobDetailVerdictShown } from "../src/job-detail-model.ts";
import type { JobApproval, JobDetailInput } from "../src/job-detail-model.ts";

const NOW = new Date(2026, 11, 27, 7, 5, 0);

function source(name: string): string {
  return readFileSync(fileURLToPath(new URL(`../src/${name}`, import.meta.url)), "utf8");
}

function job(status: JobDetailInput["status"]): JobDetailInput {
  return {
    title: "Book the scaffold hire for the roof repair",
    status,
    lastStep: "Waiting for your yes to spend",
    spentPence: 120,
    budgetPence: 3500,
    startedAt: new Date(NOW.getTime() - 20 * 60_000).toISOString(),
    endedAt: null,
  };
}

function approval(overrides: Partial<JobApproval> = {}): JobApproval {
  return {
    id: "approval-scaffold-1",
    jobId: "job-scaffold",
    kind: "spend",
    amountPence: 3500,
    reason: "Spend up to £35.00 on: Book the scaffold hire for the roof repair",
    state: "waiting",
    createdAt: new Date(2026, 11, 27, 6, 30, 0).toISOString(),
    expiresAt: new Date(2026, 11, 27, 14, 0, 0).toISOString(),
    answeredAt: null,
    answeredHow: null,
    ...overrides,
  };
}

function request(overrides: Partial<ApprovalRequest> = {}): ApprovalRequest {
  return {
    jobTitle: "Book the scaffold hire for the roof repair",
    amountMinor: 3500,
    reason: "Spend up to £35.00 on: Book the scaffold hire for the roof repair",
    askedAt: new Date(2026, 11, 27, 6, 30, 0).toISOString(),
    expiresAt: new Date(2026, 11, 27, 14, 0, 0).toISOString(),
    state: "waiting",
    ...overrides,
  };
}

// Fault: the needs-you verdict box used to sit above the approval card that already says the ask.
test("the sheet leaves out the verdict box while an approval card is shown", () => {
  assert.equal(jobDetailVerdictShown(1), false);
  assert.equal(jobDetailVerdictShown(0), true);

  const detail = source("job-detail.tsx");
  assert.match(detail, /const approvalView = surface\.kind === "one" \|\| surface\.kind === "many"/);
  assert.match(detail, /\{jobDetailVerdictShown\(approvalView\.cards\.length\) && <JobVerdictCard card=\{verdict\} \/>\}/);
  const verdictAt = detail.indexOf("jobDetailVerdictShown(approvalView.cards.length)");
  const approvalsAt = detail.indexOf('<section aria-label="Approvals">');
  assert.ok(verdictAt > 0 && approvalsAt > verdictAt, "the approval card section follows the guarded box");
});

test("the scaffold approval card does not repeat its own question as the reason", () => {
  const card = approvalCard(request(), NOW);
  assert.equal(card.reason, "");
  assert.equal(
    approvalReason(
      "Book the scaffold hire for the roof repair",
      3500,
      "Spend up to £35.00 on: Book the scaffold hire for the roof repair",
    ),
    "",
  );
  assert.equal(
    approvalReason(
      "Book the scaffold hire for the roof repair",
      3500,
      "Two firms need a deposit before they will hold the scaffold.",
    ),
    "Two firms need a deposit before they will hold the scaffold.",
  );
  assert.equal(
    approvalReason("Book the scaffold hire for the roof repair", 3500, ""),
    "",
  );
});

test("Work and the sheet hand the approval card only the reason it should draw", () => {
  const work = source("work.tsx");
  assert.match(work, /why: approvalReason\(a\.jobTitle, a\.amountPence, a\.reason\)/);
  assert.match(work, /\{a\.why\.trim\(\) !== "" && \(/);

  const detail = source("job-detail.tsx");
  assert.match(detail, /<ApprovalCard a=\{approvalFor\(a, a\.spentPence\)\}/);
  assert.match(detail, /onApprove=\{\(\) => \{ void onAnswer\?\.\(a\.id, "approve"\); \}\}/);
  assert.match(detail, /onRefuse=\{\(\) => \{ void onAnswer\?\.\(a\.id, "decline"\); \}\}/);
});

// Fault: Stop stayed a full-width red button beside the approval answers.
test("Stop is quiet and not full width while an approval waits, and unchanged for a running job", () => {
  assert.equal(jobDetailStopLook(job("needs-you"), [approval()]), "danger-quiet");
  assert.equal(jobDetailStopLook(job("running"), []), "danger");
  assert.equal(jobDetailStopLook(job("running"), [approval({ state: "approved" })]), "danger");

  const detail = source("job-detail.tsx");
  assert.match(detail, /const stopLook = jobDetailStopLook\(detailJob, approvals\);/);
  assert.match(detail, /look=\{stopLook\} waiting=\{busy\} onClick=\{\(\) => setConfirming\(true\)\}/);
  assert.match(detail, /stopLook === "danger-quiet" \? "flex justify-end lg:contents" : "contents"/);
  assert.match(detail, /<Dialog open=\{confirming\} danger title="Stop this job\?"/);
  assert.match(detail, /onAction=\{\(\) => \{ void stop\(\); \}\}/);
});
