// What Today says first, and what it counts.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { ActivityEvent } from "../src/today-api.ts";
import type { TodayGroup } from "../src/today-model.ts";
import { READ_LIMIT, needsYou, toRead, todayStatement } from "../src/today-needs-model.ts";

test("the first words say how things stand", () => {
  assert.deepEqual([todayStatement(null), todayStatement(0), todayStatement(1), todayStatement(2), todayStatement(12)],
    ["Today", "Nothing needs you today.", "One thing needs you today.", "Two things need you today.", "12 things need you today."]);
  assert.deepEqual([todayStatement(0, 1), todayStatement(0, 3), todayStatement(1, 3), todayStatement(null, 3)],
    ["One thing is ready to look at.", "Three things are ready to look at.", "One thing needs you today.", "Today"]);
});

test("a yes, a stuck job and a promise that is due need the owner; the rest can wait", () => {
  const groups = ["yes", "stuck", "due", "coming-up", "no-date"].map((id) => ({ id })) as unknown as TodayGroup[];
  const { now, later } = needsYou(groups);
  assert.deepEqual([now.map((g) => g.id), later.map((g) => g.id)], [["yes", "stuck", "due"], ["coming-up", "no-date"]]);
});

test("a finished job is something to read, newest first and only so many", () => {
  const event = (n: number, over: Partial<ActivityEvent> = {}): ActivityEvent => ({ kind: "job-finished", title: `Job ${n}`, at: `2026-12-29T0${n}:00:00.000Z`, opens: `/work?job=${n}`, ...over }) as ActivityEvent;
  const all = [event(1), event(4), event(2), event(3), event(7), event(8), event(5, { opens: null }), event(6, { kind: "item-added" } as Partial<ActivityEvent>)];
  const read = toRead(all);
  assert.deepEqual(read.map((r) => r.title), ["Job 8", "Job 7", "Job 4", "Job 3", "Job 2"]);
  assert.equal(read.length, READ_LIMIT);
  assert.equal(toRead(all, new Date(), new Set(["/work?job=8"]))[0]!.title, "Job 7", "what stands under Work is not said twice");
  assert.match(read[0]!.detail, /^Finished .+ at \d\d:\d\d$/);
});
