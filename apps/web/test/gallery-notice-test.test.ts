import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { states } from "../src/gallery/notice-test-data.ts";
import { fetchFromGallery } from "../src/gallery/fake-fetch.ts";
import {
  NOTICE_TEST_SENDING_LINE,
  noticeTestSurface,
  parseNoticeTestReply,
} from "../src/notice-test-model.ts";
import type { NoticeTestState } from "../src/notice-test-model.ts";

type GalleryState = (typeof states)[number];
type Reply = GalleryState["replies"][string];

const STATE_NAMES = [
  "Ready to send",
  "Sending",
  "Sent to two devices",
  "Sent, but no device is signed up",
  "Refused by the notice service",
  "The server could not be reached",
  "Offline",
  "A very long reason",
];

const EXPECTED: Record<string, NoticeTestState["kind"]> = {
  "Ready to send": "idle",
  Sending: "sending",
  "Sent to two devices": "result",
  "Sent, but no device is signed up": "result",
  "Refused by the notice service": "error",
  "The server could not be reached": "error",
  Offline: "offline",
  "A very long reason": "result",
};

function stateNamed(name: string): GalleryState {
  const found = states.find((state) => state.state === name);
  if (!found) throw new Error(`missing test notice gallery state: ${name}`);
  return found;
}

function exactKeys(value: unknown, expected: string[], label: string): void {
  assert.ok(typeof value === "object" && value !== null && !Array.isArray(value), label);
  assert.deepEqual(
    Object.keys(value as Record<string, unknown>).sort(),
    [...expected].sort(),
    label,
  );
}

async function outcome(promise: Promise<unknown>): Promise<string> {
  return Promise.race([
    promise.then(() => "settled", () => "rejected"),
    Promise.resolve("pending"),
  ]);
}

async function surfaceFor(state: GalleryState): Promise<NoticeTestState> {
  const reply = state.replies["POST /api/notify/test"];
  if (reply === undefined) {
    assert.equal(state.state, "Ready to send", state.state);
    return noticeTestSurface({ online: true, sending: false, reply: null, error: null });
  }
  if ("wait" in reply) {
    assert.equal(
      await outcome(fetchFromGallery(state.replies, "/api/notify/test", { method: "POST" })),
      "pending",
      state.state,
    );
    return noticeTestSurface({ online: true, sending: true, reply: null, error: null });
  }
  if ("fail" in reply) {
    await assert.rejects(
      fetchFromGallery(state.replies, "/api/notify/test", { method: "POST" }),
      (error: unknown) => error instanceof TypeError && error.message === "Failed to fetch",
    );
    return noticeTestSurface({ online: false, sending: false, reply: null, error: null });
  }
  const response = await fetchFromGallery(state.replies, "/api/notify/test", { method: "POST" });
  assert.equal(response.status, reply.status, state.state);
  const body: unknown = await response.json();
  if (reply.status >= 400) {
    const reason = (body as { error: string }).error;
    return noticeTestSurface({ online: true, sending: false, reply: null, error: reason });
  }
  const parsed = parseNoticeTestReply(body);
  assert.ok(parsed, state.state);
  return noticeTestSurface({ online: true, sending: false, reply: parsed, error: null });
}

test("the test notice gallery lists its eight named states with one lead and plain notes", () => {
  assert.equal(states.every((state) => state.surface === "Test notice"), true);
  assert.deepEqual(states.map((state) => state.state), STATE_NAMES);
  assert.equal(new Set(states.map((state) => state.state)).size, states.length);

  const leads = states.filter((state) => state.lead === true);
  assert.equal(leads.length, 1);
  assert.equal(leads[0]?.state, "Sent to two devices");

  for (const state of states) {
    assert.equal(typeof state.note, "string", state.state);
    assert.match(state.note ?? "", /^[A-Z].*\.$/, state.state);
    assert.doesNotMatch(state.note ?? "", /!/, state.state);
    assert.doesNotMatch(state.note ?? "", /\n/, state.state);
    assert.equal(typeof state.replies, "object", state.state);
  }

  const pictures = states.map((state) => JSON.stringify({
    state: state.state,
    send: state.send === true,
    replies: Object.entries(state.replies)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, reply]) => [key, "status" in reply ? [reply.status, reply.body] : reply]),
  }));
  assert.equal(new Set(pictures).size, states.length);
});

test("every made-up reply is the shape the test notice button expects", () => {
  for (const state of states) {
    const reply: Reply | undefined = state.replies["POST /api/notify/test"];
    if (state.state === "Ready to send") {
      assert.equal(reply, undefined, state.state);
      assert.equal(state.send, undefined, state.state);
      continue;
    }
    assert.ok(reply, state.state);
    if ("wait" in reply) {
      exactKeys(reply, ["wait"], state.state);
      assert.equal(reply.wait, true, state.state);
      continue;
    }
    if ("fail" in reply) {
      exactKeys(reply, ["fail"], state.state);
      assert.equal(reply.fail, true, state.state);
      continue;
    }
    assert.equal(Number.isInteger(reply.status), true, state.state);
    if (reply.status >= 400) {
      exactKeys(reply.body, ["error"], state.state);
      const reason = (reply.body as { error: unknown }).error;
      assert.equal(typeof reason, "string", state.state);
      assert.ok(typeof reason === "string" && reason.trim().length > 0, state.state);
      assert.equal(reason.includes("!"), false, state.state);
    } else {
      assert.equal(reply.status, 200, state.state);
      assert.ok(typeof reply.body === "object" && reply.body !== null, state.state);
      const parsed = parseNoticeTestReply(reply.body);
      assert.ok(parsed, state.state);
    }
  }
});

test("each state's made-up reply reaches the state its name says", async () => {
  for (const state of states) {
    const surface = await surfaceFor(state);
    assert.equal(surface.kind, EXPECTED[state.state], state.state);
    const words = `${surface.buttonLabel}. ${surface.line}. ${surface.kind}`;
    assert.equal(words.includes("!"), false, state.state);
    assert.equal(words.includes("  "), false, state.state);
  }

  const ready = await surfaceFor(stateNamed("Ready to send"));
  assert.equal(ready.kind, "idle");
  assert.equal(ready.line, "No test notice has been sent yet.");
  assert.equal(ready.disabled, false);

  const sending = await surfaceFor(stateNamed("Sending"));
  assert.equal(sending.kind, "sending");
  assert.equal(sending.line, NOTICE_TEST_SENDING_LINE);
  assert.equal(sending.disabled, true);
  assert.equal(sending.waiting, true);

  const sent = await surfaceFor(stateNamed("Sent to two devices"));
  assert.equal(sent.kind, "result");
  assert.equal(sent.line, "Sent 2 test notices.");
  if (sent.kind === "result") assert.deepEqual(sent.reply, { sent: 2, failed: 0 });

  const none = await surfaceFor(stateNamed("Sent, but no device is signed up"));
  assert.equal(none.kind, "result");
  assert.match(none.line, /No device is signed up for notices\./);
  assert.match(none.line, /home screen/);

  const refused = await surfaceFor(stateNamed("Refused by the notice service"));
  assert.equal(refused.kind, "error");
  assert.equal(refused.line, "Send one test notice every 30 seconds at most.");
  assert.equal(refused.disabled, false);

  const unreachable = await surfaceFor(stateNamed("The server could not be reached"));
  assert.equal(unreachable.kind, "error");
  assert.equal(unreachable.line, "The server could not be reached.");

  const offline = await surfaceFor(stateNamed("Offline"));
  assert.equal(offline.kind, "offline");
  assert.equal(offline.why, "You're offline");
  assert.equal(offline.disabled, true);

  const long = await surfaceFor(stateNamed("A very long reason"));
  assert.equal(long.kind, "result");
  assert.ok(long.line.length >= 120, "the long reason must be long");
  assert.ok(long.line.endsWith("."), "the long reason must end with a full stop");
});

test("the entries draw the real test notice from the data", () => {
  const entries = readFileSync(
    fileURLToPath(new URL("../src/gallery/notice-test-entries.tsx", import.meta.url)),
    "utf8",
  );
  assert.match(entries, /export const entries = states\.map/);
  assert.match(entries, /from "\.\/notice-test-data\.ts"/);
  assert.match(entries, /from "\.\.\/notice-test\.tsx"/);
  assert.match(entries, /<NoticeTest\b/);
  assert.match(entries, /state\.send === true/);
  assert.match(entries, /new Event\(online \? "online" : "offline"\)/);
  assert.doesNotMatch(entries, /noticeTestSurface|noticeTestLine|parseNoticeTestReply/);
  assert.doesNotMatch(entries, /\bfetch\(/);
});

test("the test notice button keeps its own states and asks the server only when pressed", () => {
  const component = readFileSync(
    fileURLToPath(new URL("../src/notice-test.tsx", import.meta.url)),
    "utf8",
  );
  assert.match(component, /from "\.\/notice-test-model\.ts"/);
  assert.match(component, /noticeTestSurface\(/);
  assert.match(component, /"\/api\/notify\/test"/);
  assert.match(component, /role="status"/);
  assert.match(component, /break-words/);
  assert.doesNotMatch(component, /overflow-x-auto/);
});
