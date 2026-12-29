// T65-03: Chat on an empty record says so, and says when no chat model is answering.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  CHAT_NO_MODEL_LINE,
  CHAT_NO_MODEL_WHY,
  CHAT_SYSTEM_HREF,
  CHAT_SYSTEM_LABEL,
  chatGuide,
  chatSendWhy,
  chatSurface,
} from "../src/chat-status.ts";
import type { ChatStatus } from "../src/chat-status.ts";
import {
  CHAT_EMPTY_RECORD_LINE,
  chatRecordGuide,
  chatSuggestionsSurface,
} from "../src/chat-suggest-model.ts";
import { putInRows } from "../src/first-day-model.ts";
import { states } from "../src/gallery/chat-data.ts";

const ON: ChatStatus = { on: true, model: "a model" };
const OFF: ChatStatus = { on: false, reason: "Chat needs a model server running on this machine, with one of its models chosen. AGNTI looks for it at http://127.0.0.1:11434." };

function source(name: string): string {
  return readFileSync(fileURLToPath(new URL(`../src/${name}`, import.meta.url)), "utf8");
}

test("an empty record says there is nothing to answer from yet and offers the start's three ways to put something in", () => {
  const guide = chatGuide({ online: true, status: ON, modelReachable: true, record: "empty" });
  assert.equal(guide.model, null);
  assert.equal(guide.record.kind, "empty");
  if (guide.record.kind !== "empty") throw new Error("expected empty record");
  assert.equal(guide.record.line, CHAT_EMPTY_RECORD_LINE);
  assert.equal(guide.record.line, "There is nothing to answer from yet.");
  assert.deepEqual(guide.record.rows, putInRows());
  assert.deepEqual(guide.record.rows.map((row) => row.title),
    ["Keep a note", "Bring in notes you already have", "Look around with the sample"]);

  const suggestions = chatSuggestionsSurface({
    online: true,
    loading: false,
    error: null,
    suggestions: [],
  });
  assert.equal(suggestions.kind, "empty");
  if (suggestions.kind !== "empty") throw new Error("expected empty");
  assert.equal(suggestions.line, CHAT_EMPTY_RECORD_LINE);
  assert.deepEqual(suggestions.rows, putInRows());
});

test("a record with items keeps its suggested questions and shows no empty-record rows", () => {
  const guide = chatGuide({ online: true, status: ON, modelReachable: true, record: "items" });
  assert.equal(guide.record.kind, "items");
  assert.equal(guide.model, null);

  const suggestions = chatSuggestionsSurface({
    online: true,
    loading: false,
    error: null,
    suggestions: [{ text: "Summarise Kitchen plan", about: "Kitchen plan" }],
  });
  assert.equal(suggestions.kind, "one");
  assert.equal(chatRecordGuide("items").kind, "items");
});

test("no chat model set shows the server's reason once with a System link", () => {
  const guide = chatGuide({ online: true, status: OFF, modelReachable: null, record: "items" });
  assert.ok(guide.model);
  assert.equal(guide.model.line, "Asking a question needs a chat model first. Choose one in System.");
  assert.equal(guide.model.before, "Asking a question needs a chat model first. Choose one in ");
  assert.equal(guide.model.linkLabel, CHAT_SYSTEM_LABEL);
  assert.equal(guide.model.linkLabel, "System");
  assert.equal(guide.model.linkHref, CHAT_SYSTEM_HREF);
  assert.equal(guide.model.linkHref, "/system");
  assert.equal(guide.model.after, ".");
  assert.equal(guide.model.why, guide.model.line);
  assert.equal(chatSurface({ online: true, status: OFF, said: [] }).kind, "empty");
});

test("a chat model that cannot be reached shows the same calm line without an error", () => {
  const guide = chatGuide({ online: true, status: ON, modelReachable: false, record: "items" });
  assert.ok(guide.model);
  assert.equal(guide.model.line, CHAT_NO_MODEL_LINE);
  assert.equal(guide.model.linkHref, "/system");
  assert.equal(chatSurface({ online: true, status: ON, said: [] }).kind, "empty");
});

test("an empty record with no chat model shows both the model line and the rows", () => {
  const guide = chatGuide({ online: true, status: OFF, modelReachable: false, record: "empty" });
  assert.ok(guide.model);
  assert.equal(guide.model.line, "Asking a question needs a chat model first. Choose one in System.");
  assert.equal(guide.record.kind, "empty");
  if (guide.record.kind !== "empty") throw new Error("expected empty record");
  assert.equal(guide.record.line, CHAT_EMPTY_RECORD_LINE);
  assert.equal(guide.record.rows.length, 3);
});

test("asking with no kind is disabled with the model line as its hint while keeping a note still works", () => {
  assert.equal(chatSendWhy(true, "hello", null, true), CHAT_NO_MODEL_WHY);
  assert.equal(chatSendWhy(true, "", null, true), CHAT_NO_MODEL_WHY);
  assert.equal(chatSendWhy(true, "hello", "note", true), null);
  assert.equal(chatSendWhy(true, "", "note", true), "Type something to keep");
  assert.equal(chatSendWhy(false, "hello", "note", true), "You're offline");
  assert.equal(chatSendWhy(true, "hello", null, false), null);
});

test("the Chat screen draws the empty record rows, the model line above the composer and guards submit", () => {
  const chat = source("screens/Chat.tsx");
  assert.match(chat, /chatGuide\(\{ online, status, modelReachable, record: recordState \}\)/);
  assert.match(chat, /guide\.record\.kind === "empty"/);
  assert.match(chat, /<StartRows label=\{guide\.record\.line\} rows=\{guide\.record\.rows\} sample=\{sample\}/);
  assert.match(chat, /go === "capture"\) openCapture\(\)/);
  assert.match(chat, /FRAME_ADD_NOTE_LABEL/);
  assert.match(chat, /CAPTURE_KEY/);
  assert.match(chat, /\{guide\.model && \(/);
  assert.match(chat, /guide\.model\.before/);
  assert.match(chat, /guide\.model\.linkHref/);
  assert.match(chat, /guide\.model\.after/);
  assert.match(chat, /chatSendWhy\(online, text, kind, noModel, guide\.model\?\.why, limit\)/);
  assert.match(chat, /!noModel && blind === null && \(suggestionSurface\.kind === "one"/);
  assert.doesNotMatch(chat, /kinds?=.*Model|No chat model is answering.*role="alert"/);
});

test("the gallery names the Empty record and No chat model states", () => {
  const names = states.map((state) => state.state);
  assert.ok(names.includes("Empty record"));
  assert.ok(names.includes("No chat model"));
  assert.equal(names.includes("Model not reachable"), false);
  const noModel = states.find((state) => state.state === "No chat model");
  assert.ok(noModel);
  const reply = noModel.replies["GET /api/chat"];
  assert.ok(reply && "status" in reply && reply.status === 200);
  assert.equal((reply.body as { on?: unknown }).on, false);
});

// Fault: the row repeated a command and opened a page of instructions; a tap loads the sample now.
test("no row of an empty Chat leaves the app, or names a file, a folder or a command", () => {
  assert.doesNotMatch(source("screens/Chat.tsx"), /window\.open/);
  for (const row of putInRows()) assert.doesNotMatch(`${row.title} ${row.line}`, /\/|\.ts\b|command|Record machine/);
});
