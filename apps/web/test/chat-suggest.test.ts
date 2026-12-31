import test from "node:test";
import assert from "node:assert/strict";
import {
  CHAT_EMPTY_RECORD_LINE,
  CHAT_SUGGESTIONS_ERROR_LINE,
  CHAT_SUGGESTIONS_LINE,
  CHAT_SUGGESTIONS_LOADING_LABEL,
  CHAT_SUGGESTIONS_MAX,
  CHAT_SUGGESTIONS_RETRY_LABEL,
  chatRecordGuide,
  chatSuggestionsSurface,
  withFirstQuestion,
  fetchChatSuggestions,
  parseChatSuggestions,
} from "../src/chat-suggest-model.ts";
import type { ChatSuggestionsSurfaceInput } from "../src/chat-suggest-model.ts";
import { states } from "../src/gallery/chat-data.ts";
import { fetchFromGallery } from "../src/gallery/fake-fetch.ts";
import { onSignedOut } from "../src/signed-out.ts";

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

function input(overrides: Partial<ChatSuggestionsSurfaceInput> = {}): ChatSuggestionsSurfaceInput {
  return {
    online: true,
    loading: false,
    error: null,
    suggestions: [],
    ...overrides,
  };
}

test("a valid reply keeps at most four suggestions and only their text and about", () => {
  const reply = {
    suggestions: [
      { text: "What do I still owe on Ring the plumber?", about: "Ring the plumber", extra: 1 },
      { text: "Where did we get to on Kitchen refit?", about: "Kitchen refit" },
      { text: "Why did we decide Keep the sink?", about: "Keep the sink" },
      { text: "Summarise Roof notes", about: "Roof notes" },
      { text: "Never returned", about: "Extra" },
    ],
  };
  const parsed = parseChatSuggestions(reply);
  assert.deepEqual(parsed, [
    { text: "What do I still owe on Ring the plumber?", about: "Ring the plumber" },
    { text: "Where did we get to on Kitchen refit?", about: "Kitchen refit" },
    { text: "Why did we decide Keep the sink?", about: "Keep the sink" },
    { text: "Summarise Roof notes", about: "Roof notes" },
  ]);
  assert.equal(parsed?.length, CHAT_SUGGESTIONS_MAX);
});

test("malformed suggestion replies are refused, including inherited fields", () => {
  const inherited = Object.create({ text: "What do I still owe on X?", about: "X" });
  const bad: unknown[] = [
    null,
    [],
    {},
    { suggestions: null },
    { suggestions: "none" },
    { suggestions: [{ text: "A question?", about: "" }] },
    { suggestions: [{ text: "", about: "X" }] },
    { suggestions: [{ text: 7, about: "X" }] },
    { suggestions: [{ text: "A question?", about: null }] },
    { suggestions: [inherited] },
  ];
  for (const body of bad) {
    assert.equal(parseChatSuggestions(body), null, JSON.stringify(body));
  }
});

test("fetchChatSuggestions GETs the route and returns its suggestions", async () => {
  let seenUrl: string | undefined;
  let seenInit: RequestInit | undefined;
  const status = await fetchChatSuggestions(
    fakeFetch(async (url, init) => {
      seenUrl = String(url);
      seenInit = init;
      return jsonResponse({
        suggestions: [{ text: "Summarise Kitchen plan", about: "Kitchen plan" }],
      });
    }),
  );
  assert.equal(seenUrl, "/api/chat/suggestions");
  assert.equal(seenInit?.method, "GET");
  assert.equal(seenInit?.credentials, "same-origin");
  assert.deepEqual(status, {
    kind: "ready",
    suggestions: [{ text: "Summarise Kitchen plan", about: "Kitchen plan" }],
  });
});

test("a failed or unreadable suggestions reply gives the plain error reason", async () => {
  const handlers: Array<() => Promise<Response>> = [
    async () => {
      throw new Error("network down");
    },
    async () => new Response("not json", { status: 200 }),
    async () => jsonResponse({ error: "nope" }, 500),
    async () => jsonResponse({ suggestions: "no" }),
  ];
  for (const handler of handlers) {
    const status = await fetchChatSuggestions(fakeFetch(handler));
    assert.deepEqual(status, { kind: "error", reason: CHAT_SUGGESTIONS_ERROR_LINE });
  }
});

test("a 401 from suggestions tells the signed-out listener once", async () => {
  let calls = 0;
  const off = onSignedOut(() => { calls += 1; });
  try {
    const status = await fetchChatSuggestions(
      fakeFetch(async () => new Response("not allowed", { status: 401 })),
    );
    assert.deepEqual(status, { kind: "error", reason: CHAT_SUGGESTIONS_ERROR_LINE });
    assert.equal(calls, 1);
  } finally {
    off();
  }
});

test("the suggestions surface moves through loading, empty, one, many, error and offline", () => {
  const loading = chatSuggestionsSurface(input({ suggestions: null }));
  assert.deepEqual(loading, { kind: "loading", label: CHAT_SUGGESTIONS_LOADING_LABEL });

  const none = chatSuggestionsSurface(input());
  assert.equal(none.kind, "empty");
  if (none.kind !== "empty") throw new Error("expected empty");
  assert.equal(none.line, CHAT_EMPTY_RECORD_LINE);
  assert.equal(none.line, "AGNTI knows nothing about your work yet. These are ways to tell it.");
  assert.deepEqual(none.rows.map((row) => row.go), ["bring-in", "capture", "sample"]);
  assert.equal(chatRecordGuide("items").kind, "items");
  assert.equal(chatRecordGuide("unknown").kind, "unknown");
  assert.equal(chatRecordGuide("bogus").kind, "unknown");

  const one = chatSuggestionsSurface(input({
    suggestions: [{ text: "Summarise Kitchen plan", about: "Kitchen plan" }],
  }));
  assert.equal(one.kind, "one");
  if (one.kind !== "one") throw new Error("expected one");
  assert.equal(one.line, CHAT_SUGGESTIONS_LINE);
  assert.equal(one.line, "Ask about your notes");
  assert.equal(one.suggestions.length, 1);

  const many = chatSuggestionsSurface(input({
    suggestions: [
      { text: "What do I still owe on Ring the plumber?", about: "Ring the plumber" },
      { text: "Where did we get to on Kitchen refit?", about: "Kitchen refit" },
    ],
  }));
  assert.equal(many.kind, "many");
  if (many.kind !== "many") throw new Error("expected many");
  assert.equal(many.suggestions.length, 2);

  const error = chatSuggestionsSurface(input({ error: "The record could not be read." }));
  assert.deepEqual(error, {
    kind: "error",
    line: "The record could not be read.",
    retry: CHAT_SUGGESTIONS_RETRY_LABEL,
  });

  const offline = chatSuggestionsSurface(input({ online: false, suggestions: null }));
  assert.equal(offline.kind, "offline");
  if (offline.kind !== "offline") throw new Error("expected offline");
  assert.equal(offline.why, "You're offline");
  assert.match(offline.line, /online/);
});

test("suggestions surface keeps the first four valid suggestions and drops invalid entries", () => {
  const raw = [
    { text: "One", about: "a" },
    { text: 2, about: "b" },
    { text: "Three", about: "c" },
    { text: "Four", about: "d" },
    { text: "Five", about: "e" },
  ];
  const surface = chatSuggestionsSurface(input({
    suggestions: raw as unknown as { text: string; about: string }[],
  }));
  assert.equal(surface.kind, "many");
  if (surface.kind !== "many") throw new Error("expected many");
  assert.deepEqual(surface.suggestions, [
    { text: "One", about: "a" },
    { text: "Three", about: "c" },
    { text: "Four", about: "d" },
  ]);
});

test("the gallery's two empty chat states feed the screen model", async () => {
  const withSuggestions = states.find((state) => state.state === "Empty, with suggestions");
  const emptyRecord = states.find((state) => state.state === "Empty record");
  assert.ok(withSuggestions);
  assert.ok(emptyRecord);

  const original = globalThis.fetch;
  try {
    globalThis.fetch = ((url: RequestInfo | URL, init?: RequestInit) =>
      fetchFromGallery(withSuggestions.replies, url, init)) as typeof fetch;
    const ready = await fetchChatSuggestions();
    assert.equal(ready.kind, "ready");
    if (ready.kind !== "ready") throw new Error("expected ready");
    assert.equal(ready.suggestions.length, 4);
    const surface = chatSuggestionsSurface({ online: true, suggestions: ready.suggestions });
    assert.equal(surface.kind, "many");

    globalThis.fetch = ((url: RequestInfo | URL, init?: RequestInit) =>
      fetchFromGallery(emptyRecord.replies, url, init)) as typeof fetch;
    const empty = await fetchChatSuggestions();
    assert.equal(empty.kind, "ready");
    if (empty.kind !== "ready") throw new Error("expected ready");
    assert.deepEqual(empty.suggestions, []);
    assert.equal(chatSuggestionsSurface({ online: true, suggestions: empty.suggestions }).kind, "empty");
  } finally {
    globalThis.fetch = original;
  }
});

test("the question most people come for is offered first, and never makes the list longer", () => {
  const from = [1, 2, 3, 4].map((n) => ({ text: `Q${n}`, about: String(n) }));
  assert.deepEqual(withFirstQuestion(from).map((q) => q.text), ["What needs me this week?", "Q1", "Q2", "Q3"]);
  assert.deepEqual(withFirstQuestion([]), [], "an empty record still offers the ways to put something in");
});
