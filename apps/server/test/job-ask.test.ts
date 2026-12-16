import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RecordStore } from "../src/index.ts";
import { JobStore } from "../src/jobs/jobs.ts";
import { ApprovalStore } from "../src/jobs/approvals.ts";
import { startJob } from "../src/jobs/start.ts";

function clock() {
  let t = Date.parse("2026-12-16T09:00:00Z");
  return () => new Date((t += 60_000)).toISOString();
}

function open() {
  const dir = mkdtempSync(join(tmpdir(), "agnti-job-ask-"));
  const store = new RecordStore({ path: join(dir, "record.sqlite"), now: clock() });
  const jobs = new JobStore(store.db, clock());
  const approvals = new ApprovalStore(store.db, clock());
  const done = () => {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  };
  return { store, jobs, approvals, done };
}

test("a job created with an ask reads it back", () => {
  const { jobs, done } = open();
  try {
    const created = jobs.create({
      id: "j1",
      title: "Research suppliers",
      lane: "research",
      ask: "Find three suppliers for the packaging.",
      budgetPence: 500,
    });
    assert.equal(created.ask, "Find three suppliers for the packaging.");
    assert.equal(jobs.get("j1")!.ask, "Find three suppliers for the packaging.");
  } finally {
    done();
  }
});

test("a job created without an ask has null", () => {
  const { jobs, done } = open();
  try {
    const created = jobs.create({
      id: "j2",
      title: "Build the fence",
      lane: "build",
      budgetPence: 0,
    });
    assert.equal(created.ask, null);
    assert.equal(jobs.get("j2")!.ask, null);
  } finally {
    done();
  }
});

test("startJob stores the ask", () => {
  const { jobs, approvals, done } = open();
  try {
    const ask = "Find three suppliers for the packaging.";
    const result = startJob(
      jobs,
      approvals,
      {
        title: "Research suppliers",
        lane: "research",
        ask,
        budgetPence: 0,
      },
      new Date("2026-12-16T09:00:00.000Z"),
    );
    assert.equal(result.job.ask, ask);
    assert.equal(jobs.get(result.job.id)!.ask, ask);
  } finally {
    done();
  }
});
