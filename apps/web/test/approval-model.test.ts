import { test } from "node:test";
import assert from "node:assert/strict";
import { approvalCard } from "../src/approval-model.ts";
import type { ApprovalRequest } from "../src/approval-model.ts";
import { clock, money } from "../src/dates.ts";

const now = new Date(2026, 11, 16, 12, 0, 0);
const askedAt = new Date(2026, 11, 16, 11, 15, 0).toISOString();
const expiresAt = new Date(2026, 11, 16, 14, 30, 0).toISOString();

function request(overrides: Partial<ApprovalRequest> = {}): ApprovalRequest {
  return {
    jobTitle: "Find suppliers",
    amountMinor: 1240,
    reason: "Need a sample",
    askedAt,
    expiresAt,
    state: "waiting",
    ...overrides,
  };
}

test("waiting and not expired shows both labels and the deadline", () => {
  const card = approvalCard(request(), now);
  const amount = money(1240);
  assert.equal(card.title, "Spend for Find suppliers");
  assert.equal(card.amount, amount);
  assert.equal(card.reason, "Need a sample");
  assert.equal(card.approveLabel, `Approve ${amount}`);
  assert.equal(card.declineLabel, "Decline");
  assert.equal(card.note, `Answer by ${clock(new Date(expiresAt))}`);
  assert.equal(card.tone, "quiet");
  assert.deepEqual(card.top, { mark: "Needs you", asked: clock(new Date(askedAt)) });
});

test("amount text equals money(amountMinor)", () => {
  for (const pence of [0, 5, 99, 1240, 123456]) {
    const card = approvalCard(request({ amountMinor: pence }), now);
    assert.equal(card.amount, money(pence));
  }
});

test("waiting one minute past expiry says the time to answer has passed", () => {
  const past = new Date(new Date(expiresAt).getTime() + 60_000);
  const card = approvalCard(request(), past);
  assert.equal(card.approveLabel, null);
  assert.equal(card.declineLabel, null);
  assert.equal(card.note, "The time to answer has passed");
  assert.equal(card.tone, "warning");
});

test("expired state has no labels", () => {
  const card = approvalCard(request({ state: "expired" }), now);
  assert.equal(card.approveLabel, null);
  assert.equal(card.declineLabel, null);
  assert.equal(card.note, "Expired. Nothing was spent.");
});

test("approved state has no labels", () => {
  const card = approvalCard(request({ state: "approved" }), now);
  assert.equal(card.approveLabel, null);
  assert.equal(card.declineLabel, null);
  assert.equal(card.note, "Approved");
});

test("declined state has no labels", () => {
  const card = approvalCard(request({ state: "declined" }), now);
  assert.equal(card.approveLabel, null);
  assert.equal(card.declineLabel, null);
  assert.equal(card.note, "Declined. Nothing was spent.");
});
