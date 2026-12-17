import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RecordStore } from "../src/index.ts";
import { JobStore } from "../src/jobs/jobs.ts";
import { ApprovalStore } from "../src/jobs/approvals.ts";
import { StepStore } from "../src/jobs/steps.ts";
import { jobDetail } from "../src/http/job-routes.ts";

const EXPIRES = "2026-12-16T10:00:00.000Z";

function clock() {
  let t = Date.parse("2026-12-16T09:00:00Z");
  return () => new Date((t += 60_000)).toISOString();
}

function open() {
  const dir = mkdtempSync(join(tmpdir(), "agnti-job-routes-"));
  const store = new RecordStore({ path: join(dir, "record.sqlite"), now: clock() });
  const jobs = new JobStore(store.db, clock());
  const approvals = new ApprovalStore(store.db, clock());
  const steps = new StepStore(store.db, clock());
  return {
    jobs,
    approvals,
    steps,
    done: () => {
      store.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

test("a job with no approvals is returned with an empty list", () => {
  const { jobs, approvals, steps, done } = open();
  try {
    const created = jobs.create({
      id: "job-1",
      title: "Survey",
      lane: "research",
      budgetPence: 500,
    });
    const result = jobDetail({ jobs, approvals, steps }, "job-1");
    assert.equal(result.status, 200);
    assert.deepEqual(result.body, { job: created, approvals: [], steps: [] });
  } finally {
    done();
  }
});

test("a job with one approval returns the approval", () => {
  const { jobs, approvals, steps, done } = open();
  try {
    jobs.create({
      id: "job-1",
      title: "Survey",
      lane: "research",
      budgetPence: 500,
    });
    const approval = approvals.create({
      id: "appr-1",
      jobId: "job-1",
      amountPence: 250,
      reason: "Run the supplier survey",
      expiresAt: EXPIRES,
    });
    const result = jobDetail({ jobs, approvals, steps }, "job-1");
    assert.equal(result.status, 200);
    assert.deepEqual(result.body, {
      job: jobs.get("job-1"),
      approvals: [approval],
      steps: [],
    });
  } finally {
    done();
  }
});

test("a job's steps are returned in order", () => {
  const { jobs, approvals, steps, done } = open();
  try {
    jobs.create({
      id: "job-1",
      title: "Survey",
      lane: "research",
      budgetPence: 500,
    });
    jobs.start("job-1");
    jobs.step("job-1", "Reading the first page");
    jobs.step("job-1", "Writing the shortlist");
    const result = jobDetail({ jobs, approvals, steps }, "job-1");
    assert.equal(result.status, 200);
    const body = result.body as {
      job: unknown;
      approvals: unknown[];
      steps: Array<{ at: string; line: string }>;
    };
    assert.deepEqual(body.job, jobs.get("job-1"));
    assert.deepEqual(body.approvals, []);
    assert.deepEqual(
      body.steps.map((s) => s.line),
      ["Reading the first page", "Writing the shortlist"],
    );
    for (const s of body.steps) assert.equal(typeof s.at, "string");
  } finally {
    done();
  }
});

test("an unknown well-formed id gives 404", () => {
  const { jobs, approvals, steps, done } = open();
  try {
    const result = jobDetail({ jobs, approvals, steps }, "job-2");
    assert.deepEqual(result, { status: 404, body: { error: "no such job" } });
  } finally {
    done();
  }
});

test("a malformed id gives 404", () => {
  const { jobs, approvals, steps, done } = open();
  try {
    const result = jobDetail({ jobs, approvals, steps }, "../x");
    assert.deepEqual(result, { status: 404, body: { error: "no such job" } });
  } finally {
    done();
  }
});
