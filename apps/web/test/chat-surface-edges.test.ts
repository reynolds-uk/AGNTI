import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CHAT_ASK_LIMIT,
  CHAT_ASK_TOO_LONG_WHY,
  CHAT_BLANK_ASK_WHY,
  CHAT_BLANK_KEEP_WHY,
  CHAT_ERROR_REASON,
  CHAT_ERROR_TITLE,
  CHAT_KEEP_LIMIT,
  CHAT_KEEP_TOO_LONG_WHY,
  CHAT_LOADING_LABEL,
  CHAT_OFFLINE_WHY,
  chatAnnouncement,
  chatSendWhy,
  chatStatusLine,
  chatSurface,
  fetchChatStatus,
} from "../src/chat-status.ts";
import type { ChatStatus, ChatSurfaceInput } from "../src/chat-status.ts";
import type { Said } from "../src/chat-store.ts";
import { onSignedOut } from "../src/signed-out.ts";
import {
  ANSWER_EMPTY_TITLE,
  ANSWER_ERROR_TITLE,
  ANSWER_OFFLINE_TITLE,
  answerAnnouncement,
  answerSurface,
  answerView,
} from "../src/answer-state.ts";
import { takeEvents } from "../src/chat-stream.ts";

const UNKNOWN_REASON = "Could not check whether chat is on.";

function fakeFetch(
  handler: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>,
): typeof fetch {
  return handler as typeof fetch;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function said(overrides: Partial<Said> & Pick<Said, "key">): Said {
  return { text: "a note", kind: "note", state: "kept", ...overrides };
}

function input(overrides: Partial<ChatSurfaceInput> = {}): ChatSurfaceInput {
  return {
    online: true,
    status: { on: true, model: "a model" },
    said: [],
    offWords: null,
    ...overrides,
  };
}

test("an empty response body or a response with no readable json gives unknown", async () => {
  const empty = await fetchChatStatus(
    fakeFetch(async () => new Response("", { status: 200 })),
  );
  assert.deepEqual(empty, { on: "unknown", reason: UNKNOWN_REASON });

  const noContent = await fetchChatStatus(
    fakeFetch(async () => new Response(null, { status: 204 })),
  );
  assert.deepEqual(noContent, { on: "unknown", reason: UNKNOWN_REASON });
  assert.equal(chatStatusLine(noContent), UNKNOWN_REASON);
});

test("a status body with wrong types, wrong shapes or missing fields gives unknown", async () => {
  const bodies: unknown[] = [
    null,
    [],
    ["on", true],
    42,
    true,
    "text",
    "",
    {},
    { on: true },
    { on: false },
    { on: "unknown", reason: "Could not check." },
    { on: "true", model: "a model" },
    { on: true, model: 7 },
    { on: true, model: null },
    { on: true, model: ["a model"] },
    { on: false, reason: 7 },
    { on: false, reason: false },
    { on: false, reason: null },
    { on: 1, model: "a model" },
    { on: null, reason: "A reason." },
  ];
  for (const body of bodies) {
    const status = await fetchChatStatus(fakeFetch(async () => jsonResponse(body)));
    assert.deepEqual(status, { on: "unknown", reason: UNKNOWN_REASON }, JSON.stringify(body));
  }
});

// Fault: status fields read through the prototype chain could turn chat on; only the reply's own fields now count.
test("a status body whose fields come from a prototype is refused", async () => {
  const inherited = Object.create({ on: true, model: "inherited model" });
  const status = await fetchChatStatus(
    fakeFetch(async () => {
      return { status: 200, json: async () => inherited } as unknown as Response;
    }),
  );
  assert.deepEqual(status, { on: "unknown", reason: UNKNOWN_REASON });

  const protoKey = await fetchChatStatus(
    fakeFetch(async () => new Response('{"__proto__":{"on":true,"model":"poison"}}', { status: 200 })),
  );
  assert.deepEqual(protoKey, { on: "unknown", reason: UNKNOWN_REASON });
});

test("names such as toString and __proto__ used as values or keys stay plain text", async () => {
  const asModel = await fetchChatStatus(
    fakeFetch(async () => jsonResponse({ on: true, model: "toString" })),
  );
  assert.deepEqual(asModel, { on: true, model: "toString" });
  assert.equal(chatStatusLine(asModel), null);

  const asReason = await fetchChatStatus(
    fakeFetch(async () => jsonResponse({ on: false, reason: "__proto__" })),
  );
  assert.deepEqual(asReason, { on: false, reason: "__proto__" });
  assert.equal(chatStatusLine(asReason), "__proto__");

  const withKeys = await fetchChatStatus(
    fakeFetch(async () => jsonResponse({
      on: false,
      reason: "constructor",
      toString: "ignored",
      constructor: "ignored",
    })),
  );
  assert.deepEqual(withKeys, { on: false, reason: "constructor" });

  const surface = chatSurface(input({
    status: { on: "unknown", reason: "toString" },
  }));
  assert.equal(surface.kind, "error");
  if (surface.kind === "error") assert.equal(surface.reason, "toString");
});

test("a status reply keeps quotes, emoji and non-English letters as written", async () => {
  const model = '  «café» "quoted" 😀 模型  ';
  const on = await fetchChatStatus(fakeFetch(async () => jsonResponse({ on: true, model })));
  assert.deepEqual(on, { on: true, model });

  const reason = 'Das ist „aus“ — 日本語 🙏 Привет';
  const off = await fetchChatStatus(fakeFetch(async () => jsonResponse({ on: false, reason })));
  assert.deepEqual(off, { on: false, reason });
  assert.equal(chatStatusLine(off), reason);

  const surface = chatSurface(input({ status: { on: false, reason } }));
  assert.equal(surface.kind, "empty");
  if (surface.kind === "empty") assert.equal(surface.line, reason);
});

test("every failed status check path gives unknown and never throws", async () => {
  const handlers: Array<() => Promise<Response>> = [
    async () => {
      throw new Error("network down");
    },
    async () => {
      throw "not an error object";
    },
    async () => null as unknown as Response,
    async () => ({ status: 200 } as unknown as Response),
    async () => ({ status: 200, json: async () => { throw new Error("unreadable"); } } as unknown as Response),
    async () => new Response("not json", { status: 200 }),
    async () => new Response(JSON.stringify({ on: true, model: "a model" }), { status: 400 }),
    async () => new Response(JSON.stringify({ on: true, model: "a model" }), { status: 500 }),
    async () => ({ status: "200", json: async () => ({ on: true, model: "a model" }) } as unknown as Response),
  ];
  for (const handler of handlers) {
    const status = await fetchChatStatus(fakeFetch(handler));
    assert.deepEqual(status, { on: "unknown", reason: UNKNOWN_REASON });
  }
});

test("a 401 status tells the signed-out listener once and still gives unknown", async () => {
  let calls = 0;
  const off = onSignedOut(() => { calls += 1; });
  try {
    const status = await fetchChatStatus(
      fakeFetch(async () => new Response("not allowed", { status: 401 })),
    );
    assert.deepEqual(status, { on: "unknown", reason: UNKNOWN_REASON });
    assert.equal(calls, 1);
  } finally {
    off();
  }
});

test("the same status call twice gives the same answer", async () => {
  const fetchFn = fakeFetch(async () => jsonResponse({ on: false, reason: "Chat is switched off." }));
  const first = await fetchChatStatus(fetchFn);
  const second = await fetchChatStatus(fetchFn);
  assert.deepEqual(first, second);
  assert.deepEqual(first, { on: false, reason: "Chat is switched off." });
});

// Fault: malformed and inherited status objects used to throw or read a prototype reason; they now answer null.
test("chatStatusLine answers malformed statuses with null and never throws", () => {
  const bad: unknown[] = [
    null,
    undefined,
    [],
    "on",
    7,
    true,
    {},
    { on: true },
    { on: false },
    { on: false, reason: 42 },
    { on: "unknown", reason: null },
    { on: "unknown", reason: ["x"] },
    Object.create({ on: false, reason: "inherited" }),
  ];
  for (const value of bad) {
    assert.doesNotThrow(() => chatStatusLine(value as unknown as ChatStatus));
    assert.equal(chatStatusLine(value as unknown as ChatStatus), null);
  }
  assert.equal(chatStatusLine({ on: false, reason: "" }), "");
  assert.equal(chatStatusLine({ on: "unknown", reason: "Still checking." }), "Still checking.");
  assert.equal(chatStatusLine({ on: true, model: "" }), null);
});

// Fault: malformed status shapes used to throw while the surface read the reason; they now give the plain error state.
test("malformed status shapes in the surface give the plain error state", () => {
  const bad: unknown[] = [
    {},
    { on: true },
    { on: true, model: 7 },
    { on: false },
    { on: false, reason: 7 },
    "yes",
    7,
    [],
    { on: "maybe", reason: "x" },
    Object.create({ on: true, model: "inherited" }),
  ];
  for (const status of bad) {
    const state = chatSurface(input({ status: status as unknown as ChatStatus }));
    assert.equal(state.kind, "error");
    if (state.kind !== "error") throw new Error("expected error");
    assert.equal(state.title, CHAT_ERROR_TITLE);
    assert.equal(state.reason, CHAT_ERROR_REASON);
    assert.equal(chatAnnouncement(state), "");
  }
});

test("a missing status field behaves like the first check still loading", () => {
  const state = chatSurface({
    online: true,
    said: [],
  } as unknown as ChatSurfaceInput);
  assert.deepEqual(state, { kind: "loading", label: CHAT_LOADING_LABEL, rows: 1 });
  assert.equal(chatAnnouncement(state), CHAT_LOADING_LABEL);
});

// Fault: wrong list and turn shapes used to throw or pass malformed turns through; they now become empty lists and only valid turns stay.
test("wrong top-level and wrong said shapes never throw and keep only valid turns", () => {
  for (const bad of [null, undefined, [], "chat", 7]) {
    const state = chatSurface(bad as unknown as ChatSurfaceInput);
    assert.equal(state.kind, "error");
    if (state.kind !== "error") throw new Error("expected error");
    assert.equal(state.reason, CHAT_ERROR_REASON);
    assert.deepEqual(state.said, []);
  }

  for (const bad of [{}, "turns", 7, true]) {
    const state = chatSurface(input({ said: bad as unknown as Said[] }));
    assert.equal(state.kind, "empty");
    if (state.kind !== "empty") throw new Error("expected empty");
    assert.equal(state.line, null);

    const loading = chatSurface(input({ status: null, said: bad as unknown as Said[] }));
    assert.deepEqual(loading, { kind: "loading", label: CHAT_LOADING_LABEL, rows: 1 });

    const offline = chatSurface(input({ online: false, said: bad as unknown as Said[] }));
    assert.equal(offline.kind, "offline");
    if (offline.kind !== "offline") throw new Error("expected offline");
    assert.deepEqual(offline.said, []);
  }

  const good = said({ key: 2, text: "kept words" });
  const mixed = [
    null,
    undefined,
    [],
    42,
    "turn",
    { key: "1", text: "bad key", kind: "note", state: "kept" },
    { key: 1, text: 9, kind: "note", state: "kept" },
    { key: 1, text: "bad kind", kind: "toString", state: "kept" },
    { key: 1, text: "bad state", kind: "note", state: "__proto__" },
    good,
  ] as unknown as Said[];
  const kept = chatSurface(input({ said: mixed }));
  assert.equal(kept.kind, "one");
  if (kept.kind !== "one") throw new Error("expected one");
  assert.deepEqual(kept.said, [good]);
});

// Fault: a status line or error reason of only spaces used to come back blank; it is now left out or replaced by the plain fallback.
test("an empty or space-only status line is left out and a blank error reason falls back", () => {
  const off = chatSurface(input({
    status: { on: false, reason: "   \t\n" },
    said: [said({ key: 1 }), said({ key: 2 })],
  }));
  assert.equal(off.kind, "many");
  if (off.kind !== "many") throw new Error("expected many");
  assert.equal(off.line, null);
  assert.equal(chatAnnouncement(off), "Conversation loaded.");

  const offWords = chatSurface(input({
    status: { on: false, reason: "Chat is switched off." },
    said: [said({ key: 1 })],
    offWords: "   ",
  }));
  assert.equal(offWords.kind, "one");
  if (offWords.kind !== "one") throw new Error("expected one");
  assert.equal(offWords.line, null);

  const error = chatSurface(input({ status: { on: "unknown", reason: " \t " } }));
  assert.equal(error.kind, "error");
  if (error.kind !== "error") throw new Error("expected error");
  assert.equal(error.reason, CHAT_ERROR_REASON);
});

test("a message of only spaces is blank for both asking and keeping", () => {
  for (const text of ["", " ", "   ", "\t\n", "\u00a0\u2003"]) {
    assert.equal(chatSendWhy(true, text, null), CHAT_BLANK_ASK_WHY);
    assert.equal(chatSendWhy(true, text, "note"), CHAT_BLANK_KEEP_WHY);
    assert.equal(chatSendWhy(false, text, null), CHAT_OFFLINE_WHY);
    assert.equal(chatSendWhy(false, text, "note"), CHAT_OFFLINE_WHY);
  }
});

// Fault: Send stayed allowed past the server's question limit; it now gives a plain reason one character past it.
test("a question at 8,000 characters can be sent and one more cannot", () => {
  assert.equal(CHAT_ASK_LIMIT, 8000);
  assert.equal(chatSendWhy(true, "a".repeat(8_001), null, false, undefined, 60_000), null, "another AI takes more");
  assert.equal(chatSendWhy(true, "a".repeat(60_001), null, false, undefined, 60_000), "Keep the question to 60,000 characters");
  assert.equal(chatSendWhy(true, "a".repeat(CHAT_ASK_LIMIT), null), null);
  assert.equal(chatSendWhy(true, "a".repeat(CHAT_ASK_LIMIT + 1), null), CHAT_ASK_TOO_LONG_WHY);
  assert.equal(chatSendWhy(true, `  ${"a".repeat(CHAT_ASK_LIMIT)}  `, null), null);
  assert.equal(chatSendWhy(true, ` ${"a".repeat(CHAT_ASK_LIMIT + 1)} `, null), CHAT_ASK_TOO_LONG_WHY);
  assert.equal(chatSendWhy(true, "a".repeat(CHAT_ASK_LIMIT + 1), "note"), null);
});

// Fault: Send stayed allowed past the server's 20,000-character note limit; it now gives a plain reason at 20,001.
test("a kept message at 20,000 characters can be sent and one more cannot", () => {
  assert.equal(CHAT_KEEP_LIMIT, 20000);
  assert.equal(chatSendWhy(true, "a".repeat(CHAT_KEEP_LIMIT), "note"), null);
  assert.equal(chatSendWhy(true, "a".repeat(CHAT_KEEP_LIMIT + 1), "note"), CHAT_KEEP_TOO_LONG_WHY);
  assert.equal(chatSendWhy(true, "😀".repeat(CHAT_KEEP_LIMIT), "note"), null);
  assert.equal(chatSendWhy(true, "😀".repeat(CHAT_KEEP_LIMIT + 1), "note"), CHAT_KEEP_TOO_LONG_WHY);
});

test("text with quotes, emoji and non-English letters is sendable and kept whole", () => {
  const message = 'He said "yes" and \'no\' — 日本語 العربية Привет 🙏🏽👩‍💻';
  assert.equal(chatSendWhy(true, message, null), null);
  assert.equal(chatSendWhy(true, message, "decision"), null);

  const surface = chatSurface(input({
    status: { on: false, reason: message },
    said: [said({ key: 1 })],
  }));
  assert.equal(surface.kind, "one");
  if (surface.kind !== "one") throw new Error("expected one");
  assert.equal(surface.line, message);
});

test("pressing Send twice with the same words gets the same answer and a cleared box is blank", () => {
  const first = chatSendWhy(true, "What is kept?", null);
  const second = chatSendWhy(true, "What is kept?", null);
  assert.equal(first, null);
  assert.equal(second, first);

  assert.equal(chatSendWhy(true, "", null), CHAT_BLANK_ASK_WHY);
  assert.equal(chatSendWhy(true, "", "fact"), CHAT_BLANK_KEEP_WHY);
  assert.equal(chatSendWhy(true, "", null), chatSendWhy(true, "", null));
});

// Fault: a non-text message made chatSendWhy throw on trim; it now gives the plain blank reason.
test("wrong text and kind types never make chatSendWhy throw", () => {
  for (const text of [null, undefined, 7, {}, [], true, Symbol("text")]) {
    assert.equal(chatSendWhy(true, text as unknown as string, null), CHAT_BLANK_ASK_WHY);
    assert.equal(chatSendWhy(true, text as unknown as string, "note"), CHAT_BLANK_KEEP_WHY);
    assert.equal(chatSendWhy(false, text as unknown as string, null), CHAT_OFFLINE_WHY);
  }
  for (const kind of [null, undefined, "toString", "__proto__", {}, 0]) {
    assert.equal(chatSendWhy(true, "hello", kind as unknown as null), null);
    assert.equal(typeof chatSendWhy(true, "", kind as unknown as null), "string");
  }
});

// Fault: malformed or unknown surface states made chatAnnouncement return undefined or throw; it now answers with plain words or an empty line.
test("chatAnnouncement gives plain words for malformed or unknown states", () => {
  for (const bad of [null, undefined, [], "loading", {}, { kind: "unknown" }]) {
    assert.equal(chatAnnouncement(bad as never), "");
  }
  assert.equal(chatAnnouncement({ kind: "loading" } as never), CHAT_LOADING_LABEL);
  assert.equal(chatAnnouncement({ kind: "loading", label: "   " } as never), CHAT_LOADING_LABEL);
  assert.equal(chatAnnouncement({ kind: "empty" } as never), "No turns yet.");
  assert.equal(chatAnnouncement({ kind: "empty", line: 42 } as never), "No turns yet.");
  assert.equal(chatAnnouncement({ kind: "one" } as never), "Conversation loaded.");
  assert.equal(chatAnnouncement({ kind: "many", line: "   " } as never), "Conversation loaded.");
  assert.equal(chatAnnouncement({ kind: "one", line: "Still off." } as never), "Conversation loaded. Still off.");
  assert.equal(chatAnnouncement({ kind: "error", reason: "x" } as never), "");
});

test("repeated surface calls give the same answer and leave the input unchanged", () => {
  const sample = input({
    status: { on: false, reason: 'Chat is "off" — 日本語' },
    said: [
      said({ key: 1, text: 'first "quote" 😀' }),
      said({ key: 2, text: "second 模型", kind: "decision" }),
      said({ key: 3, text: "third العربية" }),
    ],
    offWords: "The model is off.",
  });
  const snapshot = structuredClone(sample);
  const first = chatSurface(sample);
  const second = chatSurface(sample);
  assert.deepEqual(first, second);
  assert.deepEqual(sample, snapshot);
  assert.equal(first.kind, "many");
  if (first.kind === "many") assert.equal(first.line, "The model is off.");
});

test("the stream ending with no text is the empty answer state", () => {
  const { events } = takeEvents('{"type":"done","used":[]}\n');
  assert.deepEqual(events, [{ type: "done", used: [] }]);
  const text = events
    .filter((event) => event.type === "delta")
    .map((event) => (event.type === "delta" ? event.text : ""))
    .join("");
  assert.equal(text, "");

  const state = answerSurface({
    online: true,
    text,
    sources: [],
    used: [],
    writing: false,
    error: null,
  });
  assert.equal(state.kind, "empty");
  if (state.kind !== "empty") throw new Error("expected empty");
  assert.equal(state.title, ANSWER_EMPTY_TITLE);
  assert.equal(answerAnnouncement(state), `${ANSWER_EMPTY_TITLE}.`);
});

test("the stream failing halfway puts the error over its partial words", () => {
  const inputText =
    '{"type":"delta","text":"Half an answer"}\n' +
    '{"type":"error","kind":"unreachable","message":"The stream broke."}\n';
  const { events } = takeEvents(inputText);
  assert.equal(events.length, 2);
  assert.deepEqual(events[0], { type: "delta", text: "Half an answer" });
  assert.deepEqual(events[1], { type: "error", kind: "unreachable", message: "The stream broke." });

  const failure = events.find((event) => event.type === "error");
  const message = failure?.type === "error" ? failure.message : "";
  const state = answerSurface({
    online: true,
    text: "Half an answer",
    sources: [],
    used: [],
    writing: false,
    error: message,
  });
  assert.equal(state.kind, "error");
  if (state.kind !== "error") throw new Error("expected error");
  assert.equal(state.title, ANSWER_ERROR_TITLE);
  assert.equal(state.reason, "The stream broke.");
  assert.equal(answerAnnouncement(state), "");

  const stillWriting = answerSurface({
    online: true,
    text: "Half an answer",
    sources: [],
    used: [],
    writing: true,
    error: message,
  });
  assert.equal(stillWriting.kind, "error");
});

test("offline before sending disables Send and shows the offline surface", () => {
  assert.equal(chatSendWhy(false, "What is kept?", null), CHAT_OFFLINE_WHY);
  assert.equal(chatSendWhy(false, "Keep this note", "note"), CHAT_OFFLINE_WHY);

  const state = chatSurface(input({ online: false, said: [] }));
  assert.equal(state.kind, "offline");
  if (state.kind !== "offline") throw new Error("expected offline");
  assert.equal(state.title, "You're offline");
  assert.equal(state.why, CHAT_OFFLINE_WHY);
  assert.equal(chatAnnouncement(state), "You're offline.");
});

test("offline while an answer streams keeps its words and shows the offline state", () => {
  const state = answerSurface({
    online: false,
    text: "Half an answer",
    sources: [{ n: 1 }],
    used: [1],
    writing: true,
    error: null,
  });
  assert.equal(state.kind, "offline");
  if (state.kind !== "offline") throw new Error("expected offline");
  assert.equal(state.title, ANSWER_OFFLINE_TITLE);
  assert.equal(state.view.kind, "writing");
  assert.equal(state.sourceCount, 1);
  assert.equal(answerAnnouncement(state), "You're offline.");

  const thinking = answerSurface({
    online: false,
    text: "",
    sources: [],
    used: [],
    writing: true,
    error: null,
  });
  assert.equal(thinking.kind, "offline");
  if (thinking.kind !== "offline") throw new Error("expected offline");
  assert.equal(thinking.view.kind, "thinking");
});

test("Stop pressed after the answer finished leaves it finished", () => {
  const writing = answerSurface({
    online: true,
    text: "The answer.",
    sources: [],
    used: [],
    writing: true,
    error: null,
  });
  assert.equal(writing.kind, "loading");

  const stopped = answerSurface({
    online: true,
    text: "The answer.",
    sources: [],
    used: [],
    writing: false,
    error: null,
  });
  assert.equal(stopped.kind, "one");
  if (stopped.kind !== "one") throw new Error("expected one");
  assert.equal(stopped.view.kind, "done");
  assert.equal(answerAnnouncement(stopped), "Answer ready.");
  assert.deepEqual(answerView({ text: "The answer.", writing: false }), { kind: "done", words: null });
  assert.deepEqual(stopped, answerSurface({
    online: true,
    text: "The answer.",
    sources: [],
    used: [],
    writing: false,
    error: null,
  }));
});
