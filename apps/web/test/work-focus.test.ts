import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  WORK_FOCUS_GONE_LINE,
  parseWorkFocus,
  workApprovalAddress,
  workFocus,
  workFocusFromAddress,
  workJobAddress,
} from "../src/work-focus-model.ts";
import type { JobRow } from "../src/work-model.ts";
import type { Approval } from "../src/work-api.ts";
import { todayLines } from "../src/today-model.ts";

function job(overrides: Partial<JobRow> & Pick<JobRow, "id" | "status">): JobRow {
  return {
    title: overrides.id,
    lane: "research",
    spentPence: 0,
    budgetPence: 1000,
    model: null,
    lastStep: null,
    verdict: null,
    createdAt: "2026-12-25T09:00:00.000Z",
    startedAt: null,
    endedAt: null,
    ...overrides,
  };
}

function approval(id: string): Approval {
  return {
    id,
    jobId: `job-${id}`,
    jobTitle: `Job ${id}`,
    amountPence: 1200,
    reason: "Need a sample.",
    createdAt: "2026-12-25T09:00:00.000Z",
    expiresAt: "2026-12-26T09:00:00.000Z",
  };
}

function source(name: string): string {
  return readFileSync(fileURLToPath(new URL(`../src/${name}`, import.meta.url)), "utf8");
}

test("an approval or job address parses to one pure focus and nothing else does", () => {
  const approvalAddress = workApprovalAddress("approval-1");
  const jobAddress = workJobAddress("job/one two");
  assert.equal(approvalAddress, "/work?approval=approval-1");
  assert.equal(jobAddress, "/work?job=job%2Fone%20two");

  assert.deepEqual(parseWorkFocus(approvalAddress), {
    kind: "approval",
    id: "approval-1",
    address: approvalAddress,
  });
  assert.deepEqual(parseWorkFocus(jobAddress), {
    kind: "job",
    id: "job/one two",
    address: jobAddress,
  });
  assert.deepEqual(parseWorkFocus(workApprovalAddress("a+b")), {
    kind: "approval",
    id: "a+b",
    address: "/work?approval=a%2Bb",
  });

  for (const bad of [
    "/work",
    "/work?",
    "/work?approval=",
    "/work?job=",
    "/work?approval=a&approval=b",
    "/work?approval=a&job=b",
    "/work?approval=a&extra=1",
    "/work?filter=needs-you",
    "/work?approval=a#top",
    "/chat?approval=a",
    null,
    undefined,
    42,
  ]) {
    assert.equal(parseWorkFocus(bad), null, String(bad));
  }
});

test("a waiting approval picks the Needs you segment and its one card", () => {
  const waiting = approval("approval-1");
  const state = workFocus({
    focus: parseWorkFocus(workApprovalAddress(waiting.id)),
    jobs: [job({ id: "running", status: "running" })],
    approvals: [waiting],
  });

  assert.equal(state.kind, "target");
  if (state.kind !== "target") throw new Error("expected target");
  assert.equal(state.filter, "needs-you");
  assert.equal(state.focus.kind, "approval");
  assert.deepEqual(state.card, {
    kind: "approval",
    id: "approval-1",
    key: "approval:approval-1",
  });
  assert.equal(state.line, null);
  assert.equal(
    workFocusFromAddress(workApprovalAddress(waiting.id), [job({ id: "running", status: "running" })], [waiting]).kind,
    "target",
  );
});

test("an approval no longer waiting is gone with one calm line above the list", () => {
  assert.equal(WORK_FOCUS_GONE_LINE, "That one has already been answered.");
  const answered = workFocus({
    focus: parseWorkFocus(workApprovalAddress("approval-1")),
    jobs: [job({ id: "job-1", status: "stopped" })],
    approvals: [],
  });
  assert.deepEqual(answered, {
    kind: "gone",
    focus: { kind: "approval", id: "approval-1", address: "/work?approval=approval-1" },
    filter: null,
    card: null,
    line: WORK_FOCUS_GONE_LINE,
  });

  const loading = workFocus({
    focus: parseWorkFocus(workApprovalAddress("approval-1")),
    jobs: null,
    approvals: null,
  });
  assert.equal(loading.kind, "waiting");
  assert.equal(loading.line, null);

  const none = workFocus({ focus: null, jobs: [], approvals: [] });
  assert.equal(none.kind, "none");
  assert.equal(none.filter, null);
  assert.equal(none.line, null);
});

test("a job picks the segment that holds it and gone when it is not there", () => {
  const statuses: Array<[JobRow["status"], "running" | "needs-you" | "finished"]> = [
    ["queued", "running"],
    ["running", "running"],
    ["stopping", "running"],
    ["needs-you", "needs-you"],
    ["passed", "finished"],
    ["failed", "finished"],
    ["stopped", "finished"],
  ];
  for (const [status, filter] of statuses) {
    const row = job({ id: `job-${status}`, status });
    const state = workFocus({
      focus: parseWorkFocus(workJobAddress(row.id)),
      jobs: [row],
      approvals: [],
    });
    assert.equal(state.kind, "target", status);
    if (state.kind !== "target") continue;
    assert.equal(state.filter, filter, status);
    assert.deepEqual(state.card, { kind: "job", id: row.id, key: `job:${row.id}` }, status);
    assert.equal(state.line, null, status);
  }

  const gone = workFocus({
    focus: parseWorkFocus(workJobAddress("job-missing")),
    jobs: [job({ id: "job-1", status: "running" })],
    approvals: [],
  });
  assert.equal(gone.kind, "gone");
  if (gone.kind !== "gone") throw new Error("expected gone");
  assert.equal(gone.line, WORK_FOCUS_GONE_LINE);
  assert.equal(gone.card, null);
});

test("Today approval and stuck rows carry the Work addresses a notice sends", () => {
  const now = new Date(2026, 11, 25, 12, 0, 0);
  const lines = todayLines({
    approvals: [{
      id: "approval-9",
      jobTitle: "Order the tiles",
      amountPence: 2400,
      expiresAt: new Date(now.getTime() + 60 * 60 * 1000).toISOString(),
    }],
    stuck: [{ id: "job-stuck-9", title: "Slow job", minutes: 90 }],
    jobs: [],
  }, now);

  const approvalLine = lines.find((line) => line.key === "approval:approval-9");
  const stuckLine = lines.find((line) => line.key === "stuck-job-stuck-9");
  assert.equal(approvalLine?.address, workApprovalAddress("approval-9"));
  assert.equal(stuckLine?.address, workJobAddress("job-stuck-9"));
});

test("the Work screen opens on the focused segment, marks once, scrolls and focuses the card", () => {
  const work = source("screens/Work.tsx");
  const app = source("App.tsx");
  const today = source("screens/Today.tsx");

  assert.match(work, /workFocus\(\{ focus, jobs, approvals \}\)/);
  assert.match(work, /setFilter\(focusFilter\)/);
  assert.match(work, /scrollIntoView\(\{ block: "center" \}\)/);
  assert.match(work, /card\.focus\(\{ preventScroll: true \}\)/);
  assert.match(work, /aria-current=\{target \? "true" : undefined\}/);
  assert.match(work, /<JobCard job=\{toJob\(j\)\} current=\{target\}/);
  assert.match(work, /<FinishedJobCard row=\{j\} now=\{now\} current=\{target\}/);
  assert.match(work, /role="status" className="mb-4 text-md lg:text-sm text-text-secondary">\{focusState\.line\}/);
  assert.match(app, /parseWorkFocus\(`\$\{window\.location\.pathname\}\$\{window\.location\.search\}`\)/);
  assert.match(app, /<Work key=\{workVersion\} focus=\{workFocus\} \/>/);
  assert.match(today, /openPath\(line\.address \?\? "\/work"\)/);
});

test("a job that asks for a yes is found at its approval, the one place it is shown", () => {
  const state = workFocusFromAddress(
    "/work?job=ask",
    [{ id: "ask", status: "needs-you" }] as never,
    [{ id: "a1", jobId: "ask" }] as never,
  );
  assert.equal(state.kind, "target");
  assert.deepEqual(state.card, { kind: "approval", id: "a1", key: "approval:a1" });
  const alone = workFocusFromAddress("/work?job=ask", [{ id: "ask", status: "needs-you" }] as never, []);
  assert.deepEqual(alone.card, { kind: "job", id: "ask", key: "job:ask" });
});
