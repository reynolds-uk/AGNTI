import test from "node:test";
import assert from "node:assert/strict";
import {
  LOADING_DELAY_MS,
  LOADING_HOLD_MS,
  initialLoading,
  loadingStep,
  nextWake,
  showsSkeleton,
} from "../src/loading-model.ts";
import type { LoadingState } from "../src/loading-model.ts";

function started(at: number): LoadingState {
  return loadingStep(initialLoading(), { type: "start", at });
}

test("the delay is 150 ms and the hold is 300 ms", () => {
  assert.equal(LOADING_DELAY_MS, 150);
  assert.equal(LOADING_HOLD_MS, 300);
});

test("nothing shows before 150 ms and the next tick is due at 150 ms", () => {
  const state = started(1_000);

  assert.equal(state.phase, "waiting");
  assert.equal(showsSkeleton(state), false);
  assert.equal(nextWake(state), 1_150);
});

test("a tick before 150 ms changes nothing; at 150 ms the skeleton shows", () => {
  let state = started(1_000);

  state = loadingStep(state, { type: "tick", at: 1_149 });
  assert.equal(state.phase, "waiting");
  assert.equal(showsSkeleton(state), false);

  state = loadingStep(state, { type: "tick", at: 1_150 });
  assert.equal(state.phase, "showing");
  assert.equal(showsSkeleton(state), true);
  assert.equal(nextWake(state), null);
});

test("loading that ends inside 150 ms never shows a skeleton", () => {
  let state = started(1_000);

  state = loadingStep(state, { type: "done", at: 1_149 });

  assert.equal(state.phase, "idle");
  assert.equal(showsSkeleton(state), false);
  assert.equal(nextWake(state), null);
});

test("loading that ends less than 300 ms after showing holds the skeleton until 300 ms are up", () => {
  let state = started(1_000);
  state = loadingStep(state, { type: "tick", at: 1_150 });
  state = loadingStep(state, { type: "done", at: 1_200 });

  assert.equal(state.phase, "holding");
  assert.equal(showsSkeleton(state), true);
  assert.equal(nextWake(state), 1_450);

  state = loadingStep(state, { type: "tick", at: 1_449 });
  assert.equal(state.phase, "holding");
  assert.equal(showsSkeleton(state), true);

  state = loadingStep(state, { type: "tick", at: 1_450 });
  assert.equal(state.phase, "idle");
  assert.equal(showsSkeleton(state), false);
  assert.equal(nextWake(state), null);
});

test("loading that ends 300 ms or more after showing goes idle at once", () => {
  let at300 = started(1_000);
  at300 = loadingStep(at300, { type: "tick", at: 1_150 });
  at300 = loadingStep(at300, { type: "done", at: 1_450 });
  assert.equal(at300.phase, "idle");
  assert.equal(showsSkeleton(at300), false);

  let later = started(1_000);
  later = loadingStep(later, { type: "tick", at: 1_150 });
  later = loadingStep(later, { type: "done", at: 2_000 });
  assert.equal(later.phase, "idle");
  assert.equal(showsSkeleton(later), false);
});

test("a second start while holding goes back to showing without a gap", () => {
  let state = started(1_000);
  state = loadingStep(state, { type: "tick", at: 1_150 });
  state = loadingStep(state, { type: "done", at: 1_200 });
  assert.equal(state.phase, "holding");
  assert.equal(showsSkeleton(state), true);

  state = loadingStep(state, { type: "start", at: 1_300 });
  assert.equal(state.phase, "showing");
  assert.equal(showsSkeleton(state), true);
  assert.equal(nextWake(state), null);

  // The skeleton has been visible since 1_150, so a done at 1_400 still holds
  // only until 1_450.
  state = loadingStep(state, { type: "done", at: 1_400 });
  assert.equal(state.phase, "holding");
  assert.equal(nextWake(state), 1_450);
});

test("done while idle and start while already loading do nothing", () => {
  const idle = initialLoading();
  assert.equal(loadingStep(idle, { type: "done", at: 500 }), idle);

  const waiting = started(1_000);
  assert.equal(loadingStep(waiting, { type: "start", at: 1_100 }), waiting);

  let showing = loadingStep(waiting, { type: "tick", at: 1_150 });
  showing = loadingStep(showing, { type: "start", at: 1_200 });
  assert.equal(showing.phase, "showing");
});

test("an event earlier than the state's time is treated as the state's time", () => {
  let state = started(1_000);
  state = loadingStep(state, { type: "done", at: 1_100 });
  assert.equal(state.phase, "idle");

  state = loadingStep(state, { type: "start", at: 900 });
  assert.equal(state.phase, "waiting");
  assert.equal(state.since, 1_100);
  assert.equal(nextWake(state), 1_250);
});
