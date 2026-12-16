import { test } from "node:test";
import assert from "node:assert/strict";
import { checkApproval, decide } from "../src/approval.ts";
import type { ApprovalRequest } from "../src/approval.ts";

const good = (): ApprovalRequest => ({
  id: "spend-001",
  jobId: "job-abc-123",
  kind: "spend",
  amountMinor: 2500,
  currency: "GBP",
  reason: "Buy a domain name for the project.",
  createdAt: "2026-12-16T09:00:00.000Z",
  expiresAt: "2026-12-16T10:00:00.000Z",
});

test("a good request passes", () => {
  const r = good();
  assert.deepEqual(checkApproval(r), { ok: true, request: r });
});

test("each check broken once fails", () => {
  const bad = (patch: Record<string, unknown>) => {
    const out = checkApproval({ ...good(), ...patch });
    assert.equal(out.ok, false);
    if (!out.ok) assert.ok(out.errors.length > 0);
  };

  bad({ id: "ab" });
  bad({ id: "Bad_ID" });
  bad({ id: "a".repeat(65) });
  bad({ jobId: "ab" });
  bad({ jobId: "Bad_ID" });
  bad({ jobId: "a".repeat(65) });
  bad({ kind: "refund" });
  bad({ amountMinor: 0 });
  bad({ amountMinor: 100001 });
  bad({ amountMinor: 12.5 });
  bad({ currency: "USD" });
  bad({ reason: "" });
  bad({ reason: "a".repeat(301) });
  bad({ reason: "line one\nline two" });
  bad({ createdAt: "yesterday" });
  bad({ expiresAt: "tomorrow" });
  bad({ expiresAt: "2026-12-16T09:00:00.000Z" });
  bad({ expiresAt: "2026-12-16T08:00:00.000Z" });
  bad({ extra: true });
  assert.deepEqual(checkApproval({ ...good(), unknown: 1 }).ok, false);
  assert.equal(checkApproval(null).ok, false);
  assert.equal(checkApproval([]).ok, false);
});

test("approve before expiry becomes approved", () => {
  const r = good();
  assert.equal(decide("waiting", "approve", "2026-12-16T09:30:00.000Z", r), "approved");
});

test("decline before expiry becomes declined", () => {
  const r = good();
  assert.equal(decide("waiting", "decline", "2026-12-16T09:30:00.000Z", r), "declined");
});

test("too late is expired, whatever the answer", () => {
  const r = good();
  assert.equal(decide("waiting", "approve", "2026-12-16T10:00:00.000Z", r), "expired");
  assert.equal(decide("waiting", "decline", "2026-12-16T10:00:00.000Z", r), "expired");
  assert.equal(decide("waiting", "approve", "2026-12-16T10:00:01.000Z", r), "expired");
});

test("a second answer changes nothing", () => {
  const r = good();
  assert.equal(decide("approved", "decline", "2026-12-16T09:30:00.000Z", r), "approved");
  assert.equal(decide("declined", "approve", "2026-12-16T09:30:00.000Z", r), "declined");
  assert.equal(decide("expired", "approve", "2026-12-16T09:30:00.000Z", r), "expired");
});
