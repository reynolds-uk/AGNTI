import test from "node:test";
import assert from "node:assert/strict";
import {
  FIRST_DAY_DONE_LINE,
  FIRST_DAY_HIDE_LABEL,
  FIRST_DAY_HIDDEN,
  FIRST_DAY_KEPT_KEY,
  firstDayFinished,
  firstDayWelcome,
  readFirstDayKept,
  rememberFirstDayDone,
  writeFirstDayHidden,
} from "../src/first-day-model.ts";
import type { FirstDayFacts } from "../src/first-day-model.ts";
import type { DeviceStore } from "../src/device-store.ts";

const DAY = new Date(2026, 11, 26, 9, 30, 0);
const NEXT_DAY = new Date(2026, 11, 27, 9, 30, 0);
const ALL_DONE: FirstDayFacts = { hasAddedNotes: true, hasAsked: true };
const NONE_DONE: FirstDayFacts = { hasAddedNotes: false, hasBroughtNotes: false, hasSample: false, hasAsked: false };

function memoryStore(): DeviceStore & { items: Map<string, string> } {
  const items = new Map<string, string>();
  return {
    items,
    getItem(key: string) {
      return items.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      items.set(key, value);
    },
  };
}

test("the done line and Hide label are plain and exact", () => {
  assert.equal(FIRST_DAY_DONE_LINE, "The first steps are done. Today will show what needs you.");
  assert.equal(FIRST_DAY_HIDE_LABEL, "Hide");
  assert.doesNotMatch(`${FIRST_DAY_DONE_LINE} ${FIRST_DAY_HIDE_LABEL}`, /!/);
});

test("the welcome shows rows until the start is finished, then the done line", () => {
  assert.equal(firstDayWelcome(NONE_DONE, null, DAY), "rows");
  assert.equal(firstDayWelcome({ ...NONE_DONE, hasSample: true }, null, DAY), "rows");
  assert.equal(firstDayWelcome(ALL_DONE, null, DAY), "done");
  assert.equal(firstDayWelcome({ ...ALL_DONE, hasPasskey: false }, null, DAY), "done");
  assert.equal(firstDayWelcome({ hasAddedNotes: true, hasBroughtNotes: true, hasSample: true }, null, DAY), "rows");
  assert.equal(firstDayFinished(ALL_DONE), true);
});

test("hidden stays hidden for good, whatever the facts or day", () => {
  assert.equal(firstDayWelcome(NONE_DONE, FIRST_DAY_HIDDEN, DAY), "hidden");
  assert.equal(firstDayWelcome(ALL_DONE, FIRST_DAY_HIDDEN, DAY), "hidden");
  assert.equal(firstDayWelcome(ALL_DONE, FIRST_DAY_HIDDEN, NEXT_DAY), "hidden");
  assert.equal(firstDayWelcome(ALL_DONE, " hidden ", DAY), "hidden");
});

test("a remembered day shows the done line that day and goes on the next day", () => {
  assert.equal(firstDayWelcome(ALL_DONE, "2026-12-26", DAY), "done");
  assert.equal(firstDayWelcome(ALL_DONE, "2026-12-26", NEXT_DAY), "hidden");
  assert.equal(firstDayWelcome(NONE_DONE, "2026-12-26", NEXT_DAY), "hidden");
  assert.equal(firstDayWelcome(ALL_DONE, "2026-02-31", DAY), "done");
  assert.equal(firstDayWelcome(ALL_DONE, "not a day", DAY), "done");
  assert.equal(firstDayWelcome(NONE_DONE, "not a day", DAY), "rows");
  assert.equal(firstDayWelcome(ALL_DONE, "2026-12-27", DAY), "done");
});

test("the device store keeps Hide and the day the done line was seen", () => {
  const store = memoryStore();
  assert.equal(readFirstDayKept(store), null);
  assert.equal(firstDayWelcome(ALL_DONE, readFirstDayKept(store), DAY), "done");

  rememberFirstDayDone(DAY, store);
  assert.equal(store.items.get(FIRST_DAY_KEPT_KEY), "2026-12-26");
  assert.equal(readFirstDayKept(store), "2026-12-26");
  assert.equal(firstDayWelcome(ALL_DONE, readFirstDayKept(store), DAY), "done");
  assert.equal(firstDayWelcome(ALL_DONE, readFirstDayKept(store), NEXT_DAY), "hidden");

  writeFirstDayHidden(store);
  assert.equal(store.items.get(FIRST_DAY_KEPT_KEY), FIRST_DAY_HIDDEN);
  assert.equal(readFirstDayKept(store), FIRST_DAY_HIDDEN);
  assert.equal(firstDayWelcome(ALL_DONE, readFirstDayKept(store), DAY), "hidden");

  rememberFirstDayDone(NEXT_DAY, store);
  assert.equal(store.items.get(FIRST_DAY_KEPT_KEY), FIRST_DAY_HIDDEN);
});

test("a blocked device store keeps the screen working and never throws", () => {
  const refused: DeviceStore = {
    getItem() {
      throw new Error("Storage is blocked.");
    },
    setItem() {
      throw new Error("Storage is blocked.");
    },
  };
  assert.equal(readFirstDayKept(refused), null);
  assert.doesNotThrow(() => rememberFirstDayDone(DAY, refused));
  assert.doesNotThrow(() => writeFirstDayHidden(refused));
  assert.equal(readFirstDayKept(null), null);
  assert.doesNotThrow(() => rememberFirstDayDone(DAY, null));
  assert.doesNotThrow(() => writeFirstDayHidden(null));
});
