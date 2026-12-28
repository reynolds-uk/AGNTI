import assert from "node:assert/strict";
import test from "node:test";
import {
  NOTICE_TEST_FAILED_LINE,
  NOTICE_TEST_IDLE_LINE,
  NOTICE_TEST_LABEL,
  NOTICE_TEST_NONE_LINE,
  NOTICE_TEST_OFFLINE_LINE,
  NOTICE_TEST_OFFLINE_WHY,
  NOTICE_TEST_SENDING_LINE,
  NOTICE_TEST_SENDING_WHY,
  NOTICE_TEST_SENT_ONE,
  noticeTestLine,
  noticeTestSurface,
  parseNoticeTestReply,
} from "../src/notice-test-model.ts";
import type { NoticeTestInput, NoticeTestState } from "../src/notice-test-model.ts";

function input(overrides: Partial<NoticeTestInput> = {}): NoticeTestInput {
  return { online: true, sending: false, reply: null, error: null, ...overrides };
}

function words(state: NoticeTestState): string {
  return `${state.buttonLabel}. ${state.line}. ${state.kind}`;
}

test("parseNoticeTestReply keeps only well-formed counts and a plain reason", () => {
  assert.deepEqual(parseNoticeTestReply({ sent: 1, failed: 0 }), { sent: 1, failed: 0 });
  assert.deepEqual(parseNoticeTestReply({ sent: 0, failed: 0, reason: "  Phone notices are off.  " }), {
    sent: 0,
    failed: 0,
    reason: "Phone notices are off.",
  });
  assert.deepEqual(parseNoticeTestReply({ sent: 1, failed: 0, extra: "ignored" }), {
    sent: 1,
    failed: 0,
  });

  for (const bad of [
    null,
    undefined,
    42,
    "text",
    [],
    {},
    { sent: 1 },
    { failed: 0 },
    { sent: -1, failed: 0 },
    { sent: 1.5, failed: 0 },
    { sent: Number.NaN, failed: 0 },
    { sent: "1", failed: 0 },
    { sent: 1, failed: 0, reason: 42 },
    { sent: 1, failed: 0, reason: null },
    Object.defineProperty({ sent: 1, failed: 0 }, "reason", {
      get() {
        throw new Error("boom");
      },
    }),
  ]) {
    assert.equal(parseNoticeTestReply(bad), null, String(bad));
  }
});

test("noticeTestLine names sent, failed, partial, none and plain reasons in one sentence", () => {
  assert.equal(noticeTestLine({ sent: 1, failed: 0 }), NOTICE_TEST_SENT_ONE);
  assert.equal(noticeTestLine({ sent: 2, failed: 0 }), "Sent 2 test notices.");
  assert.equal(noticeTestLine({ sent: 0, failed: 1 }), NOTICE_TEST_FAILED_LINE);
  assert.equal(noticeTestLine({ sent: 2, failed: 1 }), "Sent 2 test notices; 1 failed.");
  assert.equal(noticeTestLine({ sent: 1, failed: 2 }), "Sent 1 test notice; 2 failed.");
  assert.equal(noticeTestLine({ sent: 0, failed: 0 }), NOTICE_TEST_NONE_LINE);
  assert.equal(
    noticeTestLine({ sent: 0, failed: 0, reason: "Phone notices are off." }),
    "Phone notices are off.",
  );
  assert.equal(noticeTestLine(null), NOTICE_TEST_IDLE_LINE);
  assert.equal(noticeTestLine(undefined), NOTICE_TEST_IDLE_LINE);
});

test("noticeTestSurface moves through idle, sending, result and error with a plain line", () => {
  const idle = noticeTestSurface(input());
  assert.equal(idle.kind, "idle");
  assert.equal(idle.buttonLabel, NOTICE_TEST_LABEL);
  assert.equal(idle.buttonLabel, "Send a test notice");
  assert.equal(idle.line, NOTICE_TEST_IDLE_LINE);
  assert.equal(idle.disabled, false);
  assert.equal(idle.waiting, false);
  assert.equal(idle.why, null);

  const sending = noticeTestSurface(input({ sending: true }));
  assert.equal(sending.kind, "sending");
  assert.equal(sending.line, NOTICE_TEST_SENDING_LINE);
  assert.equal(sending.why, NOTICE_TEST_SENDING_WHY);
  assert.equal(sending.disabled, true);
  assert.equal(sending.waiting, true);

  const result = noticeTestSurface(input({ reply: { sent: 1, failed: 0 } }));
  assert.equal(result.kind, "result");
  assert.equal(result.line, NOTICE_TEST_SENT_ONE);
  assert.equal(result.disabled, false);
  assert.equal(result.waiting, false);
  if (result.kind === "result") {
    assert.deepEqual(result.reply, { sent: 1, failed: 0 });
  }

  const explained = noticeTestSurface(input({ reply: { sent: 0, failed: 0, reason: "Phone notices are off." } }));
  assert.equal(explained.kind, "result");
  assert.equal(explained.line, "Phone notices are off.");

  const error = noticeTestSurface(input({ error: "  Wait 30 seconds.  " }));
  assert.equal(error.kind, "error");
  assert.equal(error.line, "Wait 30 seconds.");
  assert.equal(error.disabled, false);
  assert.equal(error.waiting, false);
  assert.equal(error.why, null);
});

test("offline wins over sending, a result and an error and gives the disabled reason", () => {
  for (const change of [
    { sending: true },
    { reply: { sent: 1, failed: 0 } },
    { error: "The test notice could not be sent." },
  ] as Partial<NoticeTestInput>[]) {
    const state = noticeTestSurface(input({ ...change, online: false }));
    assert.equal(state.kind, "offline");
    assert.equal(state.line, NOTICE_TEST_OFFLINE_LINE);
    assert.equal(state.why, NOTICE_TEST_OFFLINE_WHY);
    assert.equal(state.disabled, true);
    assert.equal(state.waiting, false);
    assert.equal(state.buttonLabel, NOTICE_TEST_LABEL);
  }
});

test("wrong-shaped input gives a safe designed state and every state is plain words", () => {
  for (const bad of [null, undefined, "text", 42, [], true]) {
    const state = noticeTestSurface(bad as unknown as NoticeTestInput);
    assert.equal(state.kind, "offline");
    assert.equal(state.buttonLabel, NOTICE_TEST_LABEL);
    assert.equal(state.disabled, true);
  }
  const missing = noticeTestSurface({ online: true } as unknown as NoticeTestInput);
  assert.equal(missing.kind, "idle");
  assert.equal(missing.line, NOTICE_TEST_IDLE_LINE);

  const wrongFields = noticeTestSurface({
    online: true,
    sending: "yes",
    reply: { sent: 1, failed: 0 },
    error: 42,
  } as unknown as NoticeTestInput);
  assert.equal(wrongFields.kind, "result");
  assert.equal(wrongFields.line, NOTICE_TEST_SENT_ONE);

  const states: NoticeTestState[] = [
    noticeTestSurface(input()),
    noticeTestSurface(input({ sending: true })),
    noticeTestSurface(input({ reply: { sent: 1, failed: 0 } })),
    noticeTestSurface(input({ reply: { sent: 0, failed: 1 } })),
    noticeTestSurface(input({ error: "Wait 30 seconds." })),
    noticeTestSurface(input({ online: false })),
  ];
  const before = input();
  const snapshot = { ...before };
  assert.deepEqual(noticeTestSurface(before), noticeTestSurface(before));
  assert.deepEqual(before, snapshot);
  for (const state of states) {
    const text = words(state);
    assert.equal(text.includes("!"), false);
    assert.equal(text.includes("  "), false);
  }
});
