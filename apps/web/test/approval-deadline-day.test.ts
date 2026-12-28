import { test } from "node:test";
import assert from "node:assert/strict";
import { approvalCard } from "../src/approval-model.ts";
import type { ApprovalRequest } from "../src/approval-model.ts";

const askedAt = new Date(2026, 11, 27, 8, 56, 0).toISOString();

function request(expiresAt: string, overrides: Partial<ApprovalRequest> = {}): ApprovalRequest {
  return {
    jobTitle: "Fix the gate",
    amountMinor: 2500,
    reason: "The latch is broken.",
    askedAt,
    expiresAt,
    state: "waiting",
    ...overrides,
  };
}

test("a deadline later today keeps the clock time only", () => {
  const now = new Date(2026, 11, 27, 10, 0, 0);
  const card = approvalCard(request(new Date(2026, 11, 27, 16, 30, 0).toISOString()), now);
  assert.equal(card.note, "Answer by 16:30");
  assert.equal(card.tone, "quiet");
});

test("a deadline later today inside the last hour adds the countdown", () => {
  const now = new Date(2026, 11, 27, 16, 18, 0);
  const card = approvalCard(request(new Date(2026, 11, 27, 16, 30, 0).toISOString()), now);
  assert.equal(card.note, "Answer by 16:30, in 12 minutes");
  assert.equal(card.tone, "warning");
});

test("a deadline tomorrow says tomorrow", () => {
  const now = new Date(2026, 11, 27, 20, 0, 0);
  const card = approvalCard(request(new Date(2026, 11, 28, 8, 0, 0).toISOString()), now);
  assert.equal(card.note, "Answer by 08:00 tomorrow");
  assert.equal(card.tone, "quiet");
});

test("a later deadline names the day the way the rest of the app does", () => {
  const now = new Date(2026, 11, 27, 20, 0, 0);
  const later = approvalCard(request(new Date(2026, 11, 29, 8, 0, 0).toISOString()), now);
  assert.equal(later.note, "Answer by 08:00 on the 29th");
  assert.equal(later.tone, "quiet");

  const nextMonth = approvalCard(request(new Date(2027, 0, 2, 8, 0, 0).toISOString()), now);
  assert.equal(nextMonth.note, "Answer by 08:00 on 2nd January");
  assert.equal(nextMonth.tone, "quiet");
});

test("a deadline a minute after midnight is tomorrow, not today", () => {
  const now = new Date(2026, 11, 27, 23, 59, 0);
  const card = approvalCard(request(new Date(2026, 11, 28, 0, 1, 0).toISOString()), now);
  assert.equal(card.note, "Answer by 00:01 tomorrow, in 2 minutes");
  assert.equal(card.tone, "warning");
});

test("a deadline a minute after midnight is today once midnight has passed", () => {
  const now = new Date(2026, 11, 28, 0, 1, 0);
  const card = approvalCard(request(new Date(2026, 11, 28, 0, 3, 0).toISOString()), now);
  assert.equal(card.note, "Answer by 00:03, in 2 minutes");
  assert.equal(card.tone, "warning");
});

test("a deadline a minute either side of midnight says it has passed once it has", () => {
  const beforeMidnight = approvalCard(
    request(new Date(2026, 11, 27, 23, 58, 0).toISOString()),
    new Date(2026, 11, 27, 23, 59, 0),
  );
  assert.equal(beforeMidnight.note, "The time to answer has passed");
  assert.equal(beforeMidnight.tone, "warning");
  assert.doesNotMatch(beforeMidnight.note, /\d{2}:\d{2}/);

  const afterMidnight = approvalCard(
    request(new Date(2026, 11, 28, 0, 0, 0).toISOString()),
    new Date(2026, 11, 28, 0, 1, 0),
  );
  assert.equal(afterMidnight.note, "The time to answer has passed");
  assert.equal(afterMidnight.tone, "warning");
  assert.doesNotMatch(afterMidnight.note, /\d{2}:\d{2}/);
});

test("an unreadable expiry gives no deadline line at all", () => {
  const now = new Date(2026, 11, 27, 10, 0, 0);
  for (const expiresAt of ["", "not a date"]) {
    const card = approvalCard(request(expiresAt), now);
    assert.equal(card.note, "", expiresAt);
    assert.equal(card.tone, "quiet", expiresAt);
  }
});
