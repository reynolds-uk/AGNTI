import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RecordStore } from "../src/index.ts";
import { JobStore } from "../src/jobs/jobs.ts";

function clock() {
  let t = Date.parse("2026-12-16T09:00:00Z");
  return () => new Date((t += 60_000)).toISOString();
}

function open() {
  const dir = mkdtempSync(join(tmpdir(), "agnti-job-states-"));
  const store = new RecordStore({ path: join(dir, "record.sqlite"), now: clock() });
  const jobs = new JobStore(store.db, clock());
  const done = () => {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  };
  return { store, jobs, done };
}

test("waitFor moves a queued or running job to needs-you", () => {
  const { jobs, done } = open();
  try {
    jobs.create({ id: "q", title: "Queued", lane: "research", budgetPence: 100 });
    const waitingFromQueued = jobs.waitFor("q", "I need your yes before I ask the supplier");
    assert.equal(waitingFromQueued.status, "needs-you");
    assert.equal(waitingFromQueued.lastStep, "I need your yes before I ask the supplier");

    jobs.create({ id: "r", title: "Running", lane: "build", budgetPence: 100 });
    jobs.start("r");
    const waitingFromRunning = jobs.waitFor("r", "x".repeat(250));
    assert.equal(waitingFromRunning.status, "needs-you");
    assert.equal(waitingFromRunning.lastStep, "x".repeat(200));
  } finally {
    done();
  }
});

test("release moves a waiting job back to queued", () => {
  const { jobs, done } = open();
  try {
    jobs.create({ id: "j1", title: "Waiting", lane: "research", budgetPence: 100 });
    jobs.waitFor("j1", "Your yes please");
    const released = jobs.release("j1");
    assert.equal(released.status, "queued");
    assert.equal(jobs.get("j1")!.status, "queued");
  } finally {
    done();
  }
});

test("stopping moves queued, running and waiting jobs to stopping", () => {
  const { jobs, done } = open();
  try {
    jobs.create({ id: "q", title: "Queued", lane: "research", budgetPence: 100 });
    assert.equal(jobs.stopping("q").status, "stopping");

    jobs.create({ id: "r", title: "Running", lane: "build", budgetPence: 100 });
    jobs.start("r");
    assert.equal(jobs.stopping("r").status, "stopping");

    jobs.create({ id: "n", title: "Waiting", lane: "research", budgetPence: 100 });
    jobs.waitFor("n", "Your yes please");
    assert.equal(jobs.stopping("n").status, "stopping");
  } finally {
    done();
  }
});

test("refused moves throw and leave the job as it was", () => {
  const { jobs, done } = open();
  try {
    jobs.create({ id: "run", title: "Running", lane: "build", budgetPence: 100 });
    jobs.start("run");
    assert.throws(() => jobs.release("run"), Error);
    assert.equal(jobs.get("run")!.status, "running");

    jobs.create({ id: "done", title: "Done", lane: "build", budgetPence: 100 });
    jobs.finish("done", "passed", "ok");
    assert.throws(() => jobs.waitFor("done", "wait"), Error);
    assert.throws(() => jobs.release("done"), Error);
    assert.throws(() => jobs.stopping("done"), Error);
    assert.equal(jobs.get("done")!.status, "passed");

    jobs.create({ id: "queued", title: "Queued", lane: "research", budgetPence: 100 });
    assert.throws(() => jobs.release("queued"), Error);
    assert.equal(jobs.get("queued")!.status, "queued");

    assert.throws(() => jobs.waitFor("missing", "wait"), /no job missing/);
  } finally {
    done();
  }
});

test("list needs-you finds a waiting job", () => {
  const { jobs, done } = open();
  try {
    jobs.create({ id: "waiting", title: "Waiting", lane: "research", budgetPence: 100 });
    jobs.waitFor("waiting", "Your yes please");
    jobs.create({ id: "other", title: "Queued", lane: "build", budgetPence: 100 });

    assert.deepEqual(jobs.list("needs-you").map((j) => j.id), ["waiting"]);
    assert.deepEqual(jobs.list("running").map((j) => j.id), ["other"]);
  } finally {
    done();
  }
});

test("a stopping job can be finished as stopped", () => {
  const { jobs, done } = open();
  try {
    jobs.create({ id: "j1", title: "Stop me", lane: "build", budgetPence: 100 });
    jobs.start("j1");
    assert.equal(jobs.stopping("j1").status, "stopping");
    const finished = jobs.finish("j1", "stopped", "stopped by owner");
    assert.equal(finished.status, "stopped");
    assert.equal(finished.verdict, "stopped by owner");
    assert.ok(finished.endedAt);
    assert.deepEqual(jobs.list("finished").map((j) => j.id), ["j1"]);
  } finally {
    done();
  }
});
