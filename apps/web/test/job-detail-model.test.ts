import { test } from "node:test";
import assert from "node:assert/strict";
import {
  hasWaitingApproval,
  jobDetail,
  jobDetailStopLook,
  jobDetailVerdictShown,
} from "../src/job-detail-model.ts";
import type { JobApproval, JobDetailInput } from "../src/job-detail-model.ts";

const now = new Date(2026, 11, 16, 12, 0, 0);
const startedAt = new Date(now.getTime() - 4 * 60_000 - 12_000).toISOString();

function job(overrides: Partial<JobDetailInput> = {}): JobDetailInput {
  return {
    title: "Find suppliers",
    status: "queued",
    lastStep: null,
    spentPence: 0,
    budgetPence: 1000,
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
    amountPence: 200,
    reason: "Buy samples",
    state: "waiting",
    createdAt: new Date(2026, 11, 16, 6, 31, 0).toISOString(),
    expiresAt: new Date(2026, 11, 16, 7, 31, 0).toISOString(),
    answeredAt: null,
    answeredHow: null,
    ...overrides,
  };
}

test("each status names its state", () => {
  const statuses: Array<[JobDetailInput["status"], string]> = [
    ["queued", "Waiting to start"],
    ["running", "Working"],
    ["needs-you", "Needs you"],
    ["stopping", "Stopping"],
    ["passed", "Passed"],
    ["failed", "Failed"],
    ["stopped", "Stopped"],
  ];
  for (const [status, state] of statuses) {
    assert.equal(jobDetail(job({ status }), now).state, state, status);
  }
});

test("title passes through", () => {
  assert.equal(jobDetail(job({ title: "Renew the licence" }), now).title, "Renew the licence");
});

test("a job not started shows only its spend", () => {
  const d = jobDetail(job({ spentPence: 0, budgetPence: 1000 }), now);
  assert.deepEqual(d.lines, ["Spent £0.00 of £10.00"]);
});

test("running with a last step the top box shows keeps the now line out of progress", () => {
  const d = jobDetail(
    job({
      status: "running",
      lastStep: "Reading the brief",
      spentPence: 250,
      budgetPence: 1000,
      startedAt,
    }),
    now,
  );
  assert.equal(d.nowLine, null);
  assert.equal(d.timeLine, "Running for 4 minutes");
  assert.equal(d.spendLine, "Spent £2.50 of £10.00");
  assert.deepEqual(d.lines, [
    "Running for 4 minutes",
    "Spent £2.50 of £10.00",
  ]);
});

test("running keeps the now line when the top box does not show its last step", () => {
  const d = jobDetail(
    job({
      status: "running",
      lastStep: "Reading the brief",
      spentPence: 250,
      budgetPence: 1000,
      startedAt,
    }),
    now,
    { verdictShown: false },
  );
  assert.equal(d.nowLine, "Now: Reading the brief");
  assert.equal(d.timeLine, "Running for 4 minutes");
  assert.equal(d.spendLine, "Spent £2.50 of £10.00");
  assert.deepEqual(d.lines, [
    "Now: Reading the brief",
    "Running for 4 minutes",
    "Spent £2.50 of £10.00",
  ]);
});

test("running without a last step leaves out the now line", () => {
  const d = jobDetail(job({ status: "running", startedAt }), now);
  assert.deepEqual(d.lines, ["Running for 4 minutes", "Spent £0.00 of £10.00"]);
});

test("an ended job shows how long it took", () => {
  const endedAt = new Date(new Date(startedAt).getTime() + 65_000).toISOString();
  const d = jobDetail(job({ status: "passed", startedAt, endedAt }), now);
  assert.deepEqual(d.lines, ["Took 1 minute", "Spent £0.00 of £10.00"]);
});

test("stop and redirect controls follow the status", () => {
  assert.equal(jobDetail(job({ status: "queued" }), now).canStop, true);
  assert.equal(jobDetail(job({ status: "running" }), now).canStop, true);
  assert.equal(jobDetail(job({ status: "needs-you" }), now).canStop, true);
  for (const status of ["stopping", "passed", "failed", "stopped"] as const) {
    assert.equal(jobDetail(job({ status }), now).canStop, false, status);
  }
  assert.equal(jobDetail(job({ status: "running" }), now).canRedirect, true);
  for (const status of ["queued", "needs-you", "stopping", "passed", "failed", "stopped"] as const) {
    assert.equal(jobDetail(job({ status }), now).canRedirect, false, status);
  }
});

test("spent share is 0 at nothing spent and half at halfway", () => {
  assert.equal(jobDetail(job({ spentPence: 0, budgetPence: 1000 }), now).spentShare, 0);
  assert.equal(jobDetail(job({ spentPence: 500, budgetPence: 1000 }), now).spentShare, 0.5);
});

test("spent share stays 1 over budget and is 0 with no budget", () => {
  assert.equal(jobDetail(job({ spentPence: 1500, budgetPence: 1000 }), now).spentShare, 1);
  assert.equal(jobDetail(job({ spentPence: 500, budgetPence: 0 }), now).spentShare, 0);
});

test("no approvals gives no approval lines", () => {
  assert.deepEqual(jobDetail(job(), now).approvalLines, []);
  assert.deepEqual(jobDetail(job({ approvals: [] }), now).approvalLines, []);
});

test("a waiting approval names the amount, the ask and the deadline", () => {
  const d = jobDetail(job({ approvals: [approval()] }), now);
  assert.deepEqual(d.approvalLines, ["£2.00 asked at 06:31 · waiting until 07:31"]);
});

test("an approved approval with Face ID names it", () => {
  const d = jobDetail(
    job({
      approvals: [
        approval({
          state: "approved",
          answeredAt: new Date(2026, 11, 16, 6, 33, 0).toISOString(),
          answeredHow: "passkey",
        }),
      ],
    }),
    now,
  );
  assert.deepEqual(d.approvalLines, ["£2.00 approved with Face ID at 06:33"]);
});

test("an approved approval without a passkey has nothing extra", () => {
  const d = jobDetail(
    job({
      approvals: [
        approval({
          state: "approved",
          answeredAt: new Date(2026, 11, 16, 6, 33, 0).toISOString(),
          answeredHow: "session",
        }),
      ],
    }),
    now,
  );
  assert.deepEqual(d.approvalLines, ["£2.00 approved at 06:33"]);
});

test("a declined approval names its time", () => {
  const d = jobDetail(
    job({
      approvals: [
        approval({
          state: "declined",
          answeredAt: new Date(2026, 11, 16, 6, 34, 0).toISOString(),
          answeredHow: "passkey",
        }),
      ],
    }),
    now,
  );
  assert.deepEqual(d.approvalLines, ["£2.00 declined at 06:34"]);
});

test("an expired approval names its deadline", () => {
  const d = jobDetail(job({ approvals: [approval({ state: "expired" })] }), now);
  assert.deepEqual(d.approvalLines, ["£2.00 ran out of time at 07:31"]);
});

test("approval lines run oldest first", () => {
  const later = approval({
    id: "a2",
    createdAt: new Date(2026, 11, 16, 8, 0, 0).toISOString(),
    expiresAt: new Date(2026, 11, 16, 9, 0, 0).toISOString(),
  });
  const earlier = approval();
  const d = jobDetail(job({ approvals: [later, earlier] }), now);
  assert.deepEqual(d.approvalLines, [
    "£2.00 asked at 06:31 · waiting until 07:31",
    "£2.00 asked at 08:00 · waiting until 09:00",
  ]);
});

test("progress and spend are split for named groups while lines keep their order", () => {
  const d = jobDetail(job({
    status: "running",
    lastStep: "Reading the brief",
    spentPence: 250,
    budgetPence: 1000,
    startedAt,
    endedAt: null,
  }), now, { verdictShown: false });
  assert.equal(d.nowLine, "Now: Reading the brief");
  assert.equal(d.timeLine, "Running for 4 minutes");
  assert.equal(d.spendLine, "Spent £2.50 of £10.00");
  assert.deepEqual(d.lines, [d.nowLine, d.timeLine, d.spendLine]);
  assert.deepEqual(d.resultLines, []);
});

test("an ended job splits its verdict into result lines and running jobs ignore any verdict", () => {
  const endedAt = new Date(new Date(startedAt).getTime() + 60_000).toISOString();
  const passed = jobDetail(job({
    status: "passed",
    verdict: "Found three suppliers; The best quote is £1,850",
    startedAt,
    endedAt,
  }), now);
  assert.deepEqual(passed.resultLines, [
    "Found three suppliers",
    "The best quote is £1,850",
  ]);

  const running = jobDetail(job({
    status: "running",
    verdict: "Still working",
    startedAt,
    endedAt: null,
  }), now);
  assert.deepEqual(running.resultLines, []);
});

test("the verdict box shows unless an approval card has taken its place", () => {
  assert.equal(jobDetailVerdictShown(0), true);
  assert.equal(jobDetailVerdictShown(1), false);
  assert.equal(jobDetailVerdictShown(2), false);
  assert.equal(jobDetailVerdictShown(Number.NaN), true);
});

test("Stop is quiet while an approval waits and full danger for a running job with nothing waiting", () => {
  const waiting = [approval()];
  const answered = [approval({ state: "approved" }), approval({ state: "declined" })];
  assert.equal(hasWaitingApproval(waiting), true);
  assert.equal(hasWaitingApproval(answered), false);
  assert.equal(hasWaitingApproval(null), false);

  assert.equal(jobDetailStopLook(job({ status: "running" }), []), "danger");
  assert.equal(jobDetailStopLook(job({ status: "running" }), answered), "danger");
  assert.equal(jobDetailStopLook(job({ status: "queued" }), []), "danger");
  assert.equal(jobDetailStopLook(job({ status: "needs-you" }), waiting), "danger-quiet");
  assert.equal(jobDetailStopLook(job({ status: "needs-you" }), []), "danger-quiet");
  assert.equal(jobDetailStopLook(job({ status: "running" }), waiting), "danger-quiet");
  for (const status of ["stopping", "passed", "failed", "stopped"] as const) {
    assert.equal(jobDetailStopLook(job({ status }), waiting), "danger", status);
  }
});
