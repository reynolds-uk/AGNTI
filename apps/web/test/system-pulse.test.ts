import test from "node:test";
import assert from "node:assert/strict";
import {
  ACCOUNT_STATUS_MS,
  SYSTEM_PULSE_MS,
  attentionDue,
  attentionFinish,
  attentionStart,
  attentionWaitMs,
  checkedWords,
  initialAttention,
  initialPulse,
  pulseClosed,
  pulseDue,
  pulseFinish,
  pulseStart,
  pulseVisible,
  pulseWaitMs,
} from "../src/system-pulse-model.ts";

test("the System screen reads at once, then every 30 seconds, one at a time", () => {
  assert.equal(SYSTEM_PULSE_MS, 30_000);
  let now = 0;
  let state = initialPulse(true, true);

  assert.equal(pulseDue(state, now), true);
  assert.equal(pulseWaitMs(state, now), 0);

  const first = pulseStart(state, now);
  assert.ok(first);
  state = first;
  assert.equal(state.inFlight, true);

  // Time passing while a read is in flight never starts a second one.
  now = SYSTEM_PULSE_MS;
  assert.equal(pulseDue(state, now), false);
  assert.equal(pulseStart(state, now), null);
  assert.equal(pulseWaitMs(state, now), null);

  now = 1_000;
  state = pulseFinish(state, now, true);
  assert.equal(state.inFlight, false);
  assert.equal(state.lastCheckedAt, 1_000);
  assert.equal(pulseWaitMs(state, now), 30_000);

  now = SYSTEM_PULSE_MS;
  assert.equal(pulseDue(state, now), false);
  now = SYSTEM_PULSE_MS + 1_000;
  assert.equal(pulseDue(state, now), true);
  assert.equal(pulseWaitMs(state, now), 0);

  const second = pulseStart(state, now);
  assert.ok(second);
  state = pulseFinish(second, now + 2_000, false);
  assert.equal(state.lastCheckedAt, 1_000);
  assert.equal(state.lastAttemptAt, now + 2_000);
  assert.equal(pulseDue(state, now + 2_000 + SYSTEM_PULSE_MS - 1), false);
  assert.equal(pulseDue(state, now + 2_000 + SYSTEM_PULSE_MS), true);
});

test("the pulse never starts while the page is hidden and stops when the screen closes", () => {
  let now = 0;
  let state = initialPulse(true, false);
  assert.equal(pulseDue(state, now), false);
  assert.equal(pulseWaitMs(state, now), null);
  assert.equal(pulseStart(state, now), null);

  state = pulseVisible(state, true);
  assert.equal(pulseDue(state, now), true);
  const started = pulseStart(state, now);
  assert.ok(started);
  state = pulseFinish(started, 1_000, true);

  now = 10_000;
  state = pulseVisible(state, false);
  assert.equal(pulseDue(state, now + SYSTEM_PULSE_MS), false);
  assert.equal(pulseWaitMs(state, now + SYSTEM_PULSE_MS), null);

  now = 60_000;
  state = pulseVisible(state, true);
  assert.equal(pulseDue(state, now), true);

  const closed = pulseClosed(state);
  assert.equal(pulseDue(closed, now), false);
  assert.equal(pulseStart(closed, now), null);
  assert.equal(pulseWaitMs(closed, now), null);
});

test("checked words say how long ago in plain words and update with the clock", () => {
  const checkedAt = 100_000;
  assert.equal(checkedWords(null, checkedAt), "Not checked yet");
  assert.equal(checkedWords(checkedAt, checkedAt), "Checked just now");
  assert.equal(checkedWords(checkedAt, checkedAt - 5_000), "Checked just now");
  assert.equal(checkedWords(checkedAt, checkedAt + 1_000), "Checked 1 second ago");
  assert.equal(checkedWords(checkedAt, checkedAt + 12_000), "Checked 12 seconds ago");
  assert.equal(checkedWords(checkedAt, checkedAt + 59_000), "Checked 59 seconds ago");
  assert.equal(checkedWords(checkedAt, checkedAt + 60_000), "Checked 1 minute ago");
  assert.equal(checkedWords(checkedAt, checkedAt + 120_000), "Checked 2 minutes ago");
  assert.equal(checkedWords(checkedAt, checkedAt + 3_600_000), "Checked 1 hour ago");
  assert.equal(checkedWords(checkedAt, checkedAt + 90_000_000), "Checked 1 day ago");
});

test("the account status is read at most once a minute and never twice at once", () => {
  assert.equal(ACCOUNT_STATUS_MS, 60_000);
  let now = 0;
  let state = initialAttention();
  assert.equal(attentionDue(state, now), true);
  assert.equal(attentionWaitMs(state, now), 0);

  state = attentionStart(state, now);
  assert.equal(state.inFlight, true);
  assert.equal(attentionDue(state, now), false);
  assert.equal(attentionWaitMs(state, now), null);

  // Even a minute later nothing else starts while this read is in flight.
  now = ACCOUNT_STATUS_MS;
  assert.equal(attentionDue(state, now), false);

  now = 5_000;
  state = attentionFinish(state, now, true, true);
  assert.equal(state.problem, true);
  assert.equal(state.inFlight, false);
  assert.equal(attentionWaitMs(state, now), ACCOUNT_STATUS_MS - 5_000);
  assert.equal(attentionDue(state, ACCOUNT_STATUS_MS - 1), false);
  assert.equal(attentionDue(state, ACCOUNT_STATUS_MS), true);

  state = attentionStart(state, ACCOUNT_STATUS_MS);
  state = attentionFinish(state, ACCOUNT_STATUS_MS + 500, false, false);
  assert.equal(state.problem, true);
  assert.equal(attentionDue(state, ACCOUNT_STATUS_MS + 59_999), false);
  assert.equal(attentionDue(state, ACCOUNT_STATUS_MS * 2), true);

  state = attentionStart(state, ACCOUNT_STATUS_MS * 2);
  state = attentionFinish(state, ACCOUNT_STATUS_MS * 2 + 500, false, true);
  assert.equal(state.problem, false);
});
