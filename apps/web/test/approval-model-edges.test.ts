import { test } from "node:test";
import assert from "node:assert/strict";
import { approvalCard } from "../src/approval-model.ts";
import type { ApprovalRequest } from "../src/approval-model.ts";
import { clock, money } from "../src/dates.ts";

const now = new Date(2026, 11, 16, 12, 0, 0);
const askedAt = new Date(2026, 11, 16, 11, 15, 0).toISOString();
const expiresAt = new Date(2026, 11, 16, 14, 30, 0).toISOString();
const top = { mark: "Needs you", asked: clock(new Date(askedAt)) };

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

test("waiting at the exact expiry instant is still answerable", () => {
  const card = approvalCard(request(), new Date(expiresAt));
  assert.equal(card.approveLabel, `Approve ${money(1240)}`);
});

test("waiting one millisecond before expiry is still answerable", () => {
  const justBefore = new Date(Date.parse(expiresAt) - 1);
  const card = approvalCard(request(), justBefore);
  assert.equal(card.declineLabel, "Decline");
});

test("waiting one millisecond after expiry has passed", () => {
  const justAfter = new Date(Date.parse(expiresAt) + 1);
  const card = approvalCard(request(), justAfter);
  assert.equal(card.note, "The time to answer has passed");
  assert.equal(card.tone, "warning");
});

test("approved state wins over a past expiry", () => {
  const later = new Date(Date.parse(expiresAt) + 60_000);
  const card = approvalCard(request({ state: "approved" }), later);
  assert.deepEqual(card, {
    title: "Spend for Find suppliers",
    amount: money(1240),
    reason: "Need a sample",
    approveLabel: null,
    declineLabel: null,
    note: "Approved",
    tone: "quiet",
    top,
  });
});

test("declined state wins over a past expiry", () => {
  const later = new Date(Date.parse(expiresAt) + 60_000);
  const card = approvalCard(request({ state: "declined" }), later);
  assert.equal(card.note, "Declined. Nothing was spent.");
});

test("expired state is expired even before the deadline", () => {
  const earlier = new Date(Date.parse(expiresAt) - 60_000);
  const card = approvalCard(request({ state: "expired" }), earlier);
  assert.equal(card.note, "Expired. Nothing was spent.");
});

test("approved state ignores an unparseable expiry", () => {
  const card = approvalCard(
    request({ state: "approved", expiresAt: "not a date" }),
    now,
  );
  assert.equal(card.note, "Approved");
});

test("empty strings and a zero amount are kept as given", () => {
  const card = approvalCard(
    request({ jobTitle: "", reason: "", amountMinor: 0 }),
    now,
  );
  assert.deepEqual(card, {
    title: "Spend for ",
    amount: money(0),
    reason: "",
    approveLabel: `Approve ${money(0)}`,
    declineLabel: "Decline",
    note: `Answer by ${clock(new Date(expiresAt))}`,
    tone: "quiet",
    top,
  });
});

test("text with spaces, quotes, emoji and non-English letters is kept", () => {
  const jobTitle = "  Buy \"coffee\" ☕ für café — 日本語  ";
  const reason = "It's needed: “quotes” and\nnew lines";
  const card = approvalCard(request({ jobTitle, reason }), now);
  assert.deepEqual(card, {
    title: `Spend for ${jobTitle}`,
    amount: money(1240),
    reason,
    approveLabel: `Approve ${money(1240)}`,
    declineLabel: "Decline",
    note: `Answer by ${clock(new Date(expiresAt))}`,
    tone: "quiet",
    top,
  });
});

test("very long job title and reason are not truncated", () => {
  const jobTitle = "a".repeat(10_000);
  const reason = "b".repeat(10_000);
  const card = approvalCard(request({ jobTitle, reason }), now);
  assert.equal(card.title, `Spend for ${jobTitle}`);
});

test("a negative amount is passed to money", () => {
  const card = approvalCard(request({ amountMinor: -2500 }), now);
  assert.equal(card.amount, money(-2500));
});

test("a missing state falls back to the waiting card", () => {
  const card = approvalCard(
    request({ state: undefined as unknown as ApprovalRequest["state"] }),
    now,
  );
  assert.equal(card.declineLabel, "Decline");
});

test("a number given as jobTitle is turned into text", () => {
  const card = approvalCard(
    request({ jobTitle: 42 as unknown as string }),
    now,
  );
  assert.equal(card.title, "Spend for 42");
});

test("null as the request throws a TypeError", () => {
  assert.throws(
    () => approvalCard(null as unknown as ApprovalRequest, now),
    TypeError,
  );
});

test("the same call twice gives the same card", () => {
  const input = request();
  const first = approvalCard(input, now);
  const second = approvalCard(input, now);
  assert.deepEqual(first, second);
});
