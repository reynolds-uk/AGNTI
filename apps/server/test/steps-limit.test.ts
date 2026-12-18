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
  const dir = mkdtempSync(join(tmpdir(), "agnti-steps-limit-"));
  const store = new RecordStore({ path: join(dir, "record.sqlite"), now: clock() });
  const jobs = new JobStore(store.db, clock());
  const steps = new StepStore(store.db, clock());
  const done = () => {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  };
  return { store, jobs, steps, done };
}

test("a job's steps are limited to the newest 200 unless a limit is given", () => {
  const { jobs, steps, done } = open();
  try {
    jobs.create({ id: "j1", title: "First job", lane: "research", budgetPence: 500 });
    jobs.create({ id: "j2", title: "Second job", lane: "build", budgetPence: 500 });

    for (let i = 1; i <= 250; i += 1) {
      steps.add("j1", `step ${i}`);
    }
    steps.add("j2", "other job step");
    const longLine = "a".repeat(300);
    steps.add("j2", longLine);

    const all = steps.forJob("j1");
    assert.equal(all.length, 200);
    assert.equal(all[0].line, "step 51");
    assert.equal(all[all.length - 1].line, "step 250");

    const recent = steps.forJob("j1", 5);
    assert.deepEqual(
      recent.map((s) => s.line),
      ["step 246", "step 247", "step 248", "step 249", "step 250"],
    );

    for (const step of all) {
      assert.notEqual(step.line, "other job step");
    }

    const other = steps.forJob("j2");
    assert.deepEqual(
      other.map((s) => s.line),
      ["other job step", longLine],
    );
    assert.equal(other[1].line.length, 300);
  } finally {
    done();
  }
});
