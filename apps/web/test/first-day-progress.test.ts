import test from "node:test";
import assert from "node:assert/strict";
import {
  FIRST_DAY_DONE_LINE,
  FIRST_DAY_HIDE_LABEL,
  FIRST_DAY_HIDDEN,
  FIRST_DAY_KEPT_KEY,
  firstDayDone,
  firstDayFinished,
  firstDayProgress,
  firstDayWelcome,
  readFirstDayKept,
  rememberFirstDayDone,
  writeFirstDayHidden,
} from "../src/first-day-model.ts";
import type { FirstDayFacts } from "../src/first-day-model.ts";
import type { DeviceStore } from "../src/device-store.ts";

const DAY = new Date(2026, 11, 26, 9, 30, 0);
const NEXT_DAY = new Date(2026, 11, 27, 9, 30, 0);
const ALL_DONE: FirstDayFacts = { hasNotes: true, hasPacks: true, hasQuestions: true };
const NONE_DONE: FirstDayFacts = { hasNotes: false, hasPacks: false, hasQuestions: false };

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

test("the count line counts only the three steps and says how many are done", () => {
  assert.equal(firstDayProgress(NONE_DONE), "0 of 3 first steps done");
  assert.equal(firstDayProgress({ ...NONE_DONE, hasNotes: true }), "1 of 3 first steps done");
  assert.equal(firstDayProgress({ ...NONE_DONE, hasPacks: true }), "1 of 3 first steps done");
  assert.equal(firstDayProgress({ ...NONE_DONE, hasQuestions: true }), "1 of 3 first steps done");
  assert.equal(firstDayProgress({ ...NONE_DONE, hasNotes: true, hasPacks: true }), "2 of 3 first steps done");
  assert.equal(firstDayProgress(ALL_DONE), "3 of 3 first steps done");
  assert.equal(firstDayProgress({ ...NONE_DONE, hasPasskey: true }), "0 of 3 first steps done");
  assert.equal(firstDayProgress({ ...ALL_DONE, hasPasskey: false }), "3 of 3 first steps done");
  assert.equal(firstDayDone(ALL_DONE), 3);
  assert.equal(firstDayProgress({}), "0 of 3 first steps done");
  assert.equal(firstDayProgress({ hasNotes: true, hasQuestions: true }), "2 of 3 first steps done");
  assert.equal(firstDayProgress({ hasNotes: true, hasAddedNotes: false }), "1 of 3 first steps done");
  assert.equal(firstDayProgress({ hasAsked: true }), "1 of 3 first steps done");
  assert.equal(firstDayProgress({ hasNotes: "true" } as unknown as FirstDayFacts), "0 of 3 first steps done");
  assert.equal(firstDayProgress("facts" as unknown as FirstDayFacts), "0 of 3 first steps done");
  assert.throws(() => firstDayProgress(null as unknown as FirstDayFacts), TypeError);
  assert.throws(() => firstDayProgress(undefined as unknown as FirstDayFacts), TypeError);
});

test("the done line and Hide label are plain and exact", () => {
  assert.equal(FIRST_DAY_DONE_LINE, "The first steps are done. Today will show what needs you.");
  assert.equal(FIRST_DAY_HIDE_LABEL, "Hide");
  assert.doesNotMatch(`${FIRST_DAY_DONE_LINE} ${FIRST_DAY_HIDE_LABEL}`, /!/);
});

test("the welcome shows rows until the three steps are done, then the done line", () => {
  assert.equal(firstDayWelcome(NONE_DONE, null, DAY), "rows");
  assert.equal(firstDayWelcome({ ...NONE_DONE, hasPacks: true }, null, DAY), "rows");
  assert.equal(firstDayWelcome(ALL_DONE, null, DAY), "done");
  assert.equal(firstDayWelcome({ ...ALL_DONE, hasPasskey: false }, null, DAY), "done");
  assert.equal(firstDayWelcome({ hasNotes: true, hasPacks: true, hasQuestions: false }, null, DAY), "rows");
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
