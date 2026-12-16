import { test } from "node:test";
import assert from "node:assert/strict";
import { createChatStore } from "../src/chat-store.ts";
import type { ChatSnapshot, Said } from "../src/chat-store.ts";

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

test("set calls subscribers and get keeps the same object between calls", () => {
  const store = createChatStore(fakeStorage());
  const before = store.get();
  let calls = 0;
  const off = store.subscribe(() => { calls += 1; });

  assert.equal(store.get(), before);
  store.set((s) => ({ ...s, said: [said({ key: 1 })] }));
  const after = store.get();
  assert.notEqual(after, before);
  assert.equal(store.get(), after);
  assert.equal(calls, 1);

  off();
  store.set((s) => ({ ...s, offWords: "off" }));
  assert.equal(calls, 1);
});

test("a second store from the same storage sees the conversation", () => {
  const storage = fakeStorage();
  const first = createChatStore(storage);
  const id = first.get().conversationId;
  first.set((s) => ({ ...s, said: [said({ key: 2, text: "kept across screens" })], offWords: "paused" }));

  const second = createChatStore(storage);
  assert.equal(second.get().conversationId, id);
  assert.equal(second.get().offWords, "paused");
  assert.equal(second.get().said.length, 1);
  assert.equal(second.get().said[0].text, "kept across screens");
});

test("a writing answer comes back as an error and sending as failed", () => {
  const storage = fakeStorage();
  const first = createChatStore(storage);
  first.set((s) => ({
    ...s,
    said: [
      said({ key: 1, state: "sending" }),
      { ...said({ key: 2, text: "why?" }), answer: { text: "half", sources: [], used: [], writing: true, error: null } },
    ],
  }));

  const second = createChatStore(storage);
  const restored = second.get().said;
  assert.equal(restored[0].state, "failed");
  assert.equal(restored[1].answer?.writing, false);
  assert.equal(restored[1].answer?.error, "This answer was cut off when the app closed. Try again.");
});

test("bad JSON and a storage that throws give an empty store and no throw", () => {
  const bad = fakeStorage();
  bad.map.set("agnti.chat.v1", "{not json");
  const fromBad = createChatStore(bad);
  assert.deepEqual(fromBad.get().said, []);
  assert.equal(typeof fromBad.get().conversationId, "string");
  assert.ok(fromBad.get().conversationId.length > 0);

  const broken = {
    getItem(): string | null { throw new Error("blocked"); },
    setItem(): void { throw new Error("blocked"); },
  };
  const fromBroken = createChatStore(broken);
  assert.deepEqual(fromBroken.get().said, []);
  assert.equal(fromBroken.get().offWords, null);
  assert.equal(typeof fromBroken.get().conversationId, "string");
  assert.doesNotThrow(() => {
    fromBroken.set((s) => ({ ...s, said: [said({ key: 1 })] }));
  });
});

test("only 200 entries are kept", () => {
  const storage = fakeStorage();
  const first = createChatStore(storage);
  const many = Array.from({ length: 250 }, (_, i) => said({ key: i + 1, text: `entry ${i + 1}` }));
  first.set((s) => ({ ...s, said: many }));

  const second = createChatStore(storage);
  const restored = second.get().said;
  assert.equal(restored.length, 200);
  assert.equal(restored[0].key, 51);
  assert.equal(restored[199].key, 250);
});

test("nextKey is above the restored keys", () => {
  const storage = fakeStorage();
  const first = createChatStore(storage);
  first.set((s) => ({ ...s, said: [said({ key: 3 }), said({ key: 11 })] }));

  const second = createChatStore(storage);
  const key = second.nextKey();
  assert.ok(key > 11);
  assert.equal(second.nextKey(), key + 1);

  const empty = createChatStore(null);
  assert.equal(empty.nextKey(), 1);
});

test("snapshots include the conversation id and off words", () => {
  const store = createChatStore(null);
  const initial: ChatSnapshot = store.get();
  assert.equal(initial.said.length, 0);
  assert.equal(initial.offWords, null);
  assert.ok(initial.conversationId.length > 0);
  assert.ok(store.controls instanceof Map);
});
