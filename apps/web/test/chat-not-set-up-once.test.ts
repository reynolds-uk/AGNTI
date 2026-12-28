// T66-47: Chat says it is not set up once, with the System link, and the send button says the same line.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  CHAT_NO_MODEL_BEFORE,
  CHAT_NO_MODEL_LINE,
  CHAT_SYSTEM_HREF,
  CHAT_SYSTEM_LABEL,
  chatGuide,
  chatSendWhy,
  chatSurface,
} from "../src/chat-status.ts";
import type { ChatStatus } from "../src/chat-status.ts";
import { states } from "../src/gallery/chat-data.ts";

const REASON = "Chat needs a model server running on this machine, with one of its models chosen. AGNTI looks for it at http://127.0.0.1:11434.";
const REASON_LINE = "Chat needs a model server running on this machine, with one of its models chosen. AGNTI looks for it at http://127.0.0.1:11434. Check System.";
const ON: ChatStatus = { on: true, model: "a model" };

function chatSource(): string {
  return readFileSync(fileURLToPath(new URL("../src/screens/Chat.tsx", import.meta.url)), "utf8");
}

test("off with the server's reason shows that reason once with the System link and the same send hint", () => {
  const status: ChatStatus = { on: false, reason: REASON };
  const guide = chatGuide({ online: true, status, modelReachable: null, record: "items" });
  assert.ok(guide.model);
  assert.equal(guide.model.line, REASON_LINE);
  assert.equal(guide.model.line, `${REASON} Check System.`);
  assert.equal(guide.model.line.split(REASON).length - 1, 1);
  assert.equal(guide.model.before, `${REASON} Check `);
  assert.equal(guide.model.linkLabel, CHAT_SYSTEM_LABEL);
  assert.equal(guide.model.linkLabel, "System");
  assert.equal(guide.model.linkHref, CHAT_SYSTEM_HREF);
  assert.equal(guide.model.linkHref, "/system");
  assert.equal(guide.model.after, ".");
  assert.equal(guide.model.why, guide.model.line);
  assert.equal(chatSendWhy(true, "hello", null, true, guide.model.why), REASON_LINE);
  assert.equal(chatSendWhy(true, "hello", "note", true, guide.model.why), null);
  assert.equal(chatSurface({ online: true, status, said: [] }).kind, "empty");

  const chat = chatSource();
  assert.match(chat, /surface\.line\s*&&\s*!guide\.model/);
  assert.match(chat, /\{guide\.model && \(/);
  assert.match(chat, /\{guide\.model\.before\}/);
  assert.match(chat, /\{guide\.model\.linkLabel\}/);
  assert.match(chat, /\{guide\.model\.after\}/);
});

test("off with no reason gives the app's own line once and the same send hint", () => {
  for (const reason of ["", "   \t "]) {
    const status: ChatStatus = { on: false, reason };
    const guide = chatGuide({ online: true, status, modelReachable: null, record: "items" });
    assert.ok(guide.model);
    assert.equal(guide.model.line, CHAT_NO_MODEL_LINE);
    assert.equal(guide.model.line, "No chat model is answering. Check System.");
    assert.equal(guide.model.before, CHAT_NO_MODEL_BEFORE);
    assert.equal(guide.model.linkLabel, "System");
    assert.equal(guide.model.linkHref, "/system");
    assert.equal(guide.model.after, ".");
    assert.equal(guide.model.why, CHAT_NO_MODEL_LINE);
    assert.equal(chatSendWhy(true, "hello", null, true, guide.model.why), CHAT_NO_MODEL_LINE);
    assert.equal(chatSurface({ online: true, status, said: [] }).line, null);
  }
});

test("a set model that is not answering gives the app's own line once and the same send hint", () => {
  const guide = chatGuide({ online: true, status: ON, modelReachable: false, record: "items" });
  assert.ok(guide.model);
  assert.equal(guide.model.line, CHAT_NO_MODEL_LINE);
  assert.equal(guide.model.before, CHAT_NO_MODEL_BEFORE);
  assert.equal(guide.model.linkHref, "/system");
  assert.equal(guide.model.why, CHAT_NO_MODEL_LINE);
  assert.equal(chatSendWhy(true, "hello", null, true, guide.model.why), CHAT_NO_MODEL_LINE);

  const emptyName = chatGuide({ online: true, status: { on: true, model: "  " }, modelReachable: true, record: "items" });
  assert.ok(emptyName.model);
  assert.equal(emptyName.model.line, CHAT_NO_MODEL_LINE);

  const answering = chatGuide({ online: true, status: ON, modelReachable: true, record: "items" });
  assert.equal(answering.model, null);
  assert.equal(chatSendWhy(true, "hello", null, false), null);
});

test("the gallery's No chat model state draws the one line with the System link", () => {
  const state = states.find((item) => item.state === "No chat model");
  assert.ok(state);
  const reply = state.replies["GET /api/chat"];
  assert.ok(reply && "status" in reply);
  assert.equal(reply.status, 200);
  const body = reply.body as { on: boolean; reason: string };
  assert.equal(body.on, false);
  assert.equal(body.reason, REASON);

  const guide = chatGuide({
    online: true,
    status: { on: false, reason: body.reason },
    modelReachable: null,
    record: "items",
  });
  assert.ok(guide.model);
  assert.equal(guide.model.line, REASON_LINE);
  assert.equal(guide.model.before, `${REASON} Check `);
  assert.equal(guide.model.linkLabel, CHAT_SYSTEM_LABEL);
  assert.equal(guide.model.linkHref, CHAT_SYSTEM_HREF);
  assert.equal(guide.model.after, ".");
  assert.match(chatSource(), /surface\.line\s*&&\s*!guide\.model/);
});
