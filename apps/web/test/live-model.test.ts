import test from "node:test";
import assert from "node:assert/strict";
import {
  LIVE_BACKOFF_MAX_MS,
  LIVE_READ_MS,
  addedKeys,
  initialLive,
  liveActive,
  liveDue,
  liveFinish,
  liveInterval,
  liveOnline,
  liveStart,
  liveVisible,
  liveWaitMs,
  updatedWords,
} from "../src/live-model.ts";

test("a visible screen reads at once, then every 30 seconds while active", () => {
  assert.equal(LIVE_READ_MS, 30_000);
  let now = 1_000_000;
  let state = initialLive(true, true, true);
  assert.equal(liveDue(state, now), true);
  assert.equal(liveWaitMs(state, now), 0);

  const first = liveStart(state, now);
  assert.ok(first);
  state = first;
  assert.equal(state.inFlight, true);
  assert.equal(liveDue(state, now), false);
  assert.equal(liveStart(state, now), null);

  now += 1_000;
  state = liveFinish(state, now, true);
  assert.equal(state.inFlight, false);
  assert.equal(state.lastReadAt, now);
  assert.equal(liveWaitMs(state, now), 30_000);
  assert.equal(liveDue(state, now + 29_999), false);
  assert.equal(liveDue(state, now + 30_000), true);
  assert.equal(liveWaitMs(state, now + 30_000), 0);
});

test("a hidden screen never reads and re-reads as soon as it is visible again", () => {
  let now = 5_000;
  let state = initialLive(true, false, true);
  assert.equal(liveDue(state, now), false);
  assert.equal(liveWaitMs(state, now), null);
  assert.equal(liveStart(state, now), null);

  state = liveVisible(state, true);
  assert.equal(liveDue(state, now), true);
  assert.equal(liveWaitMs(state, now), 0);
  state = liveStart(state, now);
  assert.ok(state);
  state = liveFinish(state, now + 500, true);

  now += 10_000;
  state = liveVisible(state, false);
  assert.equal(liveDue(state, now + LIVE_READ_MS * 10), false);
  assert.equal(liveWaitMs(state, now + LIVE_READ_MS * 10), null);

  state = liveVisible(state, true);
  assert.equal(liveDue(state, now), true);
  assert.equal(liveWaitMs(state, now), 0);
});

test("an offline screen never reads and re-reads as soon as it is back online", () => {
  let now = 9_000;
  let state = initialLive(true, true, false);
  assert.equal(liveDue(state, now), false);
  assert.equal(liveWaitMs(state, now), null);
  assert.equal(liveStart(state, now), null);

  state = liveOnline(state, true);
  assert.equal(liveDue(state, now), true);
  assert.equal(liveWaitMs(state, now), 0);

  state = liveStart(state, now);
  assert.ok(state);
  state = liveFinish(state, now + 200, true);
  state = liveOnline(state, false);
  assert.equal(liveDue(state, now + LIVE_READ_MS * 5), false);
  assert.equal(liveWaitMs(state, now + LIVE_READ_MS * 5), null);

  state = liveOnline(state, true);
  assert.equal(liveDue(state, now), true);
});

test("a closed screen never reads and an opened screen reads at once", () => {
  const now = 12_000;
  let state = initialLive(false, true, true);
  assert.equal(liveDue(state, now), false);
  assert.equal(liveWaitMs(state, now), null);
  assert.equal(liveStart(state, now), null);

  state = liveActive(state, true);
  assert.equal(liveDue(state, now), true);
  assert.equal(liveWaitMs(state, now), 0);

  state = liveStart(state, now);
  assert.ok(state);
  state = liveFinish(state, now + 100, true);
  state = liveActive(state, false);
  assert.equal(liveDue(state, now + LIVE_READ_MS * 5), false);
});

test("only one read is in flight at a time", () => {
  let now = 20_000;
  let state = initialLive(true, true, true);
  state = liveStart(state, now) as typeof state;
  assert.equal(state.inFlight, true);

  // Time passing far beyond the normal interval never starts a second read while one is in flight.
  now += LIVE_READ_MS * 3;
  assert.equal(liveDue(state, now), false);
  assert.equal(liveWaitMs(state, now), null);
  assert.equal(liveStart(state, now), null);

  state = liveFinish(state, now, true);
  assert.equal(state.inFlight, false);
  assert.equal(liveDue(state, now + LIVE_READ_MS - 1), false);
  assert.equal(liveDue(state, now + LIVE_READ_MS), true);
});

test("after a failure the wait grows each time up to five minutes, and a success resets it", () => {
  assert.equal(LIVE_BACKOFF_MAX_MS, 5 * 60_000);
  assert.equal(liveInterval(0), 30_000);
  assert.equal(liveInterval(1), 60_000);
  assert.equal(liveInterval(2), 120_000);
  assert.equal(liveInterval(3), 240_000);
  assert.equal(liveInterval(4), 300_000);
  assert.equal(liveInterval(5), 300_000);

  let now = 100_000;
  let state = initialLive(true, true, true);
  state = liveStart(state, now) as typeof state;
  state = liveFinish(state, now + 1_000, false);
  assert.equal(state.failures, 1);
  assert.equal(state.lastReadAt, null);
  assert.equal(liveWaitMs(state, now + 1_000), 60_000);
  assert.equal(liveDue(state, now + 1_000 + 59_999), false);
  assert.equal(liveDue(state, now + 1_000 + 60_000), true);

  now = now + 1_000 + 60_000;
  state = liveStart(state, now) as typeof state;
  state = liveFinish(state, now + 1_000, false);
  assert.equal(state.failures, 2);
  assert.equal(liveWaitMs(state, now + 1_000), 120_000);

  now = now + 1_000 + 120_000;
  state = liveStart(state, now) as typeof state;
  state = liveFinish(state, now + 1_000, false);
  assert.equal(state.failures, 3);
  assert.equal(liveWaitMs(state, now + 1_000), 240_000);

  now = now + 1_000 + 240_000;
  state = liveStart(state, now) as typeof state;
  state = liveFinish(state, now + 1_000, false);
  assert.equal(state.failures, 4);
  assert.equal(liveWaitMs(state, now + 1_000), 300_000);

  now = now + 1_000 + 300_000;
  state = liveStart(state, now) as typeof state;
  state = liveFinish(state, now + 1_000, false);
  assert.equal(state.failures, 5);
  assert.equal(liveWaitMs(state, now + 1_000), 300_000);

  now = now + 1_000 + 300_000;
  state = liveStart(state, now) as typeof state;
  state = liveFinish(state, now + 1_000, true);
  assert.equal(state.failures, 0);
  assert.equal(state.lastReadAt, now + 1_000);
  assert.equal(liveWaitMs(state, now + 1_000), 30_000);
  assert.equal(liveDue(state, now + 1_000 + 30_000), true);
});

test("updated words say just now, minutes, hours and days through the app's dates", () => {
  const at = new Date(2026, 11, 15, 12, 0, 0).getTime();
  assert.equal(updatedWords(null, at), null);
  assert.equal(updatedWords(Number.NaN, at), null);
  assert.equal(updatedWords(at, at), "Updated just now");
  assert.equal(updatedWords(at, at + 59_999), "Updated just now");
  assert.equal(updatedWords(at, at + 60_000), "Updated 1 minute ago");
  assert.equal(updatedWords(at, at + 2 * 60_000), "Updated 2 minutes ago");
  assert.equal(updatedWords(at, at + 60 * 60_000), "Updated 1 hour ago");
  assert.equal(updatedWords(at, at + 3 * 60 * 60_000), "Updated 3 hours ago");
  const nextDay = new Date(2026, 11, 16, 12, 0, 0).getTime();
  assert.equal(updatedWords(at, nextDay), "Updated on the 15th");
  const nextMonth = new Date(2027, 0, 5, 12, 0, 0).getTime();
  assert.equal(updatedWords(at, nextMonth), "Updated on 15th December");
});

test("new rows are the keys added since the last read, marked once and never on the first read", () => {
  assert.deepEqual(addedKeys(null, ["a", "b"]), []);
  assert.deepEqual(addedKeys(["a", "b"], ["a", "b"]), []);
  assert.deepEqual(addedKeys(["a", "b"], ["c", "a", "b", "d"]), ["c", "d"]);

  // After the read that marked c and d, the next read has them in the previous keys, so nothing is marked again.
  const previous = ["c", "a", "b", "d"];
  assert.deepEqual(addedKeys(previous, previous), []);
  assert.deepEqual(addedKeys(previous, ["a", "b", "c", "d", "e"]), ["e"]);

  // Duplicates in one read mark once, and non-string noise is ignored.
  assert.deepEqual(addedKeys([], ["x", "x", "y"]), ["x", "y"]);
  assert.deepEqual(addedKeys([], ["x", 42 as unknown as string]), ["x"]);
});
