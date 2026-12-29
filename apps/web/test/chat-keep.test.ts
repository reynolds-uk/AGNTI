import { test } from "node:test";
import assert from "node:assert/strict";
import { createChatStore, chatStore } from "../src/chat-store.ts";
import type { Said } from "../src/chat-store.ts";
import { api } from "../src/api.ts";

const realFetch = globalThis.fetch;

function fakeStorage() {
  const map = new Map<string, string>();
  return {
    map,
    getItem(key: string) { return map.get(key) ?? null; },
    setItem(key: string, value: string) { map.set(key, value); },
  };
}

function said(overrides: Partial<Said> & Pick<Said, "key">): Said {
  return { text: "a note", kind: "note", state: "kept", ...overrides };
}

function useFetch(handler: typeof fetch): void {
  globalThis.fetch = handler;
}

function restoreFetch(): void {
  globalThis.fetch = realFetch;
}

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

test("the conversation is kept across a new store over the same storage", () => {
  const storage = fakeStorage();
  const first = createChatStore(storage);
  const id = first.get().conversationId;
  first.set((s) => ({
    ...s,
    said: [
      said({ key: 1, text: "what I said" }),
      { ...said({ key: 2, text: "why?" }), answer: { text: "the answer", sources: [], used: [], writing: false, error: null } },
    ],
  }));

  const second = createChatStore(storage);
  assert.equal(second.get().conversationId, id);
  assert.equal(second.get().said.length, 2);
  assert.equal(second.get().said[0].text, "what I said");
  assert.equal(second.get().said[1].answer?.text, "the answer");
});

test("at most 260 entries are kept, oldest first out", () => {
  const storage = fakeStorage();
  const first = createChatStore(storage);
  const many = Array.from({ length: 280 }, (_, i) => said({ key: i + 1, text: `entry ${i + 1}` }));
  first.set((s) => ({ ...s, said: many }));

  assert.equal(first.get().said.length, 260);
  assert.equal(first.get().said[0].key, 21);
  assert.equal(first.get().said[259].key, 280);

  const second = createChatStore(storage);
  assert.equal(second.get().said.length, 260);
  assert.equal(second.get().said[0].key, 21);
  assert.equal(second.get().said[259].key, 280);
});

test("the new-conversation call clears the conversation from memory and storage", () => {
  const storage = fakeStorage();
  const store = createChatStore(storage);
  const oldId = store.get().conversationId;
  store.set((s) => ({ ...s, said: [said({ key: 1, text: "old words" })] }));

  store.newConversation();
  assert.deepEqual(store.get().said, []);
  assert.notEqual(store.get().conversationId, oldId);

  const reopened = createChatStore(storage);
  assert.deepEqual(reopened.get().said, []);

  store.set((s) => ({ ...s, said: [said({ key: 2, text: "new words" })] }));
  store.clear();
  assert.deepEqual(store.get().said, []);
});

test("signing out clears the conversation", async () => {
  chatStore.set((s) => ({ ...s, said: [said({ key: 1, text: "private words" })] }));
  useFetch((async () => jsonResponse({ signedIn: false }, 200)) as typeof fetch);
  try {
    await api.signOut();
    assert.deepEqual(chatStore.get().said, []);
  } finally {
    restoreFetch();
  }
});

test("a 401 reply clears the conversation", async () => {
  chatStore.set((s) => ({ ...s, said: [said({ key: 1, text: "private words" })] }));
  useFetch((async () => jsonResponse({ error: "Please sign in again." }, 401)) as typeof fetch);
  try {
    await assert.rejects(() => api.projects());
    assert.deepEqual(chatStore.get().said, []);
  } finally {
    restoreFetch();
  }
});

test("a storage that throws on get or set never breaks chat", () => {
  const readBroken = {
    getItem(): string | null { throw new Error("blocked"); },
    setItem(): void {},
  };
  const fromReadBroken = createChatStore(readBroken);
  assert.deepEqual(fromReadBroken.get().said, []);
  assert.equal(typeof fromReadBroken.get().conversationId, "string");
  assert.doesNotThrow(() => {
    fromReadBroken.set((s) => ({ ...s, said: [said({ key: 1 })] }));
  });
  assert.equal(fromReadBroken.get().said.length, 1);

  const writeBroken = {
    getItem(): string | null { return null; },
    setItem(): void { throw new Error("full"); },
  };
  const fromWriteBroken = createChatStore(writeBroken);
  assert.doesNotThrow(() => {
    fromWriteBroken.set((s) => ({ ...s, said: [said({ key: 2, text: "still works" })] }));
  });
  assert.equal(fromWriteBroken.get().said[0].text, "still works");
});

test("a half-written answer comes back as an error", () => {
  const storage = fakeStorage();
  const first = createChatStore(storage);
  first.set((s) => ({
    ...s,
    said: [{
      ...said({ key: 1, text: "why?" }),
      answer: { text: "half an answer", sources: [], used: [], writing: true, error: null },
    }],
  }));

  const second = createChatStore(storage);
  const answer = second.get().said[0].answer;
  assert.equal(answer?.writing, false);
  assert.equal(answer?.error, "This answer was cut off when the app closed. Try again.");
});
