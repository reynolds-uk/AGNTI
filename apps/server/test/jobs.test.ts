import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RecordStore } from "../src/index.ts";
import { JobStore } from "../src/jobs/jobs.ts";
import { StepStore } from "../src/jobs/steps.ts";

function clock() {
  let t = Date.parse("2026-12-16T09:00:00Z");
  return () => new Date((t += 60_000)).toISOString();
}

function open() {
  const dir = mkdtempSync(join(tmpdir(), "agnti-jobs-"));
  const store = new RecordStore({ path: join(dir, "record.sqlite"), now: clock() });
  const jobs = new JobStore(store.db, clock());
  const steps = new StepStore(store.db, clock());
  const done = () => {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  };
  return { store, jobs, steps, done };
}

test("a job is created, started, stepped, spent on and finished", () => {
  const { store, jobs, done } = open();
  try {
    const project = store.addProject("Website");
    const created = jobs.create({
      id: "j1",
      title: "Research suppliers",
      lane: "research",
      budgetPence: 500,
      projectId: project,
      model: "small",
    });
    assert.equal(created.status, "queued");
    assert.equal(created.projectId, project);
    assert.equal(created.model, "small");
    assert.equal(created.budgetPence, 500);
    assert.equal(created.spentPence, 0);
    assert.equal(created.startedAt, null);
    assert.equal(created.endedAt, null);

    const started = jobs.start("j1");
    assert.equal(started.status, "running");
    assert.ok(started.startedAt);

    const stepped = jobs.step("j1", "Reading the first page");
    assert.equal(stepped.lastStep, "Reading the first page");

    const spent = jobs.spend("j1", 120);
    assert.equal(spent.spentPence, 120);
    assert.equal(jobs.spend("j1", 80).spentPence, 200);

    const finished = jobs.finish("j1", "passed", "Three suppliers found.");
    assert.equal(finished.status, "passed");
    assert.equal(finished.verdict, "Three suppliers found.");
    assert.ok(finished.endedAt);
    assert.deepEqual(jobs.get("j1"), finished);
  } finally {
    done();
  }
});

test("three steps are all kept, in order", () => {
  const { jobs, steps, done } = open();
  try {
    jobs.create({ id: "j1", title: "Kept steps", lane: "research", budgetPence: 100 });
    jobs.start("j1");
    jobs.step("j1", "Reading the first page");
    jobs.step("j1", "Checking the second page");
    jobs.step("j1", "Writing the shortlist");
    const kept = steps.forJob("j1");
    assert.deepEqual(
      kept.map((s) => s.line),
      ["Reading the first page", "Checking the second page", "Writing the shortlist"],
    );
    for (const s of kept) assert.equal(typeof s.at, "string");
  } finally {
    done();
  }
});

test("list splits jobs into running, needs-you and finished, newest first", () => {
  const { store, jobs, done } = open();
  try {
    jobs.create({ id: "q", title: "Queued", lane: "build", budgetPence: 100 });
    jobs.create({ id: "r", title: "Running", lane: "build", budgetPence: 100 });
    jobs.start("r");
    jobs.create({ id: "n", title: "Needs you", lane: "research", budgetPence: 100 });
    store.db.prepare("UPDATE jobs SET status = 'needs-you' WHERE id = 'n'").run();
    jobs.create({ id: "p", title: "Passed", lane: "research", budgetPence: 100 });
    jobs.finish("p", "passed", "ok");
    jobs.create({ id: "f", title: "Failed", lane: "research", budgetPence: 100 });
    jobs.finish("f", "failed", "no");

    assert.deepEqual(jobs.list("running").map((j) => j.id), ["r", "q"]);
    assert.deepEqual(jobs.list("needs-you").map((j) => j.id), ["n"]);
    assert.deepEqual(jobs.list("finished").map((j) => j.id), ["f", "p"]);
  } finally {
    done();
  }
});

test("the database refuses to delete a job", () => {
  const { store, jobs, done } = open();
  try {
    jobs.create({ id: "j1", title: "Keep me", lane: "build", budgetPence: 0 });
    assert.throws(() => store.db.prepare("DELETE FROM jobs WHERE id = ?").run("j1"), /never deleted/);
    assert.ok(jobs.get("j1"));
  } finally {
    done();
  }
});

test("a finished job cannot start again", () => {
  const { jobs, done } = open();
  try {
    jobs.create({ id: "j1", title: "Done", lane: "build", budgetPence: 100 });
    jobs.start("j1");
    jobs.finish("j1", "stopped", "stopped by owner");
    assert.throws(() => jobs.start("j1"), /cannot restart/);
    assert.equal(jobs.get("j1")!.status, "stopped");
  } finally {
    done();
  }
});

test("a negative spend is refused", () => {
  const { jobs, done } = open();
  try {
    jobs.create({ id: "j1", title: "Budgeted", lane: "research", budgetPence: 100 });
    jobs.spend("j1", 40);
    assert.throws(() => jobs.spend("j1", -1), /cannot be negative/);
    assert.equal(jobs.get("j1")!.spentPence, 40);
  } finally {
    done();
  }
});
