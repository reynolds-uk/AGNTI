import { test } from "node:test";
import assert from "node:assert/strict";
import { createChatStore, chatStore } from "../src/chat-store.ts";
import type { Said } from "../src/chat-store.ts";
import type { AnswerSource } from "../src/answer.tsx";
import type { Item } from "../src/api.ts";
import { api } from "../src/api.ts";

const KEY = "agnti.chat.v1";
const realFetch = globalThis.fetch;

function fakeStorage(options: { quota?: number } = {}) {
  const map = new Map<string, string>();
  return {
    map,
    getItem(key: string) { return map.get(key) ?? null; },
    setItem(key: string, value: string) {
      if (options.quota !== undefined && value.length > options.quota) throw new Error("storage full");
      map.set(key, value);
    },
  };
}

function said(overrides: Partial<Said> & Pick<Said, "key">): Said {
  return { text: "a note", kind: "note", state: "kept", ...overrides };
}

function answerSource(overrides: Partial<AnswerSource> = {}): AnswerSource {
  return {
    n: 1,
    id: 7,
    kind: "note",
    text: "a note",
    origin: "said",
    source: { title: "Said in AGNTI", locator: null, kind: "conversation" },
    passage: null,
    at: "2026-12-19T10:00:00.000Z",
    ...overrides,
  };
}

function item(): Item {
  return {
    id: 5,
    kind: "decision",
    text: "the roof",
    origin: "said",
    passage: null,
    importedAt: "2026-12-19T10:00:00.000Z",
    retractedAt: null,
    source: { title: "Said in AGNTI", locator: null, kind: "conversation" },
  };
}

function assertFresh(store: ReturnType<typeof createChatStore>, oldId?: string): void {
  assert.deepEqual(store.get().said, []);
  assert.equal(store.get().offWords, null);
  assert.match(store.get().conversationId, /^[A-Za-z0-9-]{1,64}$/);
  if (oldId !== undefined) assert.notEqual(store.get().conversationId, oldId);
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

test("a store with no storage starts empty and still keeps changes in memory", () => {
  const store = createChatStore(null);
  assertFresh(store);
  assert.equal(store.nextKey(), 1);

  store.set((s) => ({ ...s, said: [said({ key: 1, text: "only here" })] }));
  assert.equal(store.get().said[0].text, "only here");

  store.clear();
  assert.deepEqual(store.get().said, []);
});

test("a storage that has no saved conversation starts empty", () => {
  const storage = fakeStorage();
  const store = createChatStore(storage);
  assertFresh(store);
  assert.equal(storage.map.size, 0);
});

test("empty and whitespace-only storage text is treated as no conversation", () => {
  for (const raw of ["", "   ", "\n\t"]) {
    const storage = fakeStorage();
    storage.map.set(KEY, raw);
    const store = createChatStore(storage);
    assertFresh(store);
  }
});

test("storage holding text that is not JSON starts a fresh conversation without throwing", () => {
  for (const raw of ["{not json", "not json at all", '{"said":[', "\u0000\u0001"]) {
    const storage = fakeStorage();
    storage.map.set(KEY, raw);
    assert.doesNotThrow(() => {
      const store = createChatStore(storage);
      assertFresh(store);
    });
  }
});

test("storage holding an older shape starts a fresh conversation without throwing", () => {
  const older = [
    JSON.stringify(["old words"]),
    JSON.stringify({ messages: [{ role: "user", content: "old words" }] }),
    JSON.stringify({ said: [said({ key: 1, text: "old words" })], conversationId: "old-conversation" }),
  ];
  for (const raw of older) {
    const storage = fakeStorage();
    storage.map.set(KEY, raw);
    const store = createChatStore(storage);
    assertFresh(store, "old-conversation");
  }
});

test("exactly 260 turns are kept in memory and after reopening", () => {
  const storage = fakeStorage();
  const first = createChatStore(storage);
  const entries = Array.from({ length: 260 }, (_, i) => said({ key: i + 1, text: `turn ${i + 1}` }));
  first.set((s) => ({ ...s, said: entries }));

  assert.equal(first.get().said.length, 260);
  assert.equal(first.get().said[0].key, 1);
  assert.equal(first.get().said[259].key, 260);
  const parsed = JSON.parse(storage.map.get(KEY) ?? "null");
  assert.equal(parsed.said.length, 260);

  const second = createChatStore(storage);
  assert.equal(second.get().said.length, 260);
  assert.equal(second.get().said[0].text, "turn 1");
  assert.equal(second.get().said[259].text, "turn 260");
});

test("one turn more drops the oldest and keeps the newest 260", () => {
  const storage = fakeStorage();
  const store = createChatStore(storage);
  store.set((s) => ({
    ...s,
    said: Array.from({ length: 260 }, (_, i) => said({ key: i + 1, text: `turn ${i + 1}` })),
  }));
  store.set((s) => ({ ...s, said: [...s.said, said({ key: 261, text: "turn 261" })] }));

  assert.equal(store.get().said.length, 260);
  assert.equal(store.get().said[0].key, 2);
  assert.equal(store.get().said[259].key, 261);
  const parsed = JSON.parse(storage.map.get(KEY) ?? "null");
  assert.equal(parsed.said.length, 260);

  const reopened = createChatStore(storage);
  assert.equal(reopened.get().said.length, 260);
  assert.equal(reopened.get().said[0].key, 2);
  assert.equal(reopened.get().said[259].text, "turn 261");
});

test("storage already holding 261 valid turns restores only the newest 260", () => {
  const storage = fakeStorage();
  storage.map.set(KEY, JSON.stringify({
    said: Array.from({ length: 261 }, (_, i) => said({ key: i + 1, text: `turn ${i + 1}` })),
    conversationId: "conversation-261",
    offWords: "paused",
  }));

  const store = createChatStore(storage);
  assert.equal(store.get().conversationId, "conversation-261");
  assert.equal(store.get().offWords, "paused");
  assert.equal(store.get().said.length, 260);
  assert.equal(store.get().said[0].key, 2);
  assert.equal(store.get().said[259].key, 261);
  assert.equal(store.nextKey(), 262);
});

// Fault fixed: a malformed entry older than the kept 260 used to discard the whole conversation.
test("a malformed turn older than the last 260 does not discard the kept conversation", () => {
  const storage = fakeStorage();
  storage.map.set(KEY, JSON.stringify({
    said: [
      null,
      ...Array.from({ length: 260 }, (_, i) => said({ key: i + 2, text: `turn ${i + 2}` })),
    ],
    conversationId: "conversation-kept",
    offWords: null,
  }));

  const store = createChatStore(storage);
  assert.equal(store.get().conversationId, "conversation-kept");
  assert.equal(store.get().said.length, 260);
  assert.equal(store.get().said[0].key, 2);
  assert.equal(store.get().said[259].key, 261);
});

test("wrong top-level and note field types in storage start a fresh conversation", () => {
  const wrong = [
    { said: "not a list", conversationId: "c-1", offWords: null },
    { said: [], conversationId: 7, offWords: null },
    { said: [], conversationId: "c-1", offWords: 4 },
    { said: [null], conversationId: "c-1", offWords: null },
    { said: [{ key: "1", text: "hi", kind: "note", state: "kept" }], conversationId: "c-1", offWords: null },
    { said: [{ key: 1, text: 5, kind: "note", state: "kept" }], conversationId: "c-1", offWords: null },
    { said: [{ key: 1, text: "hi", kind: "bogus", state: "kept" }], conversationId: "c-1", offWords: null },
    { said: [{ key: 1, text: "hi", kind: "note", state: "lost" }], conversationId: "c-1", offWords: null },
  ];
  for (const value of wrong) {
    const storage = fakeStorage();
    storage.map.set(KEY, JSON.stringify(value));
    const store = createChatStore(storage);
    assertFresh(store, "c-1");
  }
});

// Fault fixed: a stored conversation id the server would refuse used to be restored as-is.
test("a stored conversation id the server would refuse starts a fresh conversation", () => {
  for (const conversationId of ["", "not allowed!", "x".repeat(65)]) {
    const storage = fakeStorage();
    storage.map.set(KEY, JSON.stringify({
      said: [said({ key: 1, text: "lost" })],
      conversationId,
      offWords: null,
    }));
    const store = createChatStore(storage);
    assertFresh(store);
  }
});

// Fault fixed: an answer with wrong nested types used to be restored and could break the answer view.
test("an answer with wrong source or used types in storage starts a fresh conversation", () => {
  const good = { text: "an answer", sources: [answerSource()], used: [1], writing: false, error: null };
  const wrongReplies = [
    { ...good, sources: ["not a source"] },
    { ...good, sources: [{ ...answerSource(), source: null }] },
    { ...good, sources: [{ ...answerSource(), at: 12 }] },
    { ...good, sources: [{ ...answerSource(), origin: "made up" }] },
    { ...good, used: ["1"] },
    { ...good, used: [1, { n: 2 }] },
  ];
  for (const answer of wrongReplies) {
    const storage = fakeStorage();
    storage.map.set(KEY, JSON.stringify({
      said: [{ ...said({ key: 1, text: "why?" }), answer }],
      conversationId: "c-1",
      offWords: null,
    }));
    const store = createChatStore(storage);
    assertFresh(store, "c-1");
  }
});

// Fault fixed: a note with a wrong stored item or undo time used to be restored without checking.
test("a note with a wrong item or undo time in storage starts a fresh conversation", () => {
  const wrong = [
    { ...said({ key: 1 }), item: "not an item" },
    { ...said({ key: 1 }), item: { ...item(), source: null } },
    { ...said({ key: 1 }), item: { ...item(), kind: "bogus" } },
    { ...said({ key: 1 }), undoUntil: "tomorrow" },
  ];
  for (const entry of wrong) {
    const storage = fakeStorage();
    storage.map.set(KEY, JSON.stringify({ said: [entry], conversationId: "c-1", offWords: null }));
    const store = createChatStore(storage);
    assertFresh(store, "c-1");
  }
});

test("a kept note with a valid item, undo time and answer restores unchanged", () => {
  const storage = fakeStorage();
  const first = createChatStore(storage);
  const kept = { ...said({ key: 4, state: "kept", item: item(), undoUntil: 123456 }), undoUntil: 123456 };
  const answered = {
    ...said({ key: 5, text: "why?" }),
    answer: { text: "because", sources: [answerSource()], used: [1], writing: false, error: null },
  };
  first.set((s) => ({ ...s, said: [kept, answered], offWords: "paused" }));

  const second = createChatStore(storage);
  assert.equal(second.get().offWords, "paused");
  assert.deepEqual(second.get().said, [kept, answered]);
});

test("text with quotes, newlines, emoji and non-English letters survives save and reopen exactly", () => {
  const storage = fakeStorage();
  const first = createChatStore(storage);
  const text = 'He said "yes" and \'it\\\'s fine\'\nEnglish, 日本語, العربية, Привет, emoji 🙏🏽👩‍💻';
  const answerText = '«maybe» — "no" 🙂 回答 "quoted"';
  first.set((s) => ({
    ...s,
    said: [{
      ...said({ key: 1, text }),
      answer: { text: answerText, sources: [], used: [], writing: false, error: null },
    }],
  }));

  const second = createChatStore(storage);
  assert.equal(second.get().said[0].text, text);
  assert.equal(second.get().said[0].answer?.text, answerText);
});

test("repeated set calls save the latest snapshot each time and notify subscribers", () => {
  const storage = fakeStorage();
  const store = createChatStore(storage);
  let calls = 0;
  const off = store.subscribe(() => { calls += 1; });

  for (let i = 1; i <= 5; i += 1) {
    store.set((s) => ({
      ...s,
      offWords: `pass ${i}`,
      said: [...s.said, said({ key: i, text: `word ${i}` })],
    }));
  }
  off();

  assert.equal(calls, 5);
  assert.equal(store.get().said.length, 5);
  assert.equal(store.get().offWords, "pass 5");
  const parsed = JSON.parse(storage.map.get(KEY) ?? "null");
  assert.equal(parsed.said[4].text, "word 5");
  assert.equal(parsed.offWords, "pass 5");

  const reopened = createChatStore(storage);
  assert.equal(reopened.get().said.length, 5);
  assert.equal(reopened.get().said[4].text, "word 5");
});

test("repeated unsubscribe calls leave only the active listener", () => {
  const store = createChatStore(fakeStorage());
  let firstCalls = 0;
  let secondCalls = 0;
  const offFirst = store.subscribe(() => { firstCalls += 1; });
  const offSecond = store.subscribe(() => { secondCalls += 1; });

  offFirst();
  offFirst();
  store.set((s) => ({ ...s, said: [said({ key: 1 })] }));
  assert.equal(firstCalls, 0);
  assert.equal(secondCalls, 1);

  offSecond();
  offSecond();
  store.set((s) => ({ ...s, said: [said({ key: 2 })] }));
  assert.equal(secondCalls, 1);
});

test("a storage that throws on get or set never breaks chat", () => {
  const readBroken = {
    getItem(): string | null { throw new Error("blocked"); },
    setItem(): void {},
  };
  const fromReadBroken = createChatStore(readBroken);
  assertFresh(fromReadBroken);
  assert.doesNotThrow(() => {
    fromReadBroken.set((s) => ({ ...s, said: [said({ key: 1, text: "still here" })] }));
  });
  assert.equal(fromReadBroken.get().said[0].text, "still here");

  const writeBroken = {
    getItem(): string | null { return null; },
    setItem(): void { throw new Error("storage full"); },
  };
  const fromWriteBroken = createChatStore(writeBroken);
  assert.doesNotThrow(() => {
    fromWriteBroken.set((s) => ({ ...s, said: [said({ key: 2, text: "not lost yet" })] }));
  });
  assert.equal(fromWriteBroken.get().said[0].text, "not lost yet");
});

test("a full storage keeps a very long answer in memory without throwing", () => {
  const storage = fakeStorage({ quota: 500 });
  const store = createChatStore(storage);
  const longText = "answer ".repeat(40000);

  assert.doesNotThrow(() => {
    store.set((s) => ({
      ...s,
      said: [{
        ...said({ key: 1, text: "why?" }),
        answer: { text: longText, sources: [], used: [], writing: false, error: null },
      }],
    }));
  });
  assert.equal(store.get().said[0].answer?.text, longText);
});

test("a turn with a very long answer survives save and reopen whole", () => {
  const storage = fakeStorage();
  const first = createChatStore(storage);
  const longText = "a".repeat(300000) + " 🙏 回答";
  first.set((s) => ({
    ...s,
    said: [{
      ...said({ key: 1, text: "why?" }),
      answer: { text: longText, sources: [], used: [], writing: false, error: null },
    }],
  }));

  const second = createChatStore(storage);
  assert.equal(second.get().said[0].answer?.text, longText);
  assert.equal(second.get().said[0].answer?.text.length, longText.length);
});

test("two stores over one storage stay separate in memory and the last save wins on reopen", () => {
  const storage = fakeStorage();
  const first = createChatStore(storage);
  const second = createChatStore(storage);

  first.set((s) => ({ ...s, said: [said({ key: 1, text: "from first" })] }));
  assert.equal(first.get().said[0].text, "from first");
  assert.deepEqual(second.get().said, []);

  second.set((s) => ({ ...s, said: [said({ key: 1, text: "from second" })] }));
  assert.equal(first.get().said[0].text, "from first");

  const third = createChatStore(storage);
  assert.equal(third.get().conversationId, second.get().conversationId);
  assert.equal(third.get().said[0].text, "from second");
  const parsed = JSON.parse(storage.map.get(KEY) ?? "null");
  assert.equal(parsed.said[0].text, "from second");
});

test("signing out while an answer is arriving aborts it and clears the conversation", async () => {
  chatStore.clear();
  chatStore.set((s) => ({
    ...s,
    said: [{
      ...said({ key: 1, text: "why?" }),
      answer: { text: "half", sources: [], used: [], writing: true, error: null },
    }],
  }));
  const control = new AbortController();
  chatStore.controls.set(1, control);
  let aborted = false;
  control.signal.addEventListener("abort", () => { aborted = true; });
  const before = chatStore.get().conversationId;

  useFetch((async () => jsonResponse({ signedIn: false }, 200)) as typeof fetch);
  try {
    await api.signOut();
  } finally {
    restoreFetch();
  }

  assert.equal(aborted, true);
  assert.equal(chatStore.controls.size, 0);
  assert.deepEqual(chatStore.get().said, []);
  assert.notEqual(chatStore.get().conversationId, before);
});

test("a new conversation aborts a running answer and clears memory and storage", () => {
  const storage = fakeStorage();
  const store = createChatStore(storage);
  store.set((s) => ({
    ...s,
    offWords: "paused",
    said: [{
      ...said({ key: 1, text: "why?" }),
      answer: { text: "half", sources: [], used: [], writing: true, error: null },
    }],
  }));
  const control = new AbortController();
  let aborted = false;
  control.signal.addEventListener("abort", () => { aborted = true; });
  store.controls.set(1, control);
  const before = store.get().conversationId;

  store.newConversation();
  assert.equal(aborted, true);
  assert.equal(store.controls.size, 0);
  assert.deepEqual(store.get().said, []);
  assert.equal(store.get().offWords, "paused");
  assert.notEqual(store.get().conversationId, before);

  const reopened = createChatStore(storage);
  assert.deepEqual(reopened.get().said, []);
  assert.equal(reopened.get().offWords, "paused");
  assert.equal(reopened.get().conversationId, store.get().conversationId);
});

test("a restored sending note becomes failed and a writing answer keeps its text with a cut-off error", () => {
  const storage = fakeStorage();
  const first = createChatStore(storage);
  first.set((s) => ({
    ...s,
    offWords: "off",
    said: [
      said({ key: 1, text: "keep me", state: "sending" }),
      {
        ...said({ key: 2, text: "why?", state: "kept" }),
        answer: { text: "half", sources: [answerSource()], used: [1], writing: true, error: null },
      },
    ],
  }));

  const second = createChatStore(storage);
  assert.equal(second.get().conversationId, first.get().conversationId);
  assert.equal(second.get().offWords, "off");
  assert.equal(second.get().said[0].state, "failed");
  assert.equal(second.get().said[0].text, "keep me");
  assert.equal(second.get().said[1].answer?.writing, false);
  assert.equal(second.get().said[1].answer?.error, "This answer was cut off when the app closed. Try again.");
  assert.equal(second.get().said[1].answer?.text, "half");
  assert.deepEqual(second.get().said[1].answer?.sources, [answerSource()]);
  assert.deepEqual(second.get().said[1].answer?.used, [1]);
});

test("a set updater that throws leaves the conversation, subscribers and storage unchanged", () => {
  const storage = fakeStorage();
  const store = createChatStore(storage);
  store.set((s) => ({ ...s, said: [said({ key: 1, text: "before" })] }));
  const before = store.get();
  const beforeRaw = storage.map.get(KEY);
  let calls = 0;
  store.subscribe(() => { calls += 1; });

  assert.throws(() => {
    store.set(() => { throw new Error("boom"); });
  }, /boom/);
  assert.equal(store.get(), before);
  assert.equal(calls, 0);
  assert.equal(storage.map.get(KEY), beforeRaw);
});

// Fault fixed: a throwing subscriber used to skip later subscribers and the save.
test("a throwing subscriber does not stop the next subscriber or the save", () => {
  const storage = fakeStorage();
  const store = createChatStore(storage);
  let good = 0;
  store.subscribe(() => { throw new Error("boom"); });
  store.subscribe(() => { good += 1; });

  assert.doesNotThrow(() => {
    store.set((s) => ({ ...s, said: [said({ key: 1, text: "saved" })] }));
  });
  assert.equal(good, 1);
  const parsed = JSON.parse(storage.map.get(KEY) ?? "null");
  assert.equal(parsed.said[0].text, "saved");
});
