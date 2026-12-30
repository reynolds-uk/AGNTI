import test from "node:test";
import assert from "node:assert/strict";
import { clock, recentDay } from "../src/dates.ts";
import {
  ACTIVITY_DAY_MS,
  ACTIVITY_GROUP_TITLE,
  ACTIVITY_KIND_WORDS,
  ACTIVITY_PREVIEW_LIMIT,
  ACTIVITY_SHOW_ALL,
  LAST_LOOKED_KEY,
  activityGroup,
  activityRows,
  readLastLooked,
  writeLastLooked,
} from "../src/activity-model.ts";

function memoryStore(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    values,
  };
}

const brokenStore = {
  getItem: () => { throw new Error("storage off"); },
  setItem: () => { throw new Error("storage off"); },
};

const NOW = new Date(2026, 11, 25, 12, 0, 0);
const ISO = (hoursAgo: number) => new Date(NOW.getTime() - hoursAgo * 3_600_000).toISOString();

const EVENTS = [
  { at: ISO(1), kind: "added", title: "Call the timber yard", project: "Garden room", opens: "/projects" },
  { at: ISO(2), kind: "imported", title: "Building quotes", project: null, opens: "/projects" },
  { at: ISO(3), kind: "job-finished", title: "Price the oak flooring", project: "Quotes", opens: "/work" },
  { at: ISO(4), kind: "job-stopped", title: "Draft a reply", project: null, opens: "/work" },
  { at: ISO(5), kind: "approval-asked", title: "Order the tiles", project: "Bathroom", opens: "/work?filter=needs-you" },
  { at: ISO(6), kind: "backup", title: "A backup was made", project: null, opens: "/system" },
  { at: ISO(7), kind: "added", title: "Book the surveyor", project: "Garden room", opens: "/projects" },
];

test("last looked is kept on the device and falls back to 24 hours without it", () => {
  const empty = memoryStore();
  assert.equal(readLastLooked(NOW, empty), new Date(NOW.getTime() - ACTIVITY_DAY_MS).toISOString());

  writeLastLooked(NOW, empty);
  assert.equal(empty.values.get(LAST_LOOKED_KEY), NOW.toISOString());
  assert.equal(readLastLooked(new Date(2026, 11, 26, 9, 0, 0), empty), NOW.toISOString());

  const junk = memoryStore({ [LAST_LOOKED_KEY]: "yesterday" });
  assert.equal(readLastLooked(NOW, junk), new Date(NOW.getTime() - ACTIVITY_DAY_MS).toISOString());
});

test("storage that throws never breaks reading or writing last looked", () => {
  assert.equal(readLastLooked(NOW, brokenStore), new Date(NOW.getTime() - ACTIVITY_DAY_MS).toISOString());
  assert.doesNotThrow(() => writeLastLooked(NOW, brokenStore));
});

const whenShown = (hours: number): string => `${recentDay(new Date(ISO(hours)))} at ${clock(new Date(ISO(hours)))}`;

test("activity rows use plain times from dates.ts, say what happened, and sort newest first", () => {
  const rows = activityRows({ events: [EVENTS[2], EVENTS[0]] });
  assert.equal(rows.length, 2);
  assert.equal(rows[0]?.title, "Call the timber yard");
  assert.equal(rows[0]?.detail, `Added · Garden room · ${whenShown(1)}`);
  assert.equal(rows[0]?.opens, "/projects");
  assert.ok(rows[0]?.words.startsWith("Call the timber yard · "));
  assert.equal(rows[1]?.detail, `Job finished · Quotes · ${whenShown(3)}`);
  assert.equal(ACTIVITY_KIND_WORDS["approval-asked"], "Approval asked");
});

test("activity rows refuse broken events and links outside the app", () => {
  const rows = activityRows({
    events: [
      null,
      { at: "not a time", kind: "added", title: "Bad time" },
      { at: ISO(1), kind: "unknown", title: "Bad kind" },
      { at: ISO(1), kind: "added", title: "   " },
      { at: ISO(1), kind: "job-stopped", title: "Stopped job", project: null, opens: "https://example.com" },
      { at: ISO(1), kind: "backup", title: "A backup was made", project: null, opens: null },
    ],
  });
  assert.deepEqual(rows.map((row) => row.title), ["Stopped job", "A backup was made"]);
  assert.equal(rows[0]?.opens, null);
  assert.equal(rows[1]?.opens, null);
  assert.deepEqual(activityRows({}), []);
  assert.deepEqual(activityRows(null), []);
});

test("the last group previews the first events and leaves the rest for Show all", () => {
  assert.equal(activityGroup({ events: [] }), null);
  assert.equal(activityGroup({}), null);
  assert.equal(ACTIVITY_GROUP_TITLE, "Since you last looked");
  assert.equal(ACTIVITY_SHOW_ALL, "Show all");

  const group = activityGroup({ events: EVENTS });
  assert.ok(group !== null);
  assert.equal(group.title, ACTIVITY_GROUP_TITLE);
  assert.equal(group.rows.length, ACTIVITY_PREVIEW_LIMIT);
  assert.equal(group.total, 7);
  assert.equal(group.more, 7 - ACTIVITY_PREVIEW_LIMIT);
  assert.deepEqual(group.rows.map((row) => row.title), ["Call the timber yard", "Building quotes", "Price the oak flooring"]);
});

test("activity rows are capped at 30 and ordered newest first", () => {
  const events = Array.from({ length: 35 }, (_, i) => ({
    at: ISO(i + 1),
    kind: "added",
    title: `Event ${i}`,
    project: null,
    opens: "/projects",
  }));
  const rows = activityRows({ events }, 30);
  assert.equal(rows.length, 30);
  assert.equal(rows[0]?.title, "Event 0");
  assert.equal(rows[29]?.title, "Event 29");
  assert.equal(activityRows({ events }, 0).length, 0);
});
