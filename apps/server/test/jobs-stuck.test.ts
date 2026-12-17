import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RecordStore } from "../src/index.ts";
import { JobStore } from "../src/jobs/jobs.ts";
import { stuckJobs } from "../src/jobs/stuck.ts";

function open() {
  let current = Date.parse("2026-12-16T09:00:00Z");
  const clock = () => new Date(current).toISOString();
  const setNow = (iso: string) => {
    current = Date.parse(iso);
  };
  const dir = mkdtempSync(join(tmpdir(), "agnti-stuck-"));
  const store = new RecordStore({ path: join(dir, "record.sqlite"), now: clock });
  const jobs = new JobStore(store.db, clock);
  const done = () => {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  };
  return { store, jobs, setNow, done };
}

test("finds running jobs started more than 90 minutes ago, oldest first", () => {
  const { store, jobs, setNow, done } = open();
  try {
    setNow("2026-12-16T07:00:00Z");
    jobs.create({ id: "old", title: "Old running", lane: "research", budgetPence: 100 });
    jobs.start("old");

    setNow("2026-12-16T08:50:00Z");
    jobs.create({ id: "recent", title: "Recent running", lane: "build", budgetPence: 100 });
    jobs.start("recent");

    setNow("2026-12-16T06:00:00Z");
    jobs.create({ id: "done", title: "Finished", lane: "build", budgetPence: 100 });
    jobs.start("done");
    setNow("2026-12-16T06:30:00Z");
    jobs.finish("done", "passed", "ok");

    const now = new Date("2026-12-16T09:00:00Z");
    assert.deepEqual(stuckJobs(store.db, now), [
      {
        id: "old",
        title: "Old running",
        startedAt: "2026-12-16T07:00:00.000Z",
        minutes: 120,
      },
    ]);

    assert.deepEqual(stuckJobs(store.db, now, 5), [
      {
        id: "old",
        title: "Old running",
        startedAt: "2026-12-16T07:00:00.000Z",
        minutes: 120,
      },
      {
        id: "recent",
        title: "Recent running",
        startedAt: "2026-12-16T08:50:00.000Z",
        minutes: 10,
      },
    ]);
  } finally {
    done();
  }
});
