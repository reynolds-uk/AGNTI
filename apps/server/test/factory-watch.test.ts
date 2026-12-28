// T53-12: the factory watch decision tells each state once with fixed words and counts only.
import { test } from "node:test";
import assert from "node:assert/strict";

import { watchFactory } from "../src/factory/watch.ts";
import type { FactoryStatus } from "../src/factory/status.ts";
import type { WatchLastTold } from "../src/factory/watch.ts";

function status(overrides: Partial<FactoryStatus> = {}): FactoryStatus {
  return {
    updatedAt: "2026-12-24T10:00:00Z",
    loop: "running",
    today: { passed: 2, failed: 0 },
    tasks: [],
    ...overrides,
  };
}

function needs(count: number, prefix = "T90"): FactoryStatus["needsYou"] {
  return Array.from({ length: count }, (_, i) => ({
    task: `${prefix}-${String(i + 1).padStart(2, "0")}`,
    reason: "failed-every-try" as const,
    at: "2026-12-24T09:00:00Z",
  }));
}

test("idleSince appearing sends the fixed idle notice once", () => {
  const first = watchFactory(null, status({ idleSince: "2026-12-24T10:00:00Z" }));
  assert.deepEqual(first.notices, [
    { title: "The factory has run out of work", body: "Nothing is running and nothing is waiting." },
  ]);
  assert.deepEqual(first.lastTold, { idleSince: "2026-12-24T10:00:00Z", needs: 0 });

  const again = watchFactory(first.lastTold, status({ idleSince: "2026-12-24T10:00:00Z" }));
  assert.deepEqual(again.notices, []);
  assert.deepEqual(again.lastTold, first.lastTold);
});

test("a later idleSince sends again and an earlier one stays quiet", () => {
  const last: WatchLastTold = { idleSince: "2026-12-24T10:00:00Z", needs: 0 };
  const later = watchFactory(last, status({ idleSince: "2026-12-24T11:30:00Z" }));
  assert.equal(later.notices.length, 1);
  assert.equal(later.notices[0].title, "The factory has run out of work");
  assert.deepEqual(later.lastTold, { idleSince: "2026-12-24T11:30:00Z", needs: 0 });

  const earlier = watchFactory(later.lastTold, status({ idleSince: "2026-12-24T09:00:00Z" }));
  assert.deepEqual(earlier.notices, []);
  assert.deepEqual(earlier.lastTold, { idleSince: "2026-12-24T09:00:00Z", needs: 0 });
});

test("idleSince in clock time is compared by time of day", () => {
  const last: WatchLastTold = { idleSince: "9:05", needs: 0 };
  const earlier = watchFactory(last, status({ idleSince: "8:59" }));
  assert.deepEqual(earlier.notices, []);
  const later = watchFactory(last, status({ idleSince: "21:07" }));
  assert.equal(later.notices.length, 1);
  assert.equal(later.notices[0].title, "The factory has run out of work");
});

test("needsYou rising sends one notice with the right count wording", () => {
  const none = watchFactory(null, status({ needsYou: needs(0) }));
  assert.deepEqual(none.notices, []);
  assert.deepEqual(none.lastTold, { idleSince: null, needs: 0 });

  const one = watchFactory(null, status({ needsYou: needs(1) }));
  assert.deepEqual(one.notices, [
    { title: "The factory needs you", body: "1 task will not run again by itself." },
  ]);
  assert.deepEqual(one.lastTold, { idleSince: null, needs: 1 });

  const three = watchFactory(null, status({ needsYou: needs(3) }));
  assert.deepEqual(three.notices, [
    { title: "The factory needs you", body: "3 tasks will not run again by themselves." },
  ]);

  const same = watchFactory(three.lastTold, status({ needsYou: needs(3) }));
  assert.deepEqual(same.notices, []);

  const higher = watchFactory(three.lastTold, status({ needsYou: needs(5) }));
  assert.deepEqual(higher.notices, [
    { title: "The factory needs you", body: "5 tasks will not run again by themselves." },
  ]);
  assert.deepEqual(higher.lastTold, { idleSince: null, needs: 5 });
});

test("a needsYou count that falls says nothing and lowers what was last told", () => {
  const last: WatchLastTold = { idleSince: null, needs: 4 };
  const fallen = watchFactory(last, status({ needsYou: needs(2) }));
  assert.deepEqual(fallen.notices, []);
  assert.deepEqual(fallen.lastTold, { idleSince: null, needs: 2 });

  const same = watchFactory(fallen.lastTold, status({ needsYou: needs(2) }));
  assert.deepEqual(same.notices, []);

  const back = watchFactory(fallen.lastTold, status({ needsYou: needs(3) }));
  assert.deepEqual(back.notices, [
    { title: "The factory needs you", body: "3 tasks will not run again by themselves." },
  ]);
});

test("no status says nothing and keeps what was last told", () => {
  const last: WatchLastTold = { idleSince: "2026-12-24T10:00:00Z", needs: 2 };
  assert.deepEqual(watchFactory(last, null), { notices: [], lastTold: last });
  assert.deepEqual(watchFactory(null, null), { notices: [], lastTold: null });
});

test("at the start it tells what it finds once, including both notices", () => {
  const first = watchFactory(null, status({
    idleSince: "2026-12-24T10:00:00Z",
    needsYou: needs(3),
  }));
  assert.deepEqual(first.notices, [
    { title: "The factory has run out of work", body: "Nothing is running and nothing is waiting." },
    { title: "The factory needs you", body: "3 tasks will not run again by themselves." },
  ]);
  assert.deepEqual(first.lastTold, { idleSince: "2026-12-24T10:00:00Z", needs: 3 });

  const second = watchFactory(first.lastTold, status({
    idleSince: "2026-12-24T10:00:00Z",
    needsYou: needs(3),
  }));
  assert.deepEqual(second.notices, []);
});

test("notices carry no task name, reason, path or time", () => {
  const names = ["T91-01-secret-name", "T91-02-other-name"];
  const statusNow = status({
    updatedAt: "2026-12-24T12:34:56Z",
    idleSince: "2026-12-24T11:11:11Z",
    needsYou: [
      { task: names[0], reason: "failed-every-try", at: "2026-12-24T09:01:02Z" },
      { task: names[1], reason: "held", at: "2026-12-24T09:03:04Z" },
    ],
  });
  const { notices } = watchFactory(null, statusNow);
  assert.equal(notices.length, 2);
  const text = JSON.stringify(notices);
  for (const forbidden of [
    ...names,
    "failed-every-try",
    "held",
    "2026-12-24",
    "11:11:11",
    "12:34:56",
    "09:01:02",
    "/",
    "\\",
  ]) {
    assert.equal(text.includes(forbidden), false, forbidden);
  }
  for (const notice of notices) {
    assert.deepEqual(Object.keys(notice).sort(), ["body", "title"]);
  }
});
