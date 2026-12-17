import test from "node:test";
import assert from "node:assert/strict";
import { nextStep } from "../src/approve-flow.ts";

test("approve with passkeys asks for the passkey and sends with the passkey", () => {
  let state = nextStep({ step: "ready" }, { type: "approve", passkeys: true });
  assert.deepEqual(state, { step: "asking-passkey" });
  state = nextStep(state, { type: "passkey-ok" });
  assert.deepEqual(state, { step: "sending", how: "passkey" });
  state = nextStep(state, { type: "sent" });
  assert.deepEqual(state, { step: "done", answer: "approve" });
});

test("approve without passkeys sends straight away with the session", () => {
  let state = nextStep({ step: "ready" }, { type: "approve", passkeys: false });
  assert.deepEqual(state, { step: "sending", how: "session" });
  state = nextStep(state, { type: "sent" });
  assert.deepEqual(state, { step: "done", answer: "approve" });
});

test("decline always sends straight away with the session", () => {
  let state = nextStep({ step: "ready" }, { type: "decline", passkeys: true });
  assert.deepEqual(state, { step: "sending", how: "session" });
  state = nextStep(state, { type: "sent" });
  assert.deepEqual(state, { step: "done", answer: "decline" });

  state = nextStep({ step: "ready" }, { type: "decline", passkeys: false });
  assert.deepEqual(state, { step: "sending", how: "session" });
  state = nextStep(state, { type: "sent" });
  assert.deepEqual(state, { step: "done", answer: "decline" });
});

test("cancelling the passkey goes back to ready", () => {
  const asking = nextStep({ step: "ready" }, { type: "approve", passkeys: true });
  assert.deepEqual(nextStep(asking, { type: "passkey-cancelled" }), { step: "ready" });
});

test("a passkey failure is an error with its words", () => {
  const asking = nextStep({ step: "ready" }, { type: "approve", passkeys: true });
  assert.deepEqual(nextStep(asking, { type: "passkey-failed", words: "it timed out" }), {
    step: "error",
    words: "Face ID did not work: it timed out",
  });
});

test("a send failure is an error with its words", () => {
  const sending = nextStep({ step: "ready" }, { type: "approve", passkeys: false });
  assert.deepEqual(nextStep(sending, { type: "send-failed", words: "the Record machine did not answer" }), {
    step: "error",
    words: "the Record machine did not answer",
  });
});

test("events in the wrong state change nothing", () => {
  const ready = { step: "ready" } as const;
  for (const event of [
    { type: "passkey-ok" },
    { type: "passkey-cancelled" },
    { type: "passkey-failed", words: "no" },
    { type: "sent" },
    { type: "send-failed", words: "no" },
  ] as const) {
    assert.deepEqual(nextStep(ready, event), ready);
  }

  const asking = nextStep(ready, { type: "approve", passkeys: true });
  for (const event of [
    { type: "approve", passkeys: true },
    { type: "decline", passkeys: false },
    { type: "sent" },
    { type: "send-failed", words: "no" },
  ] as const) {
    assert.deepEqual(nextStep(asking, event), asking);
  }

  const sending = { step: "sending", how: "session" } as const;
  for (const event of [
    { type: "approve", passkeys: true },
    { type: "decline", passkeys: false },
    { type: "passkey-ok" },
    { type: "passkey-cancelled" },
    { type: "passkey-failed", words: "no" },
  ] as const) {
    assert.deepEqual(nextStep(sending, event), sending);
  }

  const done = { step: "done", answer: "approve" } as const;
  for (const event of [
    { type: "approve", passkeys: true },
    { type: "decline", passkeys: false },
    { type: "passkey-ok" },
    { type: "passkey-cancelled" },
    { type: "passkey-failed", words: "no" },
    { type: "sent" },
    { type: "send-failed", words: "no" },
  ] as const) {
    assert.deepEqual(nextStep(done, event), done);
  }

  const error = { step: "error", words: "something" } as const;
  for (const event of [
    { type: "approve", passkeys: true },
    { type: "decline", passkeys: false },
    { type: "passkey-ok" },
    { type: "passkey-cancelled" },
    { type: "passkey-failed", words: "no" },
    { type: "sent" },
    { type: "send-failed", words: "no" },
  ] as const) {
    assert.deepEqual(nextStep(error, event), error);
  }
});
