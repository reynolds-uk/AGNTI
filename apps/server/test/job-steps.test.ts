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
  const dir = mkdtempSync(join(tmpdir(), "agnti-job-steps-"));
  const store = new RecordStore({ path: join(dir, "record.sqlite"), now: clock() });
  const jobs = new JobStore(store.db, clock());
  const steps = new StepStore(store.db, clock());
  const done = () => {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  };
  return { store, jobs, steps, done };
}

test("steps are added and read back oldest first with their times", () => {
  const { jobs, steps, done } = open();
  try {
    jobs.create({ id: "j1", title: "Research suppliers", lane: "research", budgetPence: 500 });
    steps.add("j1", "Reading the first page");
    steps.add("j1", "Found three suppliers");
    const got = steps.forJob("j1");
    assert.deepEqual(got.map((s) => s.line), ["Reading the first page", "Found three suppliers"]);
    assert.ok(got[0].at);
    assert.ok(got[1].at > got[0].at);
    assert.deepEqual(steps.forJob("another-job"), []);
  } finally {
    done();
  }
});

test("a line over 300 characters is cut to 299 and an ellipsis", () => {
  const { jobs, steps, done } = open();
  try {
    jobs.create({ id: "j1", title: "Long step", lane: "build", budgetPence: 0 });
    steps.add("j1", "x".repeat(350));
    const [cut] = steps.forJob("j1");
    assert.equal(cut.line.length, 300);
    assert.equal(cut.line, "x".repeat(299) + "…");

    steps.add("j1", "y".repeat(300));
    const kept = steps.forJob("j1")[1];
    assert.equal(kept.line.length, 300);
    assert.equal(kept.line, "y".repeat(300));
  } finally {
    done();
  }
});

test("an empty line is refused", () => {
  const { jobs, steps, done } = open();
  try {
    jobs.create({ id: "j1", title: "No empty step", lane: "research", budgetPence: 0 });
    assert.throws(() => steps.add("j1", ""));
    assert.throws(() => steps.add("j1", "   "));
    assert.deepEqual(steps.forJob("j1"), []);
  } finally {
    done();
  }
});

test("limit keeps only the newest steps, oldest first", () => {
  const { jobs, steps, done } = open();
  try {
    jobs.create({ id: "j1", title: "Many steps", lane: "build", budgetPence: 0 });
    for (let i = 1; i <= 6; i++) steps.add("j1", `step ${i}`);
    assert.deepEqual(steps.forJob("j1", 3).map((s) => s.line), ["step 4", "step 5", "step 6"]);
    assert.deepEqual(steps.forJob("j1").map((s) => s.line), [
      "step 1", "step 2", "step 3", "step 4", "step 5", "step 6",
    ]);
  } finally {
    done();
  }
});

test("the database refuses to change or delete a step", () => {
  const { store, jobs, steps, done } = open();
  try {
    jobs.create({ id: "j1", title: "Keep every step", lane: "build", budgetPence: 0 });
    steps.add("j1", "First step");
    assert.throws(
      () => store.db.prepare("UPDATE job_steps SET line = 'changed' WHERE job_id = ?").run("j1"),
      /never change/,
    );
    assert.throws(
      () => store.db.prepare("DELETE FROM job_steps WHERE job_id = ?").run("j1"),
      /never deleted/,
    );
    assert.deepEqual(steps.forJob("j1").map((s) => s.line), ["First step"]);
  } finally {
    done();
  }
});
