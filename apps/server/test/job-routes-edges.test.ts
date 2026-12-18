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
  const dir = mkdtempSync(join(tmpdir(), "agnti-job-routes-edges-"));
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

test("an empty id gives 404", () => {
  const { jobs, approvals, steps, done } = open();
  try {
    const result = jobDetail({ jobs, approvals, steps }, "");
    assert.deepEqual(result, { status: 404, body: { error: "no such job" } });
  } finally {
    done();
  }
});

test("an id padded with spaces gives 404 even when the bare id exists", () => {
  const { jobs, approvals, steps, done } = open();
  try {
    jobs.create({ id: "job-1", title: "Survey", lane: "research", budgetPence: 500 });
    const result = jobDetail({ jobs, approvals, steps }, " job-1 ");
    assert.deepEqual(result, { status: 404, body: { error: "no such job" } });
  } finally {
    done();
  }
});

test("a three-character id is accepted at the lower length boundary", () => {
  const { jobs, approvals, steps, done } = open();
  try {
    jobs.create({ id: "abc", title: "Survey", lane: "research", budgetPence: 500 });
    const result = jobDetail({ jobs, approvals, steps }, "abc");
    assert.equal(result.status, 200);
  } finally {
    done();
  }
});

test("a 64-character id is accepted at the upper length boundary", () => {
  const { jobs, approvals, steps, done } = open();
  try {
    const id = "a".repeat(64);
    jobs.create({ id, title: "Survey", lane: "research", budgetPence: 500 });
    const result = jobDetail({ jobs, approvals, steps }, id);
    assert.equal(result.status, 200);
  } finally {
    done();
  }
});

test("a two-character id gives 404 even when a job has it", () => {
  const { jobs, approvals, steps, done } = open();
  try {
    jobs.create({ id: "ab", title: "Survey", lane: "research", budgetPence: 500 });
    const result = jobDetail({ jobs, approvals, steps }, "ab");
    assert.deepEqual(result, { status: 404, body: { error: "no such job" } });
  } finally {
    done();
  }
});

test("a 65-character id gives 404 even when a job has it", () => {
  const { jobs, approvals, steps, done } = open();
  try {
    const id = "a".repeat(65);
    jobs.create({ id, title: "Survey", lane: "research", budgetPence: 500 });
    const result = jobDetail({ jobs, approvals, steps }, id);
    assert.deepEqual(result, { status: 404, body: { error: "no such job" } });
  } finally {
    done();
  }
});

test("an uppercase id gives 404 even when a job has it", () => {
  const { jobs, approvals, steps, done } = open();
  try {
    jobs.create({ id: "Job-1", title: "Survey", lane: "research", budgetPence: 500 });
    const result = jobDetail({ jobs, approvals, steps }, "Job-1");
    assert.deepEqual(result, { status: 404, body: { error: "no such job" } });
  } finally {
    done();
  }
});

test("a new-shape id is returned with 200", () => {
  const { jobs, approvals, steps, done } = open();
  try {
    const id = "job-20261217-0900-abcdef";
    jobs.create({ id, title: "Survey", lane: "research", budgetPence: 500 });
    const result = jobDetail({ jobs, approvals, steps }, id);
    assert.equal(result.status, 200);
  } finally {
    done();
  }
});

test("a 24-character id with a look-alike character still matches the old shape and gives 200", () => {
  const { jobs, approvals, steps, done } = open();
  try {
    const id = "job-20261217-0900-abcde0";
    jobs.create({ id, title: "Survey", lane: "research", budgetPence: 500 });
    const result = jobDetail({ jobs, approvals, steps }, id);
    assert.equal(result.status, 200);
  } finally {
    done();
  }
});

test("a very long id gives 404", () => {
  const { jobs, approvals, steps, done } = open();
  try {
    const result = jobDetail({ jobs, approvals, steps }, "a".repeat(10_000));
    assert.deepEqual(result, { status: 404, body: { error: "no such job" } });
  } finally {
    done();
  }
});

test("wrong-typed ids give 404", () => {
  const { jobs, approvals, steps, done } = open();
  try {
    for (const id of [null, 123, { id: "job-1" }]) {
      const result = jobDetail({ jobs, approvals, steps }, id as unknown as string);
      assert.deepEqual(result, { status: 404, body: { error: "no such job" } });
    }
  } finally {
    done();
  }
});

test("approvals belonging to another job are not returned", () => {
  const { jobs, approvals, steps, done } = open();
  try {
    jobs.create({ id: "job-1", title: "Survey", lane: "research", budgetPence: 500 });
    jobs.create({ id: "job-2", title: "Build", lane: "build", budgetPence: 500 });
    approvals.create({
      id: "appr-2",
      jobId: "job-2",
      amountPence: 100,
      reason: "Other job",
      expiresAt: EXPIRES,
    });
    const result = jobDetail({ jobs, approvals, steps }, "job-1");
    assert.deepEqual((result.body as { approvals: unknown[] }).approvals, []);
  } finally {
    done();
  }
});

test("steps belonging to another job are not returned", () => {
  const { jobs, approvals, steps, done } = open();
  try {
    jobs.create({ id: "job-1", title: "Survey", lane: "research", budgetPence: 500 });
    jobs.create({ id: "job-2", title: "Build", lane: "build", budgetPence: 500 });
    steps.add("job-2", "Step on the other job");
    const result = jobDetail({ jobs, approvals, steps }, "job-1");
    assert.deepEqual((result.body as { steps: unknown[] }).steps, []);
  } finally {
    done();
  }
});

test("approvals are returned in the order they were created, even with out-of-order ids", () => {
  const { jobs, approvals, steps, done } = open();
  try {
    jobs.create({ id: "job-1", title: "Survey", lane: "research", budgetPence: 500 });
    approvals.create({
      id: "appr-9",
      jobId: "job-1",
      amountPence: 100,
      reason: "First",
      expiresAt: EXPIRES,
    });
    approvals.create({
      id: "appr-1",
      jobId: "job-1",
      amountPence: 200,
      reason: "Second",
      expiresAt: EXPIRES,
    });
    const result = jobDetail({ jobs, approvals, steps }, "job-1");
    const body = result.body as { approvals: Array<{ id: string }> };
    assert.deepEqual(
      body.approvals.map((a) => a.id),
      ["appr-9", "appr-1"],
    );
  } finally {
    done();
  }
});

test("text with spaces, quotes, emoji and non-English letters is returned unchanged", () => {
  const { jobs, approvals, steps, done } = open();
  try {
    const title = `Café "survey" — 東京 🚀`;
    const reason = `Naïve 'spend' — £250 for caña`;
    jobs.create({ id: "job-1", title, lane: "research", budgetPence: 500 });
    jobs.start("job-1");
    steps.add("job-1", title);
    approvals.create({
      id: "appr-1",
      jobId: "job-1",
      amountPence: 500,
      reason,
      expiresAt: EXPIRES,
    });
    const result = jobDetail({ jobs, approvals, steps }, "job-1");
    const body = result.body as {
      job: { title: string };
      approvals: Array<{ reason: string }>;
      steps: Array<{ line: string }>;
    };
    assert.equal(body.job.title, title);
    assert.equal(body.approvals[0].reason, reason);
    assert.equal(body.steps[0].line, title);
  } finally {
    done();
  }
});

test("a step line of 300 characters is kept whole", () => {
  const { jobs, approvals, steps, done } = open();
  try {
    jobs.create({ id: "job-1", title: "Survey", lane: "research", budgetPence: 500 });
    jobs.start("job-1");
    const line = "x".repeat(300);
    steps.add("job-1", line);
    const result = jobDetail({ jobs, approvals, steps }, "job-1");
    const body = result.body as { steps: Array<{ line: string }> };
    assert.equal(body.steps[0].line, line);
  } finally {
    done();
  }
});

test("a step line of 301 characters is shortened to 299 characters and an ellipsis", () => {
  const { jobs, approvals, steps, done } = open();
  try {
    jobs.create({ id: "job-1", title: "Survey", lane: "research", budgetPence: 500 });
    jobs.start("job-1");
    steps.add("job-1", "x".repeat(301));
    const result = jobDetail({ jobs, approvals, steps }, "job-1");
    const body = result.body as { steps: Array<{ line: string }> };
    assert.equal(body.steps[0].line, `${"x".repeat(299)}…`);
  } finally {
    done();
  }
});

test("the same call twice gives the same answer", () => {
  const { jobs, approvals, steps, done } = open();
  try {
    jobs.create({ id: "job-1", title: "Survey", lane: "research", budgetPence: 500 });
    approvals.create({
      id: "appr-1",
      jobId: "job-1",
      amountPence: 250,
      reason: "Run the survey",
      expiresAt: EXPIRES,
    });
    const deps = { jobs, approvals, steps };
    const first = jobDetail(deps, "job-1");
    const second = jobDetail(deps, "job-1");
    assert.deepEqual(second, first);
  } finally {
    done();
  }
});
