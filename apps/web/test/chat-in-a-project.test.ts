// T78-02: Chat asks inside one project when a project is chosen, and the whole record otherwise.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { askChat } from "../src/chat-stream.ts";
import type { ChatEvent } from "../src/chat-stream.ts";
import { createChatStore } from "../src/chat-store.ts";
import type { Said } from "../src/chat-store.ts";
import {
  CHAT_WHOLE_RECORD_LABEL,
  chatProjectLine,
  isNoSuchProject,
} from "../src/chat-composer-model.ts";
import { conversations, states } from "../src/gallery/chat-data.ts";

const KEY = "agnti.chat.v1";

function source(name: string): string {
  return readFileSync(fileURLToPath(new URL(`../src/${name}`, import.meta.url)), "utf8");
}

function fakeStorage() {
  const map = new Map<string, string>();
  return {
    map,
    getItem(key: string): string | null {
      return map.get(key) ?? null;
    },
    setItem(key: string, value: string): void {
      map.set(key, value);
    },
  };
}

test("askChat sends projectId only when a project is chosen", async () => {
  const realFetch = globalThis.fetch;
  const bodies: string[] = [];
  globalThis.fetch = async (_input, init) => {
    bodies.push(String(init?.body ?? ""));
    return new Response('{"type":"done","used":[]}\n', { status: 200 });
  };
  try {
    await askChat("Where is the spare key?", "conv-1", () => {});
    await askChat("Where is the spare key?", "conv-1", () => {}, undefined, 7);
    await askChat("Where is the spare key?", "conv-1", () => {}, undefined, null);
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.deepEqual(bodies, [
    JSON.stringify({ question: "Where is the spare key?", conversationId: "conv-1" }),
    JSON.stringify({ question: "Where is the spare key?", conversationId: "conv-1", projectId: 7 }),
    JSON.stringify({ question: "Where is the spare key?", conversationId: "conv-1" }),
  ]);
});

test("the chat store keeps and restores the chosen project and a new conversation starts with none", () => {
  const storage = fakeStorage();
  const first = createChatStore(storage);
  assert.equal(first.get().project, null);

  const turn: Said = { key: 2, text: "What did we agree?", kind: "note", state: "kept" };
  first.set((snap) => ({ ...snap, said: [turn], project: { id: 3, name: "Kitchen refit" } }));

  const second = createChatStore(storage);
  assert.deepEqual(second.get().project, { id: 3, name: "Kitchen refit" });
  assert.deepEqual(second.get().said, [turn]);

  second.newConversation();
  assert.equal(second.get().project, null);

  const reopened = createChatStore(storage);
  assert.deepEqual(reopened.get().said, []);
  assert.equal(reopened.get().project, null);
});

test("a kept project that is not a number and a name is ignored without losing the conversation", () => {
  const turn: Said = { key: 1, text: "What did we agree?", kind: "note", state: "kept" };
  const wrong: unknown[] = [
    true,
    "Kitchen refit",
    3,
    [],
    {},
    { id: "3", name: "Kitchen refit" },
    { id: 0, name: "Kitchen refit" },
    { id: -1, name: "Kitchen refit" },
    { id: 1.5, name: "Kitchen refit" },
    { id: Number.MAX_SAFE_INTEGER + 1, name: "Kitchen refit" },
    { id: 3, name: 7 },
    { id: 3, name: "" },
    { id: 3, name: "   " },
    { id: 3 },
    { name: "Kitchen refit" },
  ];
  for (const project of wrong) {
    const storage = fakeStorage();
    storage.map.set(KEY, JSON.stringify({
      said: [turn],
      conversationId: "conv-1",
      offWords: null,
      project,
    }));
    const store = createChatStore(storage);
    assert.equal(store.get().conversationId, "conv-1", JSON.stringify(project));
    assert.deepEqual(store.get().said, [turn], JSON.stringify(project));
    assert.equal(store.get().project, null, JSON.stringify(project));
  }

  const missing = fakeStorage();
  missing.map.set(KEY, JSON.stringify({ said: [turn], conversationId: "conv-2", offWords: null }));
  const store = createChatStore(missing);
  assert.equal(store.get().project, null);
  assert.deepEqual(store.get().said, [turn]);

  const spaced = fakeStorage();
  spaced.map.set(KEY, JSON.stringify({
    said: [turn],
    conversationId: "conv-3",
    offWords: null,
    project: { id: 4, name: "  Porch steps  " },
  }));
  assert.deepEqual(createChatStore(spaced).get().project, { id: 4, name: "Porch steps" });
});

test("a missing project comes back as the server's refusal, and the helper spots only that refusal", async () => {
  const realFetch = globalThis.fetch;
  const bodies: string[] = [];
  globalThis.fetch = async (_input, init) => {
    bodies.push(String(init?.body ?? ""));
    return new Response(JSON.stringify({ error: "no such project" }), {
      status: 404,
      headers: { "Content-Type": "application/json" },
    });
  };
  const events: ChatEvent[] = [];
  try {
    await askChat("Where is the key?", "conv-1", (event) => events.push(event), undefined, 99);
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.equal(JSON.parse(bodies[0] ?? "{}").projectId, 99);
  assert.deepEqual(events, [{ type: "error", kind: "refused", message: "no such project" }]);
  assert.equal(isNoSuchProject("refused", "no such project"), true);
  assert.equal(isNoSuchProject("refused", "No such project"), true);
  assert.equal(isNoSuchProject("refused", "project must be a project number"), false);
  assert.equal(isNoSuchProject("unreachable", "no such project"), false);
});

test("the project line and clear control use the exact words and keep a long name on one line", () => {
  assert.equal(chatProjectLine("Kitchen refit"), "Asking in Kitchen refit");
  assert.equal(chatProjectLine("  Porch steps  "), "Asking in Porch steps");
  assert.equal(chatProjectLine(""), "Asking in this project");
  assert.equal(CHAT_WHOLE_RECORD_LABEL, "Ask about all your notes");

  const chat = source("screens/Chat.tsx");
  assert.match(chat, /\{project && \(/);
  assert.match(chat, /chatProjectLine\(project\.name\)/);
  assert.match(chat, /min-w-0 flex-1 truncate/);
  assert.match(chat, /aria-label=\{CHAT_WHOLE_RECORD_LABEL\}/);
  assert.match(chat, /onClick=\{clearProject\} className="answer-action size-11 shrink-0"/);
  assert.match(chat, /const projectId = chatStore\.get\(\)\.project\?\.id;/);
  assert.match(chat, /askChat\(question, conversationId, event, signal, projectId, instead, files \?\? turn\?\.files\?\.length, on\?\.id \?\? reader\?\.id \?\? turn\?\.picked\?\.to\?\.id \?\? answers\?\.id, on !== undefined, turn\?\.picked, reader !== undefined\)/);
  assert.match(chat, /isNoSuchProject\(e\.kind, e\.message\)/);
  assert.match(chat, /chatStore\.set\(\(snap\) => \(\{ \.\.\.snap, project: null \}\)\)/);
  assert.match(chat, /setText\(question\)/);
});

test("a project's page opens Chat inside that project and no longer puts the About words in", () => {
  const page = source("project-page.tsx");
  const model = source("project-page-model.ts");
  const app = source("App.tsx");
  assert.match(page, /onAsk\?: \(project: \{ id: number; name: string \}\) => void;/);
  assert.match(page, /onClick=\{\(\) => onAsk\?\.\(project\)\}/);
  assert.doesNotMatch(page, /askAboutProjectPrompt/);
  assert.doesNotMatch(model, /askAboutProjectPrompt|projectAskPrompt|About \$\{/);
  assert.match(app, /onAsk=\{\(project\) => askAnew\(\{ id: project\.id, name: project\.name \}\)\}/);
  assert.match(app, /chatStore\.newConversation\(\);\s*chatStore\.set\(\(snap\) => \(\{ \.\.\.snap, project \}\)\)/);
  assert.match(app, /setChatFocus\(true\)/);
  assert.match(app, /moveToTab\("chat", true\)/);
  assert.match(app, /box\.focus\(\)/);
  assert.doesNotMatch(app, /setChatPrefill|chatPrefill/);
});

test("the gallery's Chat has an empty asking state and an answered state inside a project", () => {
  const asking = states.find((state) => state.state === "Asking in a project");
  const answered = states.find((state) => state.state === "Answer in a project");
  assert.ok(asking);
  assert.ok(answered);
  assert.deepEqual(asking.project, { id: 1, name: "Kitchen refit" });
  assert.deepEqual(answered.project, { id: 1, name: "Kitchen refit" });
  assert.deepEqual(conversations[asking.state], []);
  assert.equal((conversations[answered.state] ?? []).length, 1);
  assert.equal(conversations[answered.state]?.[0]?.answer?.sources.length, 1);
  for (const state of states) {
    if (state.state !== "Asking in a project" && state.state !== "Answer in a project") {
      assert.equal(state.project, undefined, state.state);
    }
  }
});
