import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { conversations, states } from "../src/gallery/chat-data.ts";
import { fetchFromGallery } from "../src/gallery/fake-fetch.ts";
import { api } from "../src/api.ts";
import {
  CHAT_EMPTY_ACTION,
  CHAT_EMPTY_BODY,
  CHAT_EMPTY_TITLE,
  CHAT_ERROR_REASON,
  CHAT_ERROR_TITLE,
  CHAT_LOADING_LABEL,
  CHAT_OFFLINE_BODY,
  CHAT_OFFLINE_TITLE,
  CHAT_OFFLINE_WHY,
  chatAnnouncement,
  chatSurface,
  fetchChatStatus,
} from "../src/chat-status.ts";
import type { ChatStatus, ChatSurfaceState } from "../src/chat-status.ts";
import {
  ANSWER_EMPTY_TITLE,
  ANSWER_ERROR_TITLE,
  ANSWER_LOADING_LABEL,
  answerSurface,
} from "../src/answer-state.ts";
import type { AnswerSurfaceState } from "../src/answer-state.ts";
import { askChat } from "../src/chat-stream.ts";
import type { ChatEvent } from "../src/chat-stream.ts";
import { splitCitations } from "../src/cite-split.ts";
import { answerPlainText, copyAnnouncement, copyLabel, copyStateAfter } from "../src/copy-model.ts";
import { chatSources } from "../src/chat-sources-model.ts";
import type { AnswerSource } from "../src/answer.tsx";
import type { Said } from "../src/chat-store.ts";

type GalleryState = (typeof states)[number];
type Replies = GalleryState["replies"];
type Reply = Replies[string];

const STATE_NAMES = [
  "New conversation",
  "Empty, with suggestions",
  "Empty record",
  "Asking in a project",
  "Answer on its way",
  "Answer with three sources",
  "Answer in a project",
  "Long answer with list and code",
  "Answer from another AI",
  "A long thread",
  "Answer marked unsupported",
  "No chat model",
  "Note kept with Undo",
  "Composer at rest",
  "Composer in use",
  "Offline",
];

const EXPECTED_CHAT: Record<string, ChatSurfaceState["kind"]> = {
  "New conversation": "loading",
  "Empty, with suggestions": "empty",
  "Empty record": "empty",
  "Asking in a project": "empty",
  "Answer on its way": "one",
  "Answer with three sources": "one",
  "Answer in a project": "one",
  "Long answer with list and code": "one",
  "Answer from another AI": "one",
  "A long thread": "many",
  "Answer marked unsupported": "one",
  "No chat model": "one",
  "Note kept with Undo": "one",
  "Composer at rest": "one",
  "Composer in use": "one",
  Offline: "offline",
};

const EXPECTED_REPLIES: Record<string, string[]> = {
  "New conversation": ["GET /api/chat", "GET /api/chat/suggestions"],
  "Empty, with suggestions": ["GET /api/chat", "GET /api/chat/suggestions"],
  "Empty record": ["GET /api/chat", "GET /api/chat/suggestions"],
  "Asking in a project": ["GET /api/chat", "GET /api/chat/suggestions"],
  "Answer on its way": ["GET /api/chat", "POST /api/chat"],
  "Answer with three sources": ["GET /api/chat"],
  "Answer in a project": ["GET /api/chat"],
  "Long answer with list and code": ["GET /api/chat"],
  "Answer from another AI": ["GET /api/chat"],
  "A long thread": ["GET /api/chat"],
  "Answer marked unsupported": ["GET /api/chat"],
  "No chat model": ["GET /api/chat", "POST /api/chat"],
  "Note kept with Undo": ["GET /api/chat", "POST /api/records", "POST /api/records/501/undo"],
  "Composer at rest": ["GET /api/chat"],
  "Composer in use": ["GET /api/chat"],
  Offline: ["GET /api/chat"],
};

// All made-up dates sit near the 20th of December 2026; the test uses this clock, never today's.
const CLOCK = Date.parse("2026-12-24T09:00:00.000Z");
const FROM = Date.parse("2026-12-14T00:00:00.000Z");
const TO = Date.parse("2026-12-27T00:00:00.000Z");
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

function checkIso(value: string, label: string): void {
  assert.match(value, ISO, label);
  const time = Date.parse(value);
  assert.equal(Number.isFinite(time), true, label);
  assert.ok(time >= FROM && time <= TO, label);
}

const EXPECTED_ANSWER: Record<string, AnswerSurfaceState["kind"]> = {
  "Answer on its way": "loading",
  "Answer with three sources": "many",
  "Answer in a project": "one",
  "Long answer with list and code": "one",
  "Answer from another AI": "one",
  "A long thread": "one",
  "Answer marked unsupported": "error",
  "No chat model": "error",
  "Composer at rest": "one",
  "Composer in use": "one",
};

const ITEM_FIELDS = [
  "id",
  "kind",
  "text",
  "origin",
  "passage",
  "importedAt",
  "retractedAt",
  "source",
];
const SOURCE_REF_FIELDS = ["title", "locator", "kind"];
const ANSWER_SOURCE_FIELDS = [
  "n",
  "id",
  "kind",
  "text",
  "origin",
  "source",
  "passage",
  "at",
];
const ANSWER_REPLY_FIELDS = ["text", "sources", "used", "writing", "error"];
const CHAT_EVENT_KINDS = new Set([
  "off",
  "unreachable",
  "timeout",
  "refused",
  "bad-reply",
  "busy",
]);
const KINDS = new Set(["fact", "decision", "commitment", "note"]);
const ORIGINS = new Set(["said", "inferred", "checked"]);

function stateNamed(name: string): GalleryState {
  const found = states.find((item) => item.state === name);
  if (!found) throw new Error(`missing chat gallery state: ${name}`);
  return found;
}

function standIn(replies: Replies): typeof fetch {
  return ((input: RequestInfo | URL, init?: RequestInit) =>
    fetchFromGallery(replies, input, init)) as typeof fetch;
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

async function chatFor(state: GalleryState): Promise<ChatSurfaceState> {
  const online = !Object.values(state.replies).some((reply) => "fail" in reply);
  const statusReply = state.replies["GET /api/chat"];
  const status: ChatStatus | null = statusReply && "wait" in statusReply
    ? null
    : await fetchChatStatus(standIn(state.replies));
  const said = (conversations[state.state] ?? []) as Said[];
  return chatSurface({ online, status, said, offWords: null });
}

function answerFor(state: GalleryState, online = true): AnswerSurfaceState | null {
  const turn = conversations[state.state]?.[0];
  const answer = turn?.answer;
  if (!answer) return null;
  return answerSurface({
    online,
    text: answer.text,
    sources: answer.sources,
    used: answer.used,
    writing: answer.writing,
    error: answer.error,
  });
}

function validateSourceRef(value: unknown, label: string): void {
  exactKeys(value, SOURCE_REF_FIELDS, label);
  const source = value as Record<string, unknown>;
  assert.equal(typeof source.title, "string", label);
  assert.ok((source.title as string).trim().length > 0, label);
  assert.ok(source.locator === null || typeof source.locator === "string", label);
  assert.equal(typeof source.kind, "string", label);
  assert.ok((source.kind as string).trim().length > 0, label);
}

function validateAnswerSource(value: unknown, label: string): void {
  exactKeys(value, ANSWER_SOURCE_FIELDS, label);
  const source = value as Record<string, unknown>;
  assert.equal(typeof source.n, "number", label);
  assert.ok(Number.isSafeInteger(source.n) && (source.n as number) >= 1, label);
  assert.equal(typeof source.id, "number", label);
  assert.ok(Number.isSafeInteger(source.id) && (source.id as number) >= 1, label);
  assert.ok(KINDS.has(source.kind as string), label);
  assert.equal(typeof source.text, "string", label);
  assert.ok((source.text as string).trim().length > 0, label);
  assert.ok(ORIGINS.has(source.origin as string), label);
  validateSourceRef(source.source, label);
  assert.ok(source.passage === null || typeof source.passage === "string", label);
  assert.equal(typeof source.at, "string", label);
  assert.ok(Number.isFinite(Date.parse(source.at as string)), label);
}

function validateItem(value: unknown, label: string): void {
  exactKeys(value, ITEM_FIELDS, label);
  const item = value as Record<string, unknown>;
  assert.equal(typeof item.id, "number", label);
  assert.ok(Number.isSafeInteger(item.id) && (item.id as number) >= 1, label);
  assert.ok(KINDS.has(item.kind as string), label);
  assert.equal(typeof item.text, "string", label);
  assert.ok((item.text as string).trim().length > 0, label);
  assert.ok(ORIGINS.has(item.origin as string), label);
  assert.ok(item.passage === null || typeof item.passage === "string", label);
  assert.equal(typeof item.importedAt, "string", label);
  assert.ok(Number.isFinite(Date.parse(item.importedAt as string)), label);
  assert.ok(item.retractedAt === null || typeof item.retractedAt === "string", label);
  validateSourceRef(item.source, label);
}

test("the chat gallery lists the sixteen named states with plain notes and reply keys", () => {
  assert.equal(states.length, 16);
  assert.equal(states.every((state) => state.surface === "Chat"), true);
  assert.deepEqual(states.map((state) => state.state), STATE_NAMES);
  for (const state of states) {
    assert.equal(typeof state.note, "string", state.state);
    assert.match(state.note ?? "", /^[A-Z].*\.$/, state.state);
    assert.doesNotMatch(state.note ?? "", /!/, state.state);
    assert.ok(Object.keys(state.replies).length >= 1, state.state);
    for (const key of Object.keys(state.replies)) {
      assert.match(key, /^(GET|POST) \/api\//, `${state.state}: ${key}`);
    }
    assert.ok(Object.hasOwn(conversations, state.state), state.state);
  }
  assert.match(stateNamed("Answer marked unsupported").note ?? "", /unsupported/i);
});

test("a new conversation waits for its status and questions, and reaches the loading state", async () => {
  const state = stateNamed("New conversation");
  assert.ok("wait" in (state.replies["GET /api/chat"] ?? {}));
  assert.ok("wait" in (state.replies["GET /api/chat/suggestions"] ?? {}));
  assert.equal(await outcome(fetchChatStatus(standIn(state.replies))), "pending");
  assert.deepEqual(conversations[state.state], []);

  const surface = await chatFor(state);
  assert.equal(surface.kind, "loading");
  if (surface.kind !== "loading") throw new Error("expected loading");
  assert.equal(surface.label, CHAT_LOADING_LABEL);
  assert.equal(surface.rows, 1);
  assert.equal(chatAnnouncement(surface), CHAT_LOADING_LABEL);
  assert.equal(CHAT_EMPTY_TITLE, "Ask, or tell me something to keep");
  assert.equal(CHAT_EMPTY_BODY, "What you say here is kept in your record at once, and can be taken back for five minutes.");
  assert.equal(CHAT_EMPTY_ACTION, "Start typing");
});

test("a question sent leaves askChat waiting and both surfaces loading", async () => {
  const state = stateNamed("Answer on its way");
  const reply = state.replies["POST /api/chat"];
  assert.ok(reply && "wait" in reply);

  const original = globalThis.fetch;
  globalThis.fetch = standIn(state.replies);
  try {
    const question = conversations[state.state]?.[0]?.text ?? "";
    assert.ok(question.length > 0);
    const asking = askChat(question, "gallery-chat", () => {});
    assert.equal(await outcome(asking), "pending", state.state);
  } finally {
    globalThis.fetch = original;
  }

  const chat = await chatFor(state);
  assert.equal(chat.kind, "one");
  if (chat.kind !== "one") throw new Error("expected one");
  assert.equal(chat.said.length, 1);
  assert.equal(chat.said[0]?.state, "kept");
  assert.equal((chat.said[0] as Said & { asked?: boolean }).asked, true);

  const answer = answerFor(state);
  assert.ok(answer);
  assert.equal(answer.kind, "loading");
  if (answer.kind !== "loading") throw new Error("expected loading");
  assert.equal(answer.label, ANSWER_LOADING_LABEL);
  assert.equal(answer.view.kind, "thinking");
});

test("an answer with three sources shows each citation and lists all three sources", async () => {
  const state = stateNamed("Answer with three sources");
  const chat = await chatFor(state);
  assert.equal(chat.kind, "one");

  const answer = answerFor(state);
  assert.ok(answer);
  assert.equal(answer.kind, "many");
  if (answer.kind !== "many") throw new Error("expected many");
  assert.equal(answer.sourceCount, 3);

  const turn = conversations[state.state]?.[0];
  assert.ok(turn?.answer);
  const used = turn.answer.sources.map((source) => source.n);
  const cites = splitCitations(turn.answer.text, turn.answer.sources.length)
    .filter((part): part is { cite: number } => "cite" in part)
    .map((part) => part.cite);
  assert.deepEqual(cites, [1, 2, 3]);
  assert.deepEqual(used, [1, 2, 3]);

  const plain = answerPlainText({
    text: turn.answer.text,
    sources: turn.answer.sources,
    used: turn.answer.used,
  });
  assert.match(plain, /\[1\]/);
  assert.match(plain, /\n\nSources:\n\[1\] Roof repair\n\[2\] Roof repair quotes\n\[3\] Roof repair notes$/);
  assert.equal(copyLabel(copyStateAfter(true)), "Copied");
  assert.equal(copyLabel(copyStateAfter(false)), "Couldn't copy");
  assert.equal(copyAnnouncement(copyStateAfter(true)), "Copied.");
  assert.equal(copyAnnouncement(copyStateAfter(false)), "Couldn't copy.");
});

test("a long answer carries a list and a code block, and code citations are left alone", async () => {
  const state = stateNamed("Long answer with list and code");
  const chat = await chatFor(state);
  assert.equal(chat.kind, "one");

  const answer = answerFor(state);
  assert.ok(answer);
  assert.equal(answer.kind, "one");
  if (answer.kind !== "one") throw new Error("expected one");
  assert.equal(answer.sourceCount, 1);

  const turn = conversations[state.state]?.[0];
  assert.ok(turn?.answer);
  assert.match(turn.answer.text, /\n- Monday:/);
  assert.match(turn.answer.text, /```/);
  assert.ok(turn.answer.text.length > 400, "expected a long answer");

  const cites = splitCitations(turn.answer.text, turn.answer.sources.length)
    .filter((part): part is { cite: number } => "cite" in part)
    .map((part) => part.cite);
  assert.deepEqual(cites, [1]);

  const plain = answerPlainText({
    text: turn.answer.text,
    sources: turn.answer.sources,
    used: turn.answer.used,
  });
  assert.match(plain, /Library books: Friday \[1\]/);
  assert.match(plain, /\n\nSources:\n\[1\] Family week$/);
});

test("an answer the check marked unsupported reaches the error state with its reason", async () => {
  const state = stateNamed("Answer marked unsupported");
  const chat = await chatFor(state);
  assert.equal(chat.kind, "one");

  const answer = answerFor(state);
  assert.ok(answer);
  assert.equal(answer.kind, "error");
  if (answer.kind !== "error") throw new Error("expected error");
  assert.equal(answer.title, ANSWER_ERROR_TITLE);
  assert.equal(answer.reason, "This answer is not supported by the notes in your record.");
  assert.doesNotMatch(answer.reason, /!/);
});

test("an unreachable model error reply passes through askChat to the answer error state", async () => {
  const state = stateNamed("No chat model");
  const reply = state.replies["POST /api/chat"];
  assert.ok(reply && "status" in reply);
  assert.equal(reply.status, 200);
  exactKeys(reply.body, ["type", "kind", "message"], state.state);

  const events: ChatEvent[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = standIn(state.replies);
  try {
    const question = conversations[state.state]?.[0]?.text ?? "";
    await askChat(question, "gallery-chat", (event) => events.push(event));
  } finally {
    globalThis.fetch = original;
  }
  assert.deepEqual(events, [
    { type: "error", kind: "unreachable", message: "The model is not running." },
  ]);

  const event = events[0];
  assert.equal(event.type, "error");
  const reason = event.type === "error" ? event.message : "";
  const turn = conversations[state.state]?.[0];
  assert.ok(turn?.answer);
  assert.equal(turn.answer.error, reason);

  const answer = answerSurface({
    online: true,
    text: turn.answer.text,
    sources: turn.answer.sources,
    used: turn.answer.used,
    writing: false,
    error: reason,
  });
  assert.equal(answer.kind, "error");
  if (answer.kind !== "error") throw new Error("expected error");
  assert.equal(answer.title, ANSWER_ERROR_TITLE);
  assert.equal(answer.reason, "The model is not running.");

  const chat = await chatFor(state);
  assert.equal(chat.kind, "one");
  if (chat.kind !== "one") throw new Error("expected one");
  assert.equal(chat.line, "Chat needs a model server running on this machine, with one of its models chosen. AGNTI looks for it at http://127.0.0.1:11434.");
  assert.equal(chat.said.length, 1);
  const chatSource = readFileSync(fileURLToPath(new URL("../src/screens/Chat.tsx", import.meta.url)), "utf8");
  assert.match(chatSource, /<ErrorState title=\{surface\.title\} reason=\{surface\.reason\} onRetry=\{retryStatus\} \/>/);
  assert.match(chatSource, /\{guide\.model && \(/);
  assert.match(chatSource, /guide\.model\.linkHref/);
});

test("a kept note is saved, shown with Undo and can be taken back through the replies", async () => {
  const state = stateNamed("Note kept with Undo");
  const turn = conversations[state.state]?.[0];
  assert.ok(turn);
  assert.equal(turn.state, "kept");
  assert.ok(turn.item);
  assert.equal(turn.item.text, turn.text);
  assert.ok(typeof turn.undoUntil === "number" && turn.undoUntil > CLOCK);

  const saveReply = state.replies["POST /api/records"];
  assert.ok(saveReply && "status" in saveReply);
  assert.equal(saveReply.status, 201);
  const savedBody = saveReply.body as { item: unknown; undoUntil: string };
  assert.ok(Number.isFinite(Date.parse(savedBody.undoUntil)));
  assert.ok(Date.parse(savedBody.undoUntil) > CLOCK);

  const original = globalThis.fetch;
  globalThis.fetch = standIn(state.replies);
  let saved: { item: { id: number }; undoUntil: string };
  try {
    saved = await api.save(turn.text, "note");
    assert.deepEqual(saved, savedBody);
    const undone = await api.undo(saved.item.id);
    assert.deepEqual(undone, { undone: true });
  } finally {
    globalThis.fetch = original;
  }

  assert.equal(turn.item.id, saved.item.id);
  const status = await fetchChatStatus(standIn(state.replies));
  assert.deepEqual(status, { on: true, model: "local model" });
  const chat = chatSurface({
    online: true,
    status,
    said: [turn],
    offWords: null,
  });
  assert.equal(chat.kind, "one");
  if (chat.kind !== "one") throw new Error("expected one");
  assert.equal(chat.said[0]?.state, "kept");
  assert.ok((chat.said[0]?.undoUntil ?? 0) > CLOCK);
});

test("the offline replies fail and reach the offline state", async () => {
  const state = stateNamed("Offline");
  const reply = state.replies["GET /api/chat"];
  assert.ok(reply && "fail" in reply);
  await assert.rejects(
    fetchFromGallery(state.replies, "/api/chat", { method: "GET" }),
    (error: unknown) => error instanceof TypeError && error.message === "Failed to fetch",
  );
  const status = await fetchChatStatus(standIn(state.replies));
  assert.deepEqual(status, {
    on: "unknown",
    reason: "Could not check whether chat is on.",
  });

  const chat = await chatFor(state);
  assert.equal(chat.kind, "offline");
  if (chat.kind !== "offline") throw new Error("expected offline");
  assert.equal(chat.title, CHAT_OFFLINE_TITLE);
  assert.equal(chat.body, CHAT_OFFLINE_BODY);
  assert.equal(chat.why, CHAT_OFFLINE_WHY);
  assert.equal(chatAnnouncement(chat), "You're offline.");
});

test("every state reaches the chat and answer state it is named for", async () => {
  for (const state of states) {
    const expectedChat = EXPECTED_CHAT[state.state];
    assert.ok(expectedChat, state.state);
    const chat = await chatFor(state);
    assert.equal(chat.kind, expectedChat, state.state);

    const expectedAnswer = EXPECTED_ANSWER[state.state];
    const answer = answerFor(state);
    if (expectedAnswer) {
      assert.ok(answer, state.state);
      assert.equal(answer.kind, expectedAnswer, state.state);
      if (state.state === "Answer with three sources" && answer.kind === "many") {
        assert.equal(answer.sourceCount, 3);
      }
      if (state.state === "Long answer with list and code" && answer.kind === "one") {
        assert.equal(answer.sourceCount, 1);
      }
    } else {
      assert.equal(answer, null, state.state);
    }
  }
  assert.equal(answerFor(stateNamed("Offline"), false)?.kind, undefined);
  assert.equal(answerFor(stateNamed("Answer with three sources"), false)?.kind, "offline");
  assert.equal(ANSWER_EMPTY_TITLE, "No answer came back");
});

test("every reply holds only fields its reader knows and every field it needs", () => {
  for (const state of states) {
    for (const [key, reply] of Object.entries(state.replies)) {
      const label = `${state.state}: ${key}`;
      if ("wait" in reply || "fail" in reply) continue;
      assert.equal(typeof reply.status, "number", label);
      if (key === "GET /api/chat") {
        if (reply.status >= 400) {
          exactKeys(reply.body, ["error"], label);
          const reason = (reply.body as { error: unknown }).error;
          assert.ok(typeof reason === "string" && reason.trim().length > 0, label);
          assert.doesNotMatch(String(reason), /!/, label);
          continue;
        }
        assert.equal(reply.status, 200, label);
        const body = reply.body as Record<string, unknown>;
        if (body.on === true) {
          exactKeys(body, body.ai === undefined ? ["on", "model"] : ["on", "model", "limit", "ai"], label);
          assert.equal(typeof body.model, "string", label);
          assert.ok((body.model as string).trim().length > 0, label);
        } else {
          exactKeys(body, ["on", "reason"], label);
          assert.equal(body.on, false, label);
          assert.equal(typeof body.reason, "string", label);
        }
        continue;
      }
      if (key === "GET /api/chat/suggestions") {
        assert.equal(reply.status, 200, label);
        exactKeys(reply.body, ["suggestions"], label);
        const list = (reply.body as { suggestions: unknown }).suggestions;
        assert.ok(Array.isArray(list), label);
        assert.ok(list.length <= 4, label);
        for (const value of list) {
          exactKeys(value, ["text", "about"], label);
          const suggestion = value as Record<string, unknown>;
          assert.equal(typeof suggestion.text, "string", label);
          assert.ok((suggestion.text as string).trim().length > 0, label);
          assert.equal(typeof suggestion.about, "string", label);
          assert.ok((suggestion.about as string).trim().length > 0, label);
          assert.doesNotMatch(suggestion.text as string, /!/, label);
          assert.doesNotMatch(suggestion.about as string, /!/, label);
        }
        if (state.state === "Empty, with suggestions") {
          assert.equal(list.length, 4, label);
          assert.match((list[0] as { text: string }).text, /^What is still to do on ".*"\?$/, label);
          assert.match((list[1] as { text: string }).text, /^Where did we get to on /, label);
          assert.match((list[2] as { text: string }).text, /^Why did we decide ".*"\?$/, label);
          assert.match((list[3] as { text: string }).text, /^Summarise /, label);
        }
        if (state.state === "Empty record") assert.equal(list.length, 0, label);
        continue;
      }
      if (key === "POST /api/chat") {
        if (reply.status >= 400) {
          exactKeys(reply.body, ["error"], label);
          const reason = (reply.body as { error: unknown }).error;
          assert.ok(typeof reason === "string" && reason.trim().length > 0, label);
          continue;
        }
        assert.equal(reply.status, 200, label);
        const body = reply.body as Record<string, unknown>;
        assert.equal(typeof body.type, "string", label);
        switch (body.type) {
          case "error":
            exactKeys(body, ["type", "kind", "message"], label);
            assert.ok(CHAT_EVENT_KINDS.has(body.kind as string), label);
            assert.ok(typeof body.message === "string" && body.message.trim().length > 0, label);
            assert.doesNotMatch(String(body.message), /!/, label);
            break;
          case "delta":
            exactKeys(body, ["type", "text"], label);
            assert.equal(typeof body.text, "string", label);
            break;
          case "done":
            exactKeys(body, ["type", "used"], label);
            assert.ok(Array.isArray(body.used), label);
            break;
          case "sources":
            exactKeys(body, ["type", "sources"], label);
            assert.ok(Array.isArray(body.sources), label);
            for (const source of body.sources as unknown[]) validateAnswerSource(source, label);
            break;
          default:
            assert.fail(`${label}: unexpected chat event type`);
        }
        continue;
      }
      if (key === "POST /api/records") {
        assert.equal(reply.status, 201, label);
        exactKeys(reply.body, ["item", "undoUntil"], label);
        const body = reply.body as Record<string, unknown>;
        validateItem(body.item, label);
        assert.equal(typeof body.undoUntil, "string", label);
        assert.ok(Number.isFinite(Date.parse(body.undoUntil as string)), label);
        continue;
      }
      if (/^POST \/api\/records\/\d+\/undo$/.test(key)) {
        assert.equal(reply.status, 200, label);
        exactKeys(reply.body, ["undone"], label);
        assert.equal(typeof (reply.body as { undone: unknown }).undone, "boolean", label);
        continue;
      }
      assert.fail(`${label}: unexpected reply key`);
    }
  }
});

test("made-up conversations hold valid fields, plain words and dates near the 20th of December 2026", () => {
  for (const state of states) {
    const turns = conversations[state.state];
    assert.ok(Array.isArray(turns), state.state);
    for (const turn of turns) {
      assert.ok(Number.isSafeInteger(turn.key) && turn.key >= 1, state.state);
      assert.equal(typeof turn.text, "string", state.state);
      assert.ok(turn.text.trim().length > 0, state.state);
      assert.ok(KINDS.has(turn.kind), state.state);
      assert.ok(
        ["sending", "kept", "failed", "undone"].includes(turn.state),
        state.state,
      );
      assert.doesNotMatch(turn.text, /!/, state.state);
      if (turn.item) {
        validateItem(turn.item, state.state);
        checkIso(turn.item.importedAt, state.state);
        assert.doesNotMatch(turn.item.text, /!/, state.state);
        assert.doesNotMatch(turn.item.source.title, /!/, state.state);
      }
      if (turn.undoUntil !== undefined) {
        assert.equal(typeof turn.undoUntil, "number", state.state);
        assert.ok(turn.undoUntil > CLOCK, state.state);
      }
      if (turn.answer) {
        exactKeys(turn.answer, turn.answer.by === undefined ? ANSWER_REPLY_FIELDS : [...ANSWER_REPLY_FIELDS, "by", "unseen"], state.state);
        const answer = turn.answer;
        assert.equal(typeof answer.text, "string", state.state);
        assert.ok(Array.isArray(answer.sources), state.state);
        for (const source of answer.sources) {
          validateAnswerSource(source, state.state);
          checkIso(source.at, state.state);
          assert.doesNotMatch(source.text, /!/, state.state);
          assert.doesNotMatch(source.source.title, /!/, state.state);
          if (source.passage !== null) assert.doesNotMatch(source.passage, /!/, state.state);
        }
        assert.ok(Array.isArray(answer.used), state.state);
        assert.equal(answer.used.every((n) => typeof n === "number"), true, state.state);
        assert.equal(typeof answer.writing, "boolean", state.state);
        assert.ok(answer.error === null || typeof answer.error === "string", state.state);
        if (answer.error !== null) assert.doesNotMatch(answer.error, /!/, state.state);
        assert.doesNotMatch(answer.text, /!/, state.state);
      }
    }
  }
});

test("Chat's desk gallery has the sources panel rows for the three-source answer and the long thread", () => {
  const three = chatSources(conversations["Answer with three sources"] ?? []).rows;
  assert.deepEqual(three.map((row) => row.n), [1, 2, 3]);
  assert.deepEqual(three.map((row) => row.name), ["Roof repair", "Roof repair quotes", "Roof repair notes"]);
  assert.equal(three.every((row) => row.date.length > 0), true);

  const long = chatSources(conversations["A long thread"] ?? []).rows;
  assert.deepEqual(long.map((row) => row.id), [101, 102, 103, 104]);
  assert.deepEqual(long.map((row) => row.n), [1, 2, 3, 4]);
  assert.equal(new Set(long.map((row) => row.n)).size, long.length);
  assert.equal(long.every((row) => row.kindLabel.length > 0 && row.name.length > 0 && row.date.length > 0), true);
  const appearances = new Map<number, number>();
  for (const turn of conversations["A long thread"] ?? []) {
    const ids = new Set(turn.answer?.sources.map((source) => source.id) ?? []);
    for (const id of ids) appearances.set(id, (appearances.get(id) ?? 0) + 1);
  }
  assert.equal([...appearances.values()].filter((count) => count === 2).length, 1);

  const entries = readFileSync(fileURLToPath(new URL("../src/gallery/chat-entries.tsx", import.meta.url)), "utf8");
  assert.match(entries, /state\.state === "Answer with three sources"/);
  assert.match(entries, /state\.state === "A long thread"/);
  assert.match(entries, /<Chat showSources \/>/);
});

test("the entries file draws the whole Chat screen for every state and no other gallery data", () => {
  const path = fileURLToPath(new URL("../src/gallery/chat-entries.tsx", import.meta.url));
  const source = readFileSync(path, "utf8");
  assert.match(source, /export const entries/);
  assert.match(source, /from "\.\.\/screens\/Chat\.tsx"/);
  assert.match(source, /<Chat\b/);
  assert.doesNotMatch(source, /PreparedAnswer|ANSWER_ONLY|<Answer\b/);
  assert.match(source, /conversations\[state\.state\]/);
  assert.match(source, /from "\.\/chat-data\.ts"/);
  assert.doesNotMatch(source, /from "\.\/(?!chat-data\.ts)[a-z-]+-data\.ts"/);
});

// Signed out, something waiting for a yes and a very large number cannot happen here: signing out leaves for the Sign in surface, and Chat has no approvals or large counts.
test("the gallery covers every kind of state, one lead, unique names, the replies each screen asks for and a different picture for every state", () => {
  const names = states.map((state) => state.state);
  assert.equal(new Set(names).size, names.length);

  const leads = states.filter((state) => state.lead === true);
  assert.equal(leads.length, 1);
  assert.equal(leads[0]?.state, "A long thread");

  const kinds = new Set(Object.values(EXPECTED_CHAT));
  for (const kind of ["loading", "empty", "one", "many", "offline"]) {
    assert.ok(kinds.has(kind as ChatSurfaceState["kind"]), kind);
  }
  for (const special of [
    "New conversation",
    "Empty, with suggestions",
    "Empty record",
    "Asking in a project",
    "Answer on its way",
    "Answer with three sources",
    "Answer in a project",
    "Long answer with list and code",
    "A long thread",
    "Answer marked unsupported",
    "No chat model",
    "Note kept with Undo",
    "Composer at rest",
    "Composer in use",
    "Offline",
  ]) {
    assert.ok(names.includes(special), special);
  }

  assert.ok((conversations["A long thread"] ?? []).length >= 6, "many turns must be enough to scroll on a phone");
  assert.ok((conversations["Long answer with list and code"]?.[0]?.text.length ?? 0) > 100, "long question must wrap");
  const kept = conversations["Note kept with Undo"]?.[0]?.item;
  assert.ok((kept?.text.length ?? 0) > 80 && (kept?.source.title.length ?? 0) > 40, "long note must wrap");
  const chatStatus = stateNamed("No chat model").replies["GET /api/chat"];
  assert.ok(chatStatus && "status" in chatStatus && chatStatus.status === 200);
  assert.equal((chatStatus.body as { on?: unknown }).on, false);

  for (const state of states) {
    assert.deepEqual(Object.keys(state.replies).sort(), [...EXPECTED_REPLIES[state.state]].sort(), state.state);
  }

  const pictures = states.map((state) => JSON.stringify({
    replies: Object.entries(state.replies)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, reply]) => [key, "status" in reply ? [reply.status, reply.body] : reply]),
    said: conversations[state.state],
    project: state.project ?? null,
  }));
  assert.equal(new Set(pictures).size, states.length);
});
