import test from "node:test";
import assert from "node:assert/strict";
import {
  AWAY_WORDS,
  BACK_FOR_MS,
  BACK_WORDS,
  FAILURE_BURST_MS,
  OFFLINE_AFTER_MS,
  OFFLINE_WORDS,
  initialOnline,
  onBrowserOffline,
  onBrowserOnline,
  onCallFailed,
  onCallSucceeded,
  onlineDeadline,
  onlineLine,
  onlinePhase,
  settleOnline,
} from "../src/online-model.ts";

const T0 = 1_000_000;

test("the lines match the words the app shows", () => {
  assert.equal(OFFLINE_WORDS, "You're offline. What you see may be out of date.");
  assert.equal(BACK_WORDS, "Back online.");
  assert.equal(onlineLine("online"), null);
  assert.equal(onlineLine("offline"), OFFLINE_WORDS);
  assert.equal(onlineLine("back"), BACK_WORDS);
  assert.equal(AWAY_WORDS, "Can't reach AGNTI. What you see may be out of date.");
  assert.equal(onlineLine("offline", true), AWAY_WORDS, "a device with a network is not the one that is offline");
  assert.equal(onlineLine("online", true), null);
});

test("the app starts online when the browser says online, and stays online", () => {
  let state = initialOnline(true);
  assert.equal(onlinePhase(state, T0), "online");
  state = onBrowserOnline(state, T0 + 10);
  assert.equal(onlinePhase(state, T0 + 10), "online");
  state = onCallSucceeded(state, T0 + 20);
  assert.equal(onlinePhase(state, T0 + 20), "online");
  assert.equal(onlineDeadline(state, T0 + 20), null);
});

test("the app starts offline when the browser says offline", () => {
  const state = initialOnline(false);
  assert.equal(onlinePhase(state, T0), "offline");
  assert.equal(onlineDeadline(state, T0), null);
});

test("a browser offline event makes the app offline at once", () => {
  const state = onBrowserOffline(initialOnline(true), T0);
  assert.equal(onlinePhase(state, T0), "offline");
});

test("a browser online event returns from offline through back, then online", () => {
  let state = onBrowserOffline(initialOnline(true), T0);
  state = onBrowserOnline(state, T0 + 100);
  assert.equal(onlinePhase(state, T0 + 100), "back");
  assert.equal(onlinePhase(state, T0 + 100 + BACK_FOR_MS - 1), "back");
  assert.equal(onlinePhase(state, T0 + 100 + BACK_FOR_MS), "online");
});

test("a call that succeeds returns from offline through back, then online", () => {
  let state = onBrowserOffline(initialOnline(true), T0);
  state = onCallSucceeded(state, T0 + 100);
  assert.equal(onlinePhase(state, T0 + 100), "back");
  assert.equal(onlinePhase(state, T0 + 100 + BACK_FOR_MS - 1), "back");
  assert.equal(onlinePhase(state, T0 + 100 + BACK_FOR_MS), "online");
});

test("a single failed call while online does not flicker, and three seconds makes it offline", () => {
  let state = initialOnline(true);
  state = onCallFailed(state, T0);
  assert.equal(onlinePhase(state, T0), "online");
  assert.equal(onlineDeadline(state, T0), T0 + OFFLINE_AFTER_MS);
  assert.equal(onlinePhase(state, T0 + OFFLINE_AFTER_MS - 1), "online");
  assert.equal(onlinePhase(state, T0 + OFFLINE_AFTER_MS), "offline");
});

test("a second failed call after the burst goes offline at once", () => {
  let state = initialOnline(true);
  state = onCallFailed(state, T0);
  state = onCallFailed(state, T0 + FAILURE_BURST_MS + 1);
  assert.equal(onlinePhase(state, T0 + FAILURE_BURST_MS + 1), "offline");
});

test("a successful call clears a pending first failure", () => {
  let state = initialOnline(true);
  state = onCallFailed(state, T0);
  state = onCallSucceeded(state, T0 + 100);
  assert.equal(onlinePhase(state, T0 + OFFLINE_AFTER_MS + 1000), "online");
  assert.equal(onlineDeadline(state, T0 + 100), null);
  state = onCallFailed(state, T0 + OFFLINE_AFTER_MS + 2000);
  assert.equal(onlinePhase(state, T0 + OFFLINE_AFTER_MS + 2000), "online");
});

test("many calls failing at once count as one failure, not two", () => {
  let state = initialOnline(true);
  for (let i = 0; i < 25; i += 1) state = onCallFailed(state, T0 + i);
  assert.equal(onlinePhase(state, T0 + 25), "online");
  assert.equal(onlinePhase(state, T0 + OFFLINE_AFTER_MS - 1), "online");
  assert.equal(onlinePhase(state, T0 + OFFLINE_AFTER_MS), "offline");
});

test("many calls failing at once stay one failure even when they arrive close together", () => {
  let state = initialOnline(true);
  state = onCallFailed(state, T0);
  state = onCallFailed(state, T0 + 100);
  state = onCallFailed(state, T0 + 200);
  assert.equal(onlinePhase(state, T0 + 200), "online");
  assert.equal(onlineDeadline(state, T0 + 200), T0 + OFFLINE_AFTER_MS);
  state = onCallFailed(state, T0 + 1000);
  assert.equal(onlinePhase(state, T0 + 1000), "offline");
});

test("a failure while back ends the back line without flickering, then obeying the three seconds", () => {
  let state = initialOnline(false);
  state = onCallSucceeded(state, T0);
  assert.equal(onlinePhase(state, T0), "back");
  state = onCallFailed(state, T0 + 100);
  assert.equal(onlinePhase(state, T0 + 100), "online");
  assert.equal(onlinePhase(state, T0 + 100 + OFFLINE_AFTER_MS - 1), "online");
  assert.equal(onlinePhase(state, T0 + 100 + OFFLINE_AFTER_MS), "offline");
});

test("a browser offline event during back returns to offline at once", () => {
  let state = initialOnline(false);
  state = onCallSucceeded(state, T0);
  assert.equal(onlinePhase(state, T0), "back");
  state = onBrowserOffline(state, T0 + 100);
  assert.equal(onlinePhase(state, T0 + 100), "offline");
});

test("a duplicate online event during back does not restart the back timer", () => {
  let state = initialOnline(false);
  state = onBrowserOnline(state, T0);
  state = onBrowserOnline(state, T0 + 2000);
  assert.equal(onlinePhase(state, T0 + 2999), "back");
  assert.equal(onlinePhase(state, T0 + 3000), "online");
});

test("a call succeeding while the browser says offline still counts as back", () => {
  let state = initialOnline(false);
  state = onCallSucceeded(state, T0);
  assert.equal(onlinePhase(state, T0), "back");
  assert.equal(onlinePhase(state, T0 + BACK_FOR_MS), "online");
});

test("events in odd orders settle to a calm answer", () => {
  let state = initialOnline(true);
  state = onBrowserOffline(state, T0);
  state = onBrowserOnline(state, T0 + 100);
  state = onBrowserOffline(state, T0 + 200);
  assert.equal(onlinePhase(state, T0 + 200), "offline");
  state = onBrowserOnline(state, T0 + 300);
  state = onBrowserOnline(state, T0 + 400);
  assert.equal(onlinePhase(state, T0 + 300), "back");
  assert.equal(onlinePhase(state, T0 + 300 + BACK_FOR_MS), "online");
  state = onBrowserOffline(state, T0 + 10_000);
  state = onCallFailed(state, T0 + 10_100);
  assert.equal(onlinePhase(state, T0 + 10_100), "offline");
});

test("the settling function is pure and reports the next deadline", () => {
  const initial = initialOnline(true);
  const failed = onCallFailed(initial, T0);
  assert.equal(initial.failures, 0);
  assert.equal(failed.failures, 1);
  assert.equal(onlineDeadline(failed, T0), T0 + OFFLINE_AFTER_MS);
  assert.equal(onlinePhase(settleOnline(failed, T0 + OFFLINE_AFTER_MS), T0 + OFFLINE_AFTER_MS), "offline");

  let state = onBrowserOffline(initial, T0);
  assert.equal(onlineDeadline(state, T0), null);
  state = onBrowserOnline(state, T0 + 500);
  assert.equal(onlineDeadline(state, T0 + 500), T0 + 500 + BACK_FOR_MS);
  assert.equal(onlinePhase(state, T0 + 500 + BACK_FOR_MS), "online");
  assert.equal(onlineDeadline(state, T0 + 500 + BACK_FOR_MS), null);
});
