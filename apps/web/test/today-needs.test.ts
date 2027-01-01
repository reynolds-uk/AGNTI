// What Today says first, what it counts, and the week ahead.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { ActivityEvent } from "../src/today-api.ts";
import type { TodayGroup } from "../src/today-model.ts";
import { READ_LIMIT, needsYou, toRead, todayStatement, weekAhead } from "../src/today-needs-model.ts";

test("the first words say how things stand", () => {
  assert.deepEqual([todayStatement(null), todayStatement(0), todayStatement(1), todayStatement(2), todayStatement(12)],
    ["Today", "Nothing needs you.", "One thing needs you today.", "Two things need you today.", "12 things need you today."]);
  assert.deepEqual([todayStatement(0, 1), todayStatement(0, 3), todayStatement(1, 3), todayStatement(null, 3)],
    ["One thing is ready to look at.", "Three things are ready to look at.", "One thing needs you today.", "Today"]);
});

test("a yes, a stuck job and a promise that is due need the owner; the rest can wait", () => {
  const groups = ["yes", "stuck", "due", "coming-up", "no-date"].map((id) => ({ id })) as unknown as TodayGroup[];
  const { now, later } = needsYou(groups);
  assert.deepEqual([now.map((g) => g.id), later.map((g) => g.id)], [["yes", "stuck", "due"], ["coming-up", "no-date"]]);
});

test("a finished job is something to read, newest first and only so many, and nothing is lost", () => {
  const event = (n: number, over: Partial<ActivityEvent> = {}): ActivityEvent => ({ kind: "job-finished", title: `Job ${n}`, at: `2026-12-29T0${n}:00:00.000Z`, opens: `/work?job=${n}`, ...over }) as ActivityEvent;
  const all = [event(1), event(4), event(2), event(3), event(7), event(8), event(5, { opens: null }), event(6, { kind: "item-added" } as Partial<ActivityEvent>)];
  const { read, rest } = toRead(all);
  assert.deepEqual(read.map((r) => r.title), ["Job 8", "Job 7", "Job 4", "Job 3", "Job 2"]);
  assert.equal(read.length, READ_LIMIT);
  assert.equal(read.length + rest.length, all.length);
  assert.equal(toRead(all, new Date(), new Set(["/work?job=8"])).read[0]!.title, "Job 7", "what stands under Work is not said twice");
  assert.match(read[0]!.detail, /^Finished .+ at \d\d:\d\d$/);
});

test("the week ahead holds seven days, over the end of a year, with what is late on today", () => {
  const week = weekAhead([
    { id: 1, text: "Late", due: "2026-12-20" }, { id: 2, text: "Now", due: "2026-12-29" }, { id: 3, text: "New year", due: "2027-01-01" }, { id: 4, text: "Too far", due: "2027-01-05" }, { id: 5, text: "Some day", due: null },
    ...[6, 7, 8, 9].map((id) => ({ id, text: `N${id}`, due: "2026-12-31" })),
  ], new Date(2026, 11, 29, 23, 30));
  assert.deepEqual(week.map((d) => d.day), ["Tue 29th", "Wed 30th", "Thu 31st", "Fri 1st", "Sat 2nd", "Sun 3rd", "Mon 4th"]);
  assert.deepEqual(week.map((d) => d.items.map((i) => i.id)), [[1, 2], [], [6, 7, 8], [3], [], [], []]);
  assert.deepEqual([week[2]!.more, week[0]!.today, week[1]!.today], [1, true, false]);
});

test("a promise with a card of its own is counted in the week and not said again", () => {
  const now = new Date(2027, 0, 1, 9), due = [{ id: 1, text: "Late", due: "2026-12-30" }, { id: 2, text: "Today", due: "2027-01-01" }, { id: 3, text: "Sunday", due: "2027-01-03" }];
  const week = weekAhead(due, now, new Set([1, 2]));
  assert.deepEqual([week[0]!.above, week[0]!.items, week[2]!.above, week[2]!.items.map((i) => i.id)], [2, [], 0, [3]]);
  assert.equal(weekAhead(due, now)[0]!.above, 0);
});
