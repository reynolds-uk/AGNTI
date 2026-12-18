import test from "node:test";
import assert from "node:assert/strict";
import { nextStep } from "../src/approve-flow.ts";
import type { FlowEvent, FlowState } from "../src/approve-flow.ts";

test("ready ignores events that are not approve or decline", () => {
  const state: FlowState = { step: "ready" };
  const events: FlowEvent[] = [
    { type: "passkey-ok" },
    { type: "passkey-cancelled" },
    { type: "passkey-failed", words: "x" },
    { type: "sent" },
    { type: "send-failed", words: "x" },
    { type: "unknown" } as unknown as FlowEvent,
  ];
  assert.deepEqual(
    events.map((event) => nextStep(state, event) === state),
    events.map(() => true),
  );
});

test("asking-passkey ignores events other than passkey results", () => {
  const state: FlowState = { step: "asking-passkey" };
  const events: FlowEvent[] = [
    { type: "approve", passkeys: true },
    { type: "decline", passkeys: false },
    { type: "sent" },
    { type: "send-failed", words: "x" },
    { type: "unknown" } as unknown as FlowEvent,
  ];
  assert.deepEqual(
    events.map((event) => nextStep(state, event) === state),
    events.map(() => true),
  );
});

test("sending ignores events other than sent and send-failed", () => {
  const state = nextStep({ step: "ready" }, { type: "decline", passkeys: false });
  const events: FlowEvent[] = [
    { type: "approve", passkeys: false },
    { type: "decline", passkeys: true },
    { type: "passkey-ok" },
    { type: "passkey-cancelled" },
    { type: "passkey-failed", words: "x" },
    { type: "unknown" } as unknown as FlowEvent,
  ];
  assert.deepEqual(
    events.map((event) => nextStep(state, event) === state),
    events.map(() => true),
  );
});

test("done ignores every event and returns the same state", () => {
  const state: FlowState = { step: "done", answer: "approve" };
  const events: FlowEvent[] = [
    { type: "approve", passkeys: true },
    { type: "decline", passkeys: false },
    { type: "passkey-ok" },
    { type: "passkey-cancelled" },
    { type: "passkey-failed", words: "x" },
    { type: "sent" },
    { type: "send-failed", words: "x" },
  ];
  assert.deepEqual(
    events.map((event) => nextStep(state, event) === state),
    events.map(() => true),
  );
});

test("error ignores every event and keeps its own words", () => {
  const state: FlowState = { step: "error", words: "already failed" };
  const events: FlowEvent[] = [
    { type: "approve", passkeys: true },
    { type: "passkey-failed", words: "a new message" },
    { type: "send-failed", words: "another message" },
    { type: "sent" },
  ];
  assert.deepEqual(
    events.map((event) => nextStep(state, event) === state),
    events.map(() => true),
  );
});

test("cancelling the passkey returns to ready", () => {
  const asking = nextStep({ step: "ready" }, { type: "approve", passkeys: true });
  assert.deepEqual(nextStep(asking, { type: "passkey-cancelled" }), { step: "ready" });
});

test("after cancelling the passkey a decline still sends and finishes", () => {
  let state = nextStep({ step: "ready" }, { type: "approve", passkeys: true });
  state = nextStep(state, { type: "passkey-cancelled" });
  state = nextStep(state, { type: "decline", passkeys: true });
  state = nextStep(state, { type: "sent" });
  assert.deepEqual(state, { step: "done", answer: "decline" });
});

test("passkey-failed prefixes words with the Face ID message and keeps text intact", () => {
  const words = '  "quoted" café 😀 日本語\tsecond line  ';
  assert.deepEqual(
    nextStep({ step: "asking-passkey" }, { type: "passkey-failed", words }),
    { step: "error", words: `Face ID did not work: ${words}` },
  );
});

test("passkey-failed with empty words keeps the trailing space after the colon", () => {
  assert.deepEqual(
    nextStep({ step: "asking-passkey" }, { type: "passkey-failed", words: "" }),
    { step: "error", words: "Face ID did not work: " },
  );
});

test("passkey-failed keeps very long words in full", () => {
  const words = "é😀".repeat(5000);
  assert.deepEqual(
    nextStep({ step: "asking-passkey" }, { type: "passkey-failed", words }),
    { step: "error", words: `Face ID did not work: ${words}` },
  );
});

test("passkey-failed turns a number in words into text", () => {
  const event = { type: "passkey-failed", words: 42 } as unknown as FlowEvent;
  assert.deepEqual(nextStep({ step: "asking-passkey" }, event), {
    step: "error",
    words: "Face ID did not work: 42",
  });
});

test("send-failed copies words without any prefix", () => {
  const state = nextStep({ step: "ready" }, { type: "approve", passkeys: false });
  const words = '  "quoted" café 😀 日本語\nline  ';
  assert.deepEqual(nextStep(state, { type: "send-failed", words }), {
    step: "error",
    words,
  });
});

test("send-failed with empty words gives an empty error message", () => {
  const state = nextStep({ step: "ready" }, { type: "decline", passkeys: false });
  assert.deepEqual(nextStep(state, { type: "send-failed", words: "" }), {
    step: "error",
    words: "",
  });
});

test("a sending state created without a tracked answer falls back to approve", () => {
  const state: FlowState = { step: "sending", how: "session" };
  assert.deepEqual(nextStep(state, { type: "sent" }), { step: "done", answer: "approve" });
});

test("two sending states keep their own approve and decline answers", () => {
  const declineState = nextStep({ step: "ready" }, { type: "decline", passkeys: false });
  const approveState = nextStep({ step: "ready" }, { type: "approve", passkeys: false });
  assert.deepEqual(
    [
      nextStep(declineState, { type: "sent" }),
      nextStep(approveState, { type: "sent" }),
    ],
    [
      { step: "done", answer: "decline" },
      { step: "done", answer: "approve" },
    ],
  );
});

test("calling nextStep twice with the same ready state gives the same sending state", () => {
  const state: FlowState = { step: "ready" };
  assert.deepEqual(
    nextStep(state, { type: "approve", passkeys: true }),
    nextStep(state, { type: "approve", passkeys: true }),
  );
});

test("calling nextStep twice on the same sending state gives the same done state", () => {
  const state = nextStep({ step: "ready" }, { type: "decline", passkeys: true });
  assert.deepEqual(
    nextStep(state, { type: "sent" }),
    nextStep(state, { type: "sent" }),
  );
});

test("approve reads passkeys by runtime truthiness for non-boolean values", () => {
  const state: FlowState = { step: "ready" };
  const event = (value: unknown) =>
    ({ type: "approve", passkeys: value }) as unknown as FlowEvent;
  assert.deepEqual(
    [0, "", null, undefined, "false", 1, [], {}].map((value) => nextStep(state, event(value))),
    [
      { step: "sending", how: "session" },
      { step: "sending", how: "session" },
      { step: "sending", how: "session" },
      { step: "sending", how: "session" },
      { step: "asking-passkey" },
      { step: "asking-passkey" },
      { step: "asking-passkey" },
      { step: "asking-passkey" },
    ],
  );
});

test("an array passed where an event object is expected is ignored while ready", () => {
  const state: FlowState = { step: "ready" };
  assert.equal(nextStep(state, [] as unknown as FlowEvent), state);
});
