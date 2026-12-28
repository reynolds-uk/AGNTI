import test from "node:test";
import assert from "node:assert/strict";
import {
  BACK_FOR_MS,
  FAILURE_BURST_MS,
  OFFLINE_AFTER_MS,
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
import type { OnlinePhase, OnlineState } from "../src/online-model.ts";

const T0 = 1_000_000;

// Fault: a null state threw instead of answering with the safe offline state.
test("empty or missing input is treated as offline without throwing", () => {
  assert.equal(onlineLine("" as OnlinePhase), null);
  const empty = {} as OnlineState;
  assert.equal(onlinePhase(empty, T0), "offline");
  assert.equal(onlineDeadline(empty, T0), null);
  assert.deepEqual(settleOnline(empty, T0), {
    browserOnline: false,
    offline: true,
    failures: 0,
    firstFailureAt: null,
    lastFailureAt: null,
    backUntil: null,
  });

  const nothing = null as unknown as OnlineState;
  assert.equal(onlinePhase(nothing, T0), "offline");
  assert.equal(onlineDeadline(nothing, T0), null);
  assert.equal(initialOnline(undefined as unknown as boolean).offline, true);
});

test("wrong types and wrong shapes produce plain safe answers", () => {
  const oddState = {
    browserOnline: "true",
    offline: "no",
    failures: -3,
    firstFailureAt: NaN,
    lastFailureAt: Infinity,
    backUntil: "later",
  } as unknown as OnlineState;
  assert.equal(onlinePhase(oddState, T0), "offline");
  assert.equal(onlineDeadline(oddState, T0), null);

  const oddOnline = {
    browserOnline: true,
    offline: "no",
    failures: "many",
    firstFailureAt: "soon",
    lastFailureAt: {},
    backUntil: [],
  } as unknown as OnlineState;
  assert.equal(onlinePhase(oddOnline, T0), "online");
  assert.equal(onlineDeadline(oddOnline, T0), null);

  const state = initialOnline(true);
  assert.equal(onlinePhase(state, "later" as unknown as number), "online");
  assert.equal(onlinePhase(state, Symbol("now") as unknown as number), "online");
  assert.equal(onlinePhase(state, NaN), "online");
});

test("invalid event times stay plain and finite", () => {
  const state = onBrowserOnline(initialOnline(false), undefined as unknown as number);
  assert.equal(onlinePhase(state, 0), "back");
  assert.equal(onlineDeadline(state, 0), BACK_FOR_MS);

  const saved = onCallSucceeded(state, {} as unknown as number);
  assert.equal(onlinePhase(saved, 0), "back");

  const failed = onCallFailed(initialOnline(true), null as unknown as number);
  assert.equal(onlineDeadline(failed, 0), OFFLINE_AFTER_MS);
  assert.equal(onlinePhase(failed, OFFLINE_AFTER_MS), "offline");
});

test("missing fields are filled in and cannot leave a failure stuck", () => {
  const onlineOnly = { browserOnline: true } as OnlineState;
  assert.equal(onlinePhase(onlineOnly, T0), "online");
  assert.equal(onlineDeadline(onlineOnly, T0), null);

  const brokenFailure = {
    browserOnline: true,
    offline: false,
    failures: 4,
  } as unknown as OnlineState;
  assert.equal(onlinePhase(brokenFailure, T0 + 10 * OFFLINE_AFTER_MS), "online");
  assert.equal(onlineDeadline(brokenFailure, T0), null);
});

test("text with quotes, emoji and non-English letters is ignored safely", () => {
  assert.equal(onlineLine("\"offline\"" as OnlinePhase), null);
  assert.equal(onlineLine("😀" as OnlinePhase), null);
  assert.equal(onlineLine("在线" as OnlinePhase), null);

  const state = {
    ...initialOnline(true),
    note: "He said \"ok\" 😀 日本語",
  } as unknown as OnlineState;
  assert.equal(onlinePhase(state, T0), "online");
  assert.equal(onlineDeadline(state, T0), null);
  assert.equal(onlineLine(onlinePhase(state, T0)), null);
});

test("keys such as toString and __proto__ do not break the state", () => {
  const raw = JSON.parse(
    '{"browserOnline":true,"offline":false,"failures":1,"firstFailureAt":1000000,"lastFailureAt":1000000,"backUntil":null,"__proto__":{"browserOnline":false},"toString":"not a function"}',
  ) as OnlineState;
  assert.equal(onlinePhase(raw, T0), "online");
  assert.equal(onlinePhase(raw, T0 + OFFLINE_AFTER_MS), "offline");
  assert.equal(({} as { browserOnline?: unknown }).browserOnline, undefined);

  const bare = Object.assign(Object.create(null), initialOnline(true)) as OnlineState;
  assert.equal(onlinePhase(bare, T0), "online");
  assert.equal(onlineDeadline(bare, T0), null);

  const overridden = {
    ...initialOnline(true),
    toString: () => {
      throw new Error("toString must not be called");
    },
  } as unknown as OnlineState;
  assert.equal(onlinePhase(overridden, T0), "online");
  assert.equal(settleOnline(overridden, T0).browserOnline, true);
});

test("repeated calls with the same inputs give the same answer", () => {
  const state = onCallFailed(initialOnline(true), T0);
  const before = { ...state };
  const firstPhase = onlinePhase(state, T0 + 100);
  const firstDeadline = onlineDeadline(state, T0 + 100);
  for (let i = 0; i < 10; i += 1) {
    assert.equal(onlinePhase(state, T0 + 100), firstPhase);
    assert.equal(onlineDeadline(state, T0 + 100), firstDeadline);
    assert.deepEqual(settleOnline(state, T0 + 100), settleOnline(state, T0 + 100));
  }
  assert.deepEqual(state, before);
});

test("the largest safe timestamp and one past it are handled without throwing", () => {
  const max = Number.MAX_SAFE_INTEGER;
  const state = onBrowserOnline(onBrowserOffline(initialOnline(true), max), max);
  assert.equal(onlinePhase(state, max), "back");
  const deadline = onlineDeadline(state, max);
  assert.equal(typeof deadline, "number");
  assert.ok(deadline !== null && deadline > max);
  assert.equal(onlinePhase(state, max + 1), "back");
  assert.equal(onlinePhase(state, deadline as number), "online");

  const failed = onCallFailed(initialOnline(true), max);
  assert.equal(onlineDeadline(failed, max), max + OFFLINE_AFTER_MS);
  assert.equal(onlinePhase(failed, max + OFFLINE_AFTER_MS), "offline");
});

test("a hundred calls failing in one tick count as one failure", () => {
  let state = initialOnline(true);
  for (let i = 0; i < 100; i += 1) state = onCallFailed(state, T0);
  assert.equal(state.failures, 1);
  assert.equal(onlinePhase(state, T0), "online");
  assert.equal(onlineDeadline(state, T0), T0 + OFFLINE_AFTER_MS);
  assert.equal(onlinePhase(state, T0 + OFFLINE_AFTER_MS - 1), "online");
  assert.equal(onlinePhase(state, T0 + OFFLINE_AFTER_MS), "offline");
});

test("a success arriving between two failures starts a fresh failure window", () => {
  let state = onCallFailed(initialOnline(true), T0);
  state = onCallSucceeded(state, T0 + 100);
  state = onCallFailed(state, T0 + 200);
  assert.equal(state.failures, 1);
  assert.equal(onlinePhase(state, T0 + 200), "online");
  assert.equal(onlineDeadline(state, T0 + 200), T0 + 200 + OFFLINE_AFTER_MS);
  assert.equal(onlinePhase(state, T0 + 200 + OFFLINE_AFTER_MS - 1), "online");
  assert.equal(onlinePhase(state, T0 + 200 + OFFLINE_AFTER_MS), "offline");
});

test("calls that succeed while the browser says offline come back once, then stay online", () => {
  let state = initialOnline(false);
  state = onCallSucceeded(state, T0);
  assert.equal(onlinePhase(state, T0), "back");
  state = onCallSucceeded(state, T0 + 1000);
  assert.equal(onlineDeadline(state, T0 + 1000), T0 + BACK_FOR_MS);
  assert.equal(onlinePhase(state, T0 + BACK_FOR_MS - 1), "back");
  assert.equal(onlinePhase(state, T0 + BACK_FOR_MS), "online");
  state = onCallSucceeded(state, T0 + BACK_FOR_MS + 1000);
  assert.equal(onlinePhase(state, T0 + BACK_FOR_MS + 1000), "online");
  assert.equal(onlineDeadline(state, T0 + BACK_FOR_MS + 1000), null);
});

test("the browser saying online while every call fails still goes offline", () => {
  let state = onBrowserOnline(initialOnline(true), T0);
  for (let i = 0; i < 5; i += 1) {
    state = onCallFailed(state, T0 + 500 * i);
  }
  assert.equal(state.browserOnline, true);
  assert.equal(onlinePhase(state, T0 + 2000), "offline");
  assert.equal(onlineDeadline(state, T0 + 2000), null);
  for (let i = 0; i < 5; i += 1) {
    state = onCallFailed(state, T0 + 3000 + 100 * i);
  }
  assert.equal(onlinePhase(state, T0 + 4000), "offline");
});

test("time going backwards does not throw or end back early", () => {
  const state = onBrowserOnline(onBrowserOffline(initialOnline(true), T0), T0);
  assert.equal(onlinePhase(state, T0 - 10_000), "back");
  assert.equal(onlinePhase(state, T0), "back");
  assert.equal(onlinePhase(state, T0 + BACK_FOR_MS), "online");

  const failed = onCallFailed(initialOnline(true), T0);
  assert.equal(onlinePhase(failed, T0 - 10_000), "online");
  assert.equal(onlineDeadline(failed, T0 - 10_000), T0 + OFFLINE_AFTER_MS);
  assert.equal(onlinePhase(failed, T0 + OFFLINE_AFTER_MS), "offline");
});

// Fault: a failure with a backwards clock far from the last failure was treated as the same burst.
test("a failure far earlier than the last failure starts a new wave", () => {
  let state = onCallFailed(initialOnline(true), T0);
  state = onCallFailed(state, T0 - 10_000);
  assert.equal(onlinePhase(state, T0 - 10_000), "offline");

  let jitter = onCallFailed(initialOnline(true), T0);
  jitter = onCallFailed(jitter, T0 - 100);
  assert.equal(jitter.failures, 1);
  assert.equal(onlinePhase(jitter, T0), "online");
  assert.equal(onlineDeadline(jitter, T0), T0 + OFFLINE_AFTER_MS);
});

test("the back state ends exactly on its limit", () => {
  const state = onBrowserOnline(onBrowserOffline(initialOnline(true), T0), T0);
  const end = T0 + BACK_FOR_MS;
  const before = settleOnline(state, end - 1);
  assert.equal(before.backUntil, end);
  assert.equal(onlineDeadline(state, end - 1), end);
  assert.equal(onlinePhase(state, end - 1), "back");
  const exact = settleOnline(state, end);
  assert.equal(exact.backUntil, null);
  assert.equal(onlinePhase(state, end), "online");
  const after = settleOnline(state, end + 1);
  assert.equal(after.backUntil, null);
});

test("no events at all for an hour leaves an online app online and a failed app offline", () => {
  const hour = 60 * 60 * 1000;
  const idle = initialOnline(true);
  assert.equal(onlinePhase(idle, T0 + hour), "online");
  assert.equal(onlineDeadline(idle, T0 + hour), null);
  assert.deepEqual(settleOnline(idle, T0 + hour), idle);

  const failed = onCallFailed(initialOnline(true), T0);
  assert.equal(onlinePhase(failed, T0 + OFFLINE_AFTER_MS - 1), "online");
  assert.equal(onlinePhase(failed, T0 + hour), "offline");
  assert.equal(onlineDeadline(failed, T0 + hour), null);
});

test("the failure burst boundary is exact", () => {
  let close = onCallFailed(initialOnline(true), T0);
  close = onCallFailed(close, T0 + FAILURE_BURST_MS - 1);
  assert.equal(close.failures, 1);
  assert.equal(onlinePhase(close, T0 + FAILURE_BURST_MS - 1), "online");
  assert.equal(onlineDeadline(close, T0 + FAILURE_BURST_MS - 1), T0 + OFFLINE_AFTER_MS);

  let apart = onCallFailed(initialOnline(true), T0);
  apart = onCallFailed(apart, T0 + FAILURE_BURST_MS);
  assert.equal(onlinePhase(apart, T0 + FAILURE_BURST_MS), "offline");
});

test("a call succeeding while back does not restart the back timer", () => {
  let state = onBrowserOnline(onBrowserOffline(initialOnline(true), T0), T0);
  state = onCallSucceeded(state, T0 + 2000);
  assert.equal(onlineDeadline(state, T0 + 2000), T0 + BACK_FOR_MS);
  assert.equal(onlinePhase(state, T0 + BACK_FOR_MS - 1), "back");
  assert.equal(onlinePhase(state, T0 + BACK_FOR_MS), "online");
});

test("a browser online event while already online keeps a pending failure", () => {
  let state = onCallFailed(initialOnline(true), T0);
  state = onBrowserOnline(state, T0 + 500);
  assert.equal(state.failures, 1);
  assert.equal(onlineDeadline(state, T0 + 500), T0 + OFFLINE_AFTER_MS);
  assert.equal(onlinePhase(state, T0 + OFFLINE_AFTER_MS), "offline");
});

test("stale failure fields are cleared whenever the app is offline", () => {
  const odd = {
    browserOnline: false,
    offline: false,
    failures: 5,
    firstFailureAt: T0,
    lastFailureAt: T0,
    backUntil: T0 + 5000,
  } as OnlineState;
  assert.deepEqual(settleOnline(odd, T0), {
    browserOnline: false,
    offline: true,
    failures: 0,
    firstFailureAt: null,
    lastFailureAt: null,
    backUntil: null,
  });

  const again = onBrowserOffline(initialOnline(true), T0);
  assert.equal(again.browserOnline, false);
  assert.equal(again.offline, true);
  assert.equal(again.failures, 0);
  assert.equal(again.backUntil, null);
});
