import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startHelperApi } from "../../helper/src/api.ts";
import { dryRunner } from "../../helper/src/dry-runner.ts";
import { Dispatch } from "../src/jobs/dispatch.ts";
import { JobStore } from "../src/jobs/jobs.ts";
import type { Job } from "../src/jobs/jobs.ts";
import { RecordStore } from "../src/record/record.ts";
import { tick } from "../src/jobs/runner.ts";
import { makeDispatchInput, runnerJobs } from "../src/jobs/runner-adapter.ts";

// Built at run time so no secret-looking value sits in the file.
const token = "agk_" + "x".repeat(32);
const tokenHash = createHash("sha256").update(token).digest();
const wrongToken = "agk_" + "y".repeat(32);

const dispatchOptions = {
  adapter: { research: "research-adapter", build: "build-adapter" },
  adapterVersion: "1.0.0",
  models: ["model-a"],
  timeLimitSeconds: 600,
  now: new Date("2026-01-01T09:00:00.000Z"),
};

function dispatchInput(job: {
  id: string;
  title: string;
  lane: "research" | "build";
  budgetPence: number;
}) {
  return makeDispatchInput(job as Job, dispatchOptions);
}

async function openLink(runner: ReturnType<typeof dryRunner>) {
  const dir = mkdtempSync(join(tmpdir(), "agnti-link-end-to-end-"));
  const record = new RecordStore({ path: join(dir, "record.sqlite") });
  let at = Date.parse("2026-01-01T09:00:00.000Z");
  const jobs = new JobStore(record.db, () => new Date((at += 1000)).toISOString());
  const api = await startHelperApi({
    host: "127.0.0.1",
    port: 0,
    tokenHash,
    runner,
  });
  return {
    jobs,
    url: api.url,
    async close() {
      await api.close();
      record.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

function isFinished(job: Job): boolean {
  return job.status === "passed" || job.status === "failed" || job.status === "stopped";
}

test("a queued job runs through the helper door to passed with its steps and zero spend", async () => {
  const link = await openLink(dryRunner({ stepMs: 5 }));
  try {
    const id = "job-link-pass";
    link.jobs.create({
      id,
      title: "Research suppliers",
      lane: "research",
      budgetPence: 500,
    });
    const dispatch = new Dispatch({ baseUrl: link.url, token, timeoutMs: 2000 });

    let job = link.jobs.get(id)!;
    for (let i = 0; i < 20 && !isFinished(job); i += 1) {
      await tick(runnerJobs(link.jobs), dispatch, dispatchInput);
      job = link.jobs.get(id)!;
      if (!isFinished(job)) await new Promise((resolve) => setTimeout(resolve, 100));
    }

    assert.equal(isFinished(job), true, "job did not finish within 20 ticks");
    assert.equal(job.status, "passed");
    assert.equal(job.spentPence, 0);
    assert.equal(job.lastStep, "checked");
  } finally {
    await link.close();
  }
});

test("a job stopped part-way through the helper finishes as stopped", async () => {
  const link = await openLink(dryRunner({ stepMs: 500 }));
  try {
    const id = "job-link-stop";
    link.jobs.create({
      id,
      title: "Build a table",
      lane: "build",
      budgetPence: 500,
    });
    const dispatch = new Dispatch({ baseUrl: link.url, token, timeoutMs: 2000 });

    await tick(runnerJobs(link.jobs), dispatch, dispatchInput);
    assert.equal(link.jobs.get(id)!.status, "running");

    link.jobs.stopping(id);
    await tick(runnerJobs(link.jobs), dispatch, dispatchInput);

    const job = link.jobs.get(id)!;
    assert.equal(job.status, "stopped");
    assert.equal(job.verdict, null);
  } finally {
    await link.close();
  }
});

test("a wrong token fails the job with the workshop unreachable", async () => {
  const link = await openLink(dryRunner({ stepMs: 5 }));
  try {
    const id = "job-link-refused";
    link.jobs.create({
      id,
      title: "Research suppliers",
      lane: "research",
      budgetPence: 500,
    });
    const dispatch = new Dispatch({ baseUrl: link.url, token: wrongToken, timeoutMs: 2000 });

    await tick(runnerJobs(link.jobs), dispatch, dispatchInput);

    const job = link.jobs.get(id)!;
    assert.equal(job.status, "failed");
    assert.match(job.verdict ?? "", /^the job runner could not be reached/);
  } finally {
    await link.close();
  }
});
