import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RecordStore } from "../src/index.ts";
import { JobStore } from "../src/jobs/jobs.ts";
import { ApprovalStore } from "../src/jobs/approvals.ts";
import { StepStore } from "../src/jobs/steps.ts";
import { ScheduleStore } from "../src/jobs/schedules.ts";
import { stage4Route } from "../src/http/stage4-routes.ts";
import type { Stage4Deps } from "../src/http/stage4-routes.ts";

const NOW = new Date("2026-12-16T09:00:00Z");

function clock() {
  let t = Date.parse("2026-12-16T09:00:00Z");
  return () => new Date((t += 60_000)).toISOString();
}

function open() {
  const dir = mkdtempSync(join(tmpdir(), "agnti-stage4-routes-"));
  const store = new RecordStore({ path: join(dir, "record.sqlite"), now: clock() });
  const jobs = new JobStore(store.db, clock());
  const approvals = new ApprovalStore(store.db, clock());
  const steps = new StepStore(store.db, clock());
  const schedules = new ScheduleStore(store.db, clock());
  const deps: Stage4Deps = {
    db: store.db,
    jobs,
    approvals,
    steps,
    schedules,
    rulesFile: null,
    workersDir: null,
  };
  const done = () => {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  };
  return { deps, jobs, schedules, done };
}

const scheduleInput = {
  title: "Research the garden room",
  lane: "research" as const,
  ask: "Find the latest garden room research.",
  budgetPence: 500,
  rule: "every 2h",
};

test("GET /api/jobs/<id> returns the job", () => {
  const { deps, jobs, done } = open();
  try {
    jobs.create({
      id: "job-1",
      title: "Survey",
      lane: "research",
      budgetPence: 500,
    });
    const result = stage4Route(deps, "GET", "/api/jobs/job-1", undefined, NOW);
    assert.equal(result?.status, 200);
    assert.equal((result?.body as { job: { id: string } }).job.id, "job-1");
  } finally {
    done();
  }
});

test("GET /api/today returns today's lists", () => {
  const { deps, done } = open();
  try {
    const result = stage4Route(deps, "GET", "/api/today", undefined, NOW);
    assert.equal(result?.status, 200);
    assert.deepEqual((result?.body as { approvals: unknown[] }).approvals, []);
  } finally {
    done();
  }
});

test("GET /api/brief returns the brief", () => {
  const { deps, done } = open();
  try {
    const result = stage4Route(deps, "GET", "/api/brief", undefined, NOW);
    assert.equal(result?.status, 200);
    assert.equal(
      (result?.body as { headline: string }).headline,
      "Nothing needs you this morning.",
    );
  } finally {
    done();
  }
});

test("GET /api/schedules returns the schedules", () => {
  const { deps, done } = open();
  try {
    const result = stage4Route(deps, "GET", "/api/schedules", undefined, NOW);
    assert.equal(result?.status, 200);
    assert.deepEqual((result?.body as { schedules: unknown[] }).schedules, []);
  } finally {
    done();
  }
});

test("POST /api/schedules adds a schedule", () => {
  const { deps, done } = open();
  try {
    const result = stage4Route(deps, "POST", "/api/schedules", scheduleInput, NOW);
    assert.equal(result?.status, 201);
    assert.equal(
      (result?.body as { schedule: { title: string } }).schedule.title,
      scheduleInput.title,
    );
  } finally {
    done();
  }
});

test("POST /api/schedules/<id>/pause pauses a schedule", () => {
  const { deps, schedules, done } = open();
  try {
    const added = schedules.add(scheduleInput);
    const result = stage4Route(
      deps,
      "POST",
      `/api/schedules/${added.id}/pause`,
      { paused: true },
      NOW,
    );
    assert.equal(result?.status, 200);
    assert.equal((result?.body as { schedule: { paused: boolean } }).schedule.paused, true);
  } finally {
    done();
  }
});

test("POST /api/schedules/<id>/end ends a schedule", () => {
  const { deps, schedules, done } = open();
  try {
    const added = schedules.add(scheduleInput);
    const result = stage4Route(
      deps,
      "POST",
      `/api/schedules/${added.id}/end`,
      {},
      NOW,
    );
    assert.equal(result?.status, 200);
    assert.ok((result?.body as { schedule: { endedAt: string | null } }).schedule.endedAt);
  } finally {
    done();
  }
});

test("GET /api/rules returns the rules state", () => {
  const { deps, done } = open();
  try {
    const result = stage4Route(deps, "GET", "/api/rules", undefined, NOW);
    assert.equal(result?.status, 200);
    assert.equal((result?.body as { set: boolean }).set, false);
  } finally {
    done();
  }
});

test("GET /api/workers returns the workers state", () => {
  const { deps, done } = open();
  try {
    const result = stage4Route(deps, "GET", "/api/workers", undefined, NOW);
    assert.equal(result?.status, 200);
    assert.equal((result?.body as { set: boolean }).set, false);
  } finally {
    done();
  }
});

test("a known path with another method returns 405", () => {
  const { deps, done } = open();
  try {
    const result = stage4Route(deps, "POST", "/api/today", undefined, NOW);
    assert.equal(result?.status, 405);
    assert.equal((result?.body as { error: string }).error, "method not allowed");
  } finally {
    done();
  }
});

test("paths outside stage 4 return null", () => {
  const { deps, done } = open();
  try {
    assert.equal(stage4Route(deps, "GET", "/api/jobs/x/stop", undefined, NOW), null);
    assert.equal(stage4Route(deps, "GET", "/api/elsewhere", undefined, NOW), null);
  } finally {
    done();
  }
});

test("a bad escape in an id returns 400", () => {
  const { deps, done } = open();
  try {
    const result = stage4Route(deps, "GET", "/api/jobs/%E0", undefined, NOW);
    assert.equal(result?.status, 400);
    assert.equal((result?.body as { error: string }).error, "bad path");
  } finally {
    done();
  }
});
