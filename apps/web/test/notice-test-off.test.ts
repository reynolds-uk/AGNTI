// T66-62: Send a test notice is a button, or says why not before anything is tapped.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  NOTICE_TEST_IDLE_LINE,
  NOTICE_TEST_OFFLINE_LINE,
  NOTICE_TEST_OFF_LINE,
  NOTICE_TEST_OFF_WHY,
  noticeTestSurface,
} from "../src/notice-test-model.ts";
import type { NoticeTestInput } from "../src/notice-test-model.ts";
import { systemView } from "../src/system-model.ts";
import type { SystemReply } from "../src/system-model.ts";

function input(over: Partial<NoticeTestInput> = {}): NoticeTestInput {
  return { online: true, sending: false, reply: null, error: null, ...over };
}

function source(name: string): string {
  return readFileSync(fileURLToPath(new URL(`../src/${name}`, import.meta.url)), "utf8");
}

// Fault: the button was live with phone notices off, so a person had to tap it to learn that they were.
test("with phone notices off the button is switched off and says why, in its reason and its line", () => {
  const before = input({ setUp: false });
  for (const state of [
    noticeTestSurface(before),
    noticeTestSurface({ ...before, error: "The test notice could not be sent." }),
    noticeTestSurface({ ...before, reply: { sent: 1, failed: 0 } }),
  ]) {
    assert.equal(state.kind, "off");
    assert.equal(state.disabled, true);
    assert.equal(state.waiting, false);
    assert.equal(state.why, NOTICE_TEST_OFF_WHY);
    assert.equal(state.line, NOTICE_TEST_OFF_LINE);
  }
  assert.match(NOTICE_TEST_OFF_WHY, /Phone notices are off/);
  assert.match(NOTICE_TEST_OFF_LINE, /^Phone notices are off\./);
  assert.match(NOTICE_TEST_OFF_LINE, /a line in the settings file/);
});

test("offline wins over off, and a notice being sent finishes first", () => {
  const offline = noticeTestSurface(input({ online: false, setUp: false }));
  assert.equal(offline.kind, "offline");
  assert.equal(offline.line, NOTICE_TEST_OFFLINE_LINE);
  assert.equal(noticeTestSurface(input({ sending: true, setUp: false })).kind, "sending");
});

test("not known and on give the same states as before", () => {
  const cases: NoticeTestInput[] = [
    input(),
    input({ sending: true }),
    input({ online: false }),
    input({ error: "The test notice could not be sent." }),
    input({ reply: { sent: 1, failed: 0 } }),
  ];
  for (const each of cases) {
    const today = noticeTestSurface(each);
    for (const setUp of [true, null, undefined]) {
      assert.deepEqual(noticeTestSurface({ ...each, setUp }), today);
    }
  }
  assert.equal(noticeTestSurface(input()).line, NOTICE_TEST_IDLE_LINE);
  assert.equal(noticeTestSurface(input()).disabled, false);
});

// Fault: the quiet look is grey words with no edge, so nobody could tell that it was a button.
test("the button has the ordinary secondary look and the Status page says when notices are off", () => {
  const component = source("notice-test.tsx");
  assert.doesNotMatch(component, /look="quiet"/);
  assert.match(component, /look="secondary"/);
  assert.match(source("system.tsx"), /row\.key === "notices" && <NoticeTest setUp=\{row\.tone !== "off"\} \/>/);

  const reply = (configured: boolean): SystemReply => ({
    status: {
      version: null, schema: 1, record: "ok", recordReason: null,
      chatModel: { name: null, reachable: null },
      workshop: { configured: false, reachable: null, running: null },
      notices: { configured, devices: configured ? 1 : 0 },
      lastBackup: null, factory: { configured: false }, workers: [], startedAt: "2026-12-28T08:00:00.000Z",
    },
    settings: [],
    parts: [],
  });
  const tone = (configured: boolean) =>
    systemView(reply(configured), new Date(2026, 11, 28, 12, 0)).rows.find((row) => row.key === "notices")?.tone;
  assert.equal(tone(false), "off");
  assert.notEqual(tone(true), "off");
});
