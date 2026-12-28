// A job being watched must not vanish from Running as it ends (the first real job, 28th December).
import { test } from "node:test";
import assert from "node:assert/strict";
import { justFinished, justFinishedWords, watchWork, WORK_WATCH_MS } from "../src/work-model.ts";
import type { JobRow } from "../src/work-model.ts";

const now = new Date("2026-12-28T22:27:00Z");
const row = (id: string, status: JobRow["status"], endedAt: string | null): JobRow => ({
  id, title: `Job ${id}`, lane: "research", status, spentPence: 0, budgetPence: 0, model: null, lastStep: null, verdict: null,
  createdAt: "2026-12-28T22:00:00Z", startedAt: "2026-12-28T22:01:00Z", endedAt,
});

test("what ended in the last half hour is shown, newest first, three at most", () => {
  const rows = [
    row("old", "passed", "2026-12-28T21:50:00Z"), row("a", "failed", "2026-12-28T22:10:00Z"), row("b", "passed", "2026-12-28T22:26:00Z"),
    row("c", "stopped", "2026-12-28T22:20:00Z"), row("d", "passed", "2026-12-28T22:00:00Z"), row("run", "running", null),
  ];
  assert.deepEqual(justFinished(rows, now).map((j) => j.id), ["b", "c", "a"]);
});

test("a server clock a little ahead still counts as just now; no time, no jobs and a bad clock show nothing", () => {
  assert.equal(justFinished([row("a", "passed", "2026-12-28T22:28:30Z")], now).length, 1);
  assert.equal(justFinished([row("a", "passed", "2026-12-29T22:28:30Z")], now).length, 0);
  assert.deepEqual(justFinished([row("a", "passed", null), row("b", "passed", "soon")], now), []);
  assert.deepEqual(justFinished(null, now), []);
  assert.deepEqual(justFinished([row("a", "passed", "2026-12-28T22:20:00Z")], new Date(Number.NaN)), []);
});

test("it is said aloud with its verdict", () => {
  assert.equal(justFinishedWords([row("a", "failed", "2026-12-28T22:20:00Z")]), "Failed: Job a");
  assert.equal(justFinishedWords([]), "");
});

test("while a job runs it is read every 5 seconds: never two at once, not while hidden, and not once stopped", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  let reads = 0;
  let hidden = false;
  let finish: (ok: boolean) => void = () => {};
  const stop = watchWork(() => { reads++; return new Promise((ok, no) => { finish = (good) => (good ? ok() : no(new Error("no reply"))); }); }, () => hidden);
  const settle = async (good: boolean) => { finish(good); await new Promise((r) => setImmediate(r)); };
  t.mock.timers.tick(WORK_WATCH_MS);
  t.mock.timers.tick(WORK_WATCH_MS * 10);
  assert.equal(reads, 1, "a slow reply is waited for, and nothing queues behind it");
  await settle(true);
  t.mock.timers.tick(WORK_WATCH_MS);
  assert.equal(reads, 2);
  await settle(false);
  hidden = true;
  t.mock.timers.tick(WORK_WATCH_MS * 3);
  assert.equal(reads, 2);
  hidden = false;
  t.mock.timers.tick(WORK_WATCH_MS);
  assert.equal(reads, 3, "a read that failed does not end it");
  await settle(true);
  stop();
  t.mock.timers.tick(WORK_WATCH_MS * 10);
  assert.equal(reads, 3);
});
