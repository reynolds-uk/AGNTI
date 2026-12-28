import { test } from "node:test";
import assert from "node:assert/strict";
import { approvalCard } from "../src/approval-model.ts";
import type { ApprovalRequest } from "../src/approval-model.ts";
import { clock } from "../src/dates.ts";

const askedAt = new Date(2026, 11, 16, 11, 15, 0).toISOString();
const now = new Date(2026, 11, 16, 12, 0, 0);

function request(expiresAt: Date, overrides: Partial<ApprovalRequest> = {}): ApprovalRequest {
  return {
    jobTitle: "Check the roof tile quotes",
    amountMinor: 1800,
    reason: "Two suppliers need a deposit before they will hold the tiles.",
    askedAt,
    expiresAt: expiresAt.toISOString(),
    state: "waiting",
    ...overrides,
  };
}

test("the top row shows only the needs-you mark and when it was asked", () => {
  const card = approvalCard(request(new Date(2026, 11, 16, 14, 0, 0)), now);
  assert.deepEqual(card.top, { mark: "Needs you", asked: clock(new Date(askedAt)) });
});

test("more than an hour left shows the deadline quietly with no countdown", () => {
  const card = approvalCard(request(new Date(2026, 11, 16, 14, 0, 0)), now);
  assert.equal(card.note, "Answer by 14:00");
  assert.equal(card.tone, "quiet");
});

test("exactly an hour left is not under an hour", () => {
  const card = approvalCard(request(new Date(2026, 11, 16, 13, 0, 0)), now);
  assert.equal(card.note, "Answer by 13:00");
  assert.equal(card.tone, "quiet");
});

test("under an hour left warns and adds the minutes remaining", () => {
  const card = approvalCard(request(new Date(2026, 11, 16, 12, 25, 0)), now);
  assert.equal(card.note, "Answer by 12:25, in 25 minutes");
  assert.equal(card.tone, "warning");
});

test("one minute left uses the singular minute", () => {
  const card = approvalCard(request(new Date(2026, 11, 16, 12, 1, 0)), now);
  assert.equal(card.note, "Answer by 12:01, in 1 minute");
  assert.equal(card.tone, "warning");
});

test("under a minute left says in less than a minute", () => {
  const card = approvalCard(request(new Date(2026, 11, 16, 12, 0, 30)), now);
  assert.equal(card.note, "Answer by 12:00, in less than a minute");
  assert.equal(card.tone, "warning");
});

test("already past says the time to answer has passed, in warning, with no countdown", () => {
  const card = approvalCard(request(new Date(2026, 11, 16, 11, 55, 0)), now);
  assert.equal(card.note, "The time to answer has passed");
  assert.equal(card.tone, "warning");
  assert.equal(card.approveLabel, null);
  assert.equal(card.declineLabel, null);
});

test("approved, declined and expired states keep their unchanged lines", () => {
  const expires = new Date(2026, 11, 16, 14, 0, 0);
  for (const [state, note] of [
    ["approved", "Approved"],
    ["declined", "Declined. Nothing was spent."],
    ["expired", "Expired. Nothing was spent."],
  ] as const) {
    const card = approvalCard(request(expires, { state }), now);
    assert.equal(card.note, note, state);
    assert.equal(card.tone, "quiet", state);
    assert.deepEqual(card.top, { mark: "Needs you", asked: clock(new Date(askedAt)) }, state);
  }
});
