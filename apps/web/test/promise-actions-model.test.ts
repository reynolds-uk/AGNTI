import test from "node:test";
import assert from "node:assert/strict";
import {
  PROMISE_ACTIONS_TITLE,
  PROMISE_CHOOSE_DAY_LABEL,
  PROMISE_DAY_PAST,
  PROMISE_DAY_REQUIRED,
  PROMISE_DONE_LABEL,
  PROMISE_DONE_NOTICE,
  PROMISE_LATER_CHOICES,
  PROMISE_LATER_LABEL,
  PROMISE_LATER_NOTICE,
  PROMISE_OPEN_LABEL,
  PROMISE_UNDO_LABEL,
  PROMISE_UNDO_MS,
  calendarDayKey,
  hidePromise,
  isCalendarDay,
  laterDateKey,
  movePromise,
  promiseDoneLabel,
  promiseLaterLabel,
  promiseLaterRequest,
} from "../src/promise-actions-model.ts";

test("the Mark done and Later actions are named with the promise title and the notice offers Undo for ten seconds", () => {
  assert.equal(PROMISE_DONE_LABEL, "Mark done");
  assert.equal(PROMISE_LATER_LABEL, "Later");
  assert.equal(PROMISE_OPEN_LABEL, "Open");
  assert.equal(PROMISE_ACTIONS_TITLE, "Promise actions");
  assert.equal(PROMISE_DONE_NOTICE, "Marked done.");
  assert.equal(PROMISE_LATER_NOTICE, "Moved later.");
  assert.equal(PROMISE_UNDO_LABEL, "Undo");
  assert.equal(PROMISE_UNDO_MS, 10_000);
  assert.equal(promiseDoneLabel("Send the quote"), "Mark done: Send the quote");
  assert.equal(promiseLaterLabel("Send the quote"), "Later: Send the quote");
  assert.equal(promiseDoneLabel("   "), "Mark done: A promise");
  assert.equal(promiseLaterLabel(null), "Later: A promise");
  assert.deepEqual(PROMISE_LATER_CHOICES.map((choice) => choice.label), [
    "Tomorrow",
    "Next week",
    PROMISE_CHOOSE_DAY_LABEL,
  ]);
  assert.deepEqual(PROMISE_LATER_CHOICES.map((choice) => choice.value), [
    "tomorrow",
    "next-week",
    "chosen",
  ]);
});

test("Later sends tomorrow, next week or a chosen day and refuses a blank or past day", () => {
  const now = new Date(2026, 11, 25, 9, 0, 0);
  assert.deepEqual(promiseLaterRequest("tomorrow", "", now), { ok: true, body: { when: "tomorrow" } });
  assert.deepEqual(promiseLaterRequest("next-week", "", now), { ok: true, body: { when: "next-week" } });
  assert.deepEqual(promiseLaterRequest("chosen", "2027-02-03", now), {
    ok: true,
    body: { due: "2027-02-03" },
  });
  assert.deepEqual(promiseLaterRequest("chosen", "", now), { ok: false, error: PROMISE_DAY_REQUIRED });
  assert.deepEqual(promiseLaterRequest("chosen", "2026-02-30", now), { ok: false, error: PROMISE_DAY_REQUIRED });
  assert.deepEqual(promiseLaterRequest("chosen", "2026-12-24", now), { ok: false, error: PROMISE_DAY_PAST });
  assert.equal(promiseLaterRequest("chosen", "2026-12-25", now).ok, true);

  assert.equal(calendarDayKey(now), "2026-12-25");
  assert.equal(laterDateKey("tomorrow", now), "2026-12-26");
  assert.equal(laterDateKey("next-week", new Date(2026, 11, 31, 9, 0, 0)), "2027-01-07");
  assert.equal(laterDateKey("chosen", now, "2027-02-03"), "2027-02-03");
  assert.equal(laterDateKey("chosen", now, "not a day"), null);
  assert.equal(isCalendarDay("2028-02-29"), true);
  assert.equal(isCalendarDay("2027-02-29"), false);
});

test("hiding or moving a promise leaves the other promises in order and does not change the input", () => {
  const promises = [
    { id: 1, text: "First", due: "2026-12-25" },
    { id: 2, text: "Second", due: null },
    { id: 3, text: "Third", due: "2026-12-30" },
  ];
  const snapshot = promises.map((promise) => ({ ...promise }));

  assert.deepEqual(hidePromise(promises, 2), [promises[0], promises[2]]);
  assert.deepEqual(movePromise(promises, 2, "2027-01-02"), [
    promises[0],
    { id: 2, text: "Second", due: "2027-01-02" },
    promises[2],
  ]);
  assert.deepEqual(promises, snapshot);
  assert.deepEqual(hidePromise(promises, 99), promises);
  assert.deepEqual(movePromise(promises, 99, "2027-01-02"), promises);
});
