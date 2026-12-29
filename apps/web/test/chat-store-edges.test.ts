import { test } from "node:test";
import assert from "node:assert/strict";
import { createChatStore } from "../src/chat-store.ts";
import type { Said } from "../src/chat-store.ts";

const KEY = "agnti.chat.v1";
const CUT_OFF = "This answer was cut off when the app closed. Try again.";

function fakeStorage() {
  const map = new Map<string, string>();
  const state = { failRead: false, failWrite: false };
  return {
    map,
    state,
    getItem(key: string): string | null {
      if (state.failRead) throw new Error("storage refused");
      return map.get(key) ?? null;
    },
    setItem(key: string, value: string): void {
      if (state.failWrite) throw new Error("storage full");
      map.set(key, value);
    },
  };
}

function storageWith(value: unknown): ReturnType<typeof fakeStorage> {
  const storage = fakeStorage();
  storage.map.set(KEY, JSON.stringify(value));
  return storage;
}

function said(overrides: Partial<Said> & Pick<Said, "key">): Said {
  return { text: "a note", kind: "note", state: "kept", ...overrides };
}

function plainSource(overrides: Record<string, unknown> = {}): Record<string, unknown> {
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

function plainAnswer(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    text: "an answer",
    sources: [plainSource()],
    used: [1],
    writing: false,
    error: null,
    ...overrides,
  };
}

function plainItem(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 5,
    kind: "decision",
    text: "the roof",
    origin: "said",
    passage: null,
    importedAt: "2026-12-19T10:00:00.000Z",
    retractedAt: null,
    source: { title: "Said in AGNTI", locator: null, kind: "conversation" },
    ...overrides,
  };
}

function assertFresh(store: ReturnType<typeof createChatStore>, oldId?: string): void {
  assert.deepEqual(store.get().said, []);
  assert.equal(store.get().offWords, null);
  assert.match(store.get().conversationId, /^[A-Za-z0-9-]{1,64}$/);
  if (oldId !== undefined) assert.notEqual(store.get().conversationId, oldId);
}

function stored(entry: unknown, conversationId = "turn-shape"): ReturnType<typeof fakeStorage> {
  return storageWith({ said: [entry], conversationId, offWords: null });
}

test("a store with no storage starts empty and keeps turns in memory for the session", () => {
  const store = createChatStore(null);
  assertFresh(store);
  assert.equal(store.nextKey(), 1);

  store.set((s) => ({ ...s, said: [said({ key: 1, text: "only in memory" })] }));
  assert.equal(store.get().said.length, 1);
  assert.equal(store.get().said[0].text, "only in memory");

  store.clear();
  assertFresh(store);
});

test("empty storage starts a fresh conversation and writes nothing until a turn is added", () => {
  const storage = fakeStorage();
  const store = createChatStore(storage);
  assertFresh(store);
  assert.equal(storage.map.size, 0);

  store.set((s) => ({ ...s, said: [said({ key: 1 })] }));
  assert.equal(storage.map.size, 1);
  const parsed = JSON.parse(storage.map.get(KEY) ?? "null");
  assert.equal(parsed.said.length, 1);
});

test("a stored conversation with no turns keeps its id and off words", () => {
  const storage = storageWith({ said: [], conversationId: "empty-but-known", offWords: "paused" });
  const store = createChatStore(storage);
  assert.equal(store.get().conversationId, "empty-but-known");
  assert.equal(store.get().offWords, "paused");
  assert.deepEqual(store.get().said, []);
  assert.equal(store.nextKey(), 1);
});

test("the largest allowed conversation id of 64 is restored and one more letter starts fresh", () => {
  const maxId = "a".repeat(64);
  const storage = storageWith({
    said: [said({ key: 1, text: "kept" })],
    conversationId: maxId,
    offWords: null,
  });
  const store = createChatStore(storage);
  assert.equal(store.get().conversationId, maxId);
  assert.equal(store.get().said[0].text, "kept");
  assert.equal(store.nextKey(), 2);

  const tooLong = "b".repeat(65);
  const over = storageWith({
    said: [said({ key: 1, text: "lost" })],
    conversationId: tooLong,
    offWords: null,
  });
  assertFresh(createChatStore(over), tooLong);
});

test("a conversation of exactly 260 turns restores in order and one more drops the oldest", () => {
  const full = Array.from({ length: 260 }, (_, i) => said({ key: i + 1, text: `turn ${i + 1}` }));
  const storeFull = createChatStore(storageWith({
    said: full,
    conversationId: "full",
    offWords: null,
  }));
  assert.equal(storeFull.get().said.length, 260);
  assert.deepEqual(storeFull.get().said.map((s) => s.key), full.map((s) => s.key));
  assert.equal(storeFull.get().said[0].text, "turn 1");
  assert.equal(storeFull.get().said[259].text, "turn 260");

  const over = Array.from({ length: 261 }, (_, i) => said({ key: i + 1, text: `turn ${i + 1}` }));
  const storeOver = createChatStore(storageWith({
    said: over,
    conversationId: "over",
    offWords: null,
  }));
  assert.equal(storeOver.get().said.length, 260);
  assert.equal(storeOver.get().said[0].key, 2);
  assert.equal(storeOver.get().said[0].text, "turn 2");
  assert.equal(storeOver.get().said[259].key, 261);
  assert.equal(storeOver.get().said[259].text, "turn 261");

  const liveStorage = fakeStorage();
  const live = createChatStore(liveStorage);
  live.set((s) => ({ ...s, said: full }));
  live.set((s) => ({ ...s, said: [...s.said, said({ key: 261, text: "turn 261" })] }));
  assert.equal(live.get().said.length, 260);
  assert.equal(live.get().said[0].key, 2);
  assert.equal(live.get().said[259].key, 261);
  const saved = JSON.parse(liveStorage.map.get(KEY) ?? "null");
  assert.equal(saved.said.length, 260);
  assert.equal(saved.said[0].key, 2);
});

test("five hundred kept turns are trimmed to the newest 260 when restored", () => {
  const many = Array.from({ length: 500 }, (_, i) => said({ key: i + 1, text: `turn ${i + 1}` }));
  const storage = storageWith({
    said: many,
    conversationId: "many-turns",
    offWords: "paused",
  });
  const store = createChatStore(storage);
  assert.equal(store.get().conversationId, "many-turns");
  assert.equal(store.get().offWords, "paused");
  assert.equal(store.get().said.length, 260);
  assert.equal(store.get().said[0].key, 241);
  assert.equal(store.get().said[0].text, "turn 241");
  assert.equal(store.get().said[259].key, 500);
  assert.equal(store.get().said[259].text, "turn 500");
  assert.equal(store.nextKey(), 501);
});

test("storage holding blank text, bad JSON or a non-conversation value starts fresh", () => {
  const raws = ["", "   ", "\n\t", "not json", "{", "null", "true", "42", '"words"', "[]", "[1]", '{"messages":[]}'];
  for (const raw of raws) {
    const storage = fakeStorage();
    storage.map.set(KEY, raw);
    assertFresh(createChatStore(storage));
  }
});

test("a stored snapshot missing a required top-level field starts fresh", () => {
  const base = { said: [said({ key: 1, text: "lost" })], conversationId: "missing-field", offWords: null };
  for (const field of ["said", "conversationId", "offWords"]) {
    const value: Record<string, unknown> = { ...base };
    delete value[field];
    assertFresh(createChatStore(storageWith(value)), "missing-field");
  }
  assertFresh(createChatStore(storageWith({})));
});

test("wrong top-level types and shapes in storage start a fresh conversation", () => {
  const wrong: unknown[] = [
    null,
    [],
    7,
    "words",
    true,
    { said: "not a list", conversationId: "c-1", offWords: null },
    { said: {}, conversationId: "c-1", offWords: null },
    { said: [], conversationId: 7, offWords: null },
    { said: [], conversationId: [], offWords: null },
    { said: [], conversationId: "c-1", offWords: 4 },
    { said: [], conversationId: "c-1", offWords: {} },
    { said: [], conversationId: "", offWords: null },
    { said: [], conversationId: "has space", offWords: null },
    { said: [], conversationId: "under_score", offWords: null },
    { said: [], conversationId: "x".repeat(65), offWords: null },
  ];
  for (const value of wrong) {
    assertFresh(createChatStore(storageWith(value)), "c-1");
  }
});

test("a kept turn missing a required field starts a fresh conversation", () => {
  const base: Record<string, unknown> = { key: 1, text: "held", kind: "note", state: "kept" };
  for (const field of ["key", "text", "kind", "state"]) {
    const turn: Record<string, unknown> = { ...base };
    delete turn[field];
    assertFresh(createChatStore(stored(turn)), "turn-shape");
  }
});

test("a kept turn with a wrong field type starts a fresh conversation", () => {
  const base: Record<string, unknown> = { key: 1, text: "held", kind: "note", state: "kept" };
  const cases: Record<string, unknown>[] = [
    { ...base, key: "1" },
    { ...base, key: null },
    { ...base, key: true },
    { ...base, key: [] },
    { ...base, text: 5 },
    { ...base, text: null },
    { ...base, text: [] },
    { ...base, kind: "bogus" },
    { ...base, kind: "toString" },
    { ...base, kind: "constructor" },
    { ...base, kind: "__proto__" },
    { ...base, kind: null },
    { ...base, kind: 1 },
    { ...base, state: "writing" },
    { ...base, state: "toString" },
    { ...base, state: "hasOwnProperty" },
    { ...base, state: "__proto__" },
    { ...base, state: null },
    { ...base, state: 1 },
  ];
  for (const turn of cases) {
    assertFresh(createChatStore(stored(turn)), "turn-shape");
  }
});

test("a kept entry of the wrong shape among the newest 260 starts fresh", () => {
  const valid = Array.from({ length: 260 }, (_, i) => said({ key: i + 1, text: `turn ${i + 1}` }));
  const wrongEntries: unknown[] = [
    null,
    "words",
    [],
    {},
    { ...said({ key: 261, text: "new" }), answer: { text: "only half an answer" } },
    { ...said({ key: 261, text: "new" }), item: "not an item" },
    { ...said({ key: 261, text: "new" }), undoUntil: "later" },
  ];
  for (const bad of wrongEntries) {
    const storage = storageWith({
      said: [...valid, bad],
      conversationId: "newest-shape",
      offWords: null,
    });
    assertFresh(createChatStore(storage), "newest-shape");
  }
});

test("a stored answer missing a field starts a fresh conversation", () => {
  const base = plainAnswer();
  for (const field of ["text", "sources", "used", "writing", "error"]) {
    const answer: Record<string, unknown> = { ...base };
    delete answer[field];
    const entry = { ...said({ key: 1, text: "why?" }), answer };
    assertFresh(createChatStore(stored(entry, "answer-shape")), "answer-shape");
  }
});

test("a stored answer with a wrong field or source type starts a fresh conversation", () => {
  const goodSource = plainSource();
  const wrongAnswers: Record<string, unknown>[] = [
    { ...plainAnswer(), text: 5 },
    { ...plainAnswer(), sources: "not a list" },
    { ...plainAnswer(), sources: [null] },
    { ...plainAnswer(), sources: ["source"] },
    { ...plainAnswer(), used: ["1"] },
    { ...plainAnswer(), used: [null] },
    { ...plainAnswer(), used: {} },
    { ...plainAnswer(), writing: "yes" },
    { ...plainAnswer(), error: 5 },
  ];
  const wrongSources: Record<string, unknown>[] = [
    { ...goodSource, n: "1" },
    { ...goodSource, id: "7" },
    { ...goodSource, kind: 5 },
    { ...goodSource, text: 5 },
    { ...goodSource, origin: "toString" },
    { ...goodSource, origin: "made up" },
    { ...goodSource, source: null },
    { ...goodSource, source: "conversation" },
    { ...goodSource, source: { title: 5, locator: null, kind: "conversation" } },
    { ...goodSource, source: { title: "T", locator: 5, kind: "conversation" } },
    { ...goodSource, source: { title: "T", locator: null, kind: 5 } },
    { ...goodSource, passage: 5 },
    { ...goodSource, at: 5 },
  ];
  for (const source of wrongSources) wrongAnswers.push(plainAnswer({ sources: [source] }));
  for (const answer of wrongAnswers) {
    const entry = { ...said({ key: 1, text: "why?" }), answer };
    assertFresh(createChatStore(stored(entry, "answer-shape")), "answer-shape");
  }
});

test("a stored answer source or its reference missing a field starts fresh", () => {
  const base = plainSource();
  for (const field of ["n", "id", "kind", "text", "origin", "source", "passage", "at"]) {
    const source: Record<string, unknown> = { ...base };
    delete source[field];
    const entry = { ...said({ key: 1, text: "why?" }), answer: plainAnswer({ sources: [source] }) };
    assertFresh(createChatStore(stored(entry, "answer-shape")), "answer-shape");
  }
  for (const field of ["title", "locator", "kind"]) {
    const ref: Record<string, unknown> = { ...(base.source as Record<string, unknown>) };
    delete ref[field];
    const source = { ...base, source: ref };
    const entry = { ...said({ key: 1, text: "why?" }), answer: plainAnswer({ sources: [source] }) };
    assertFresh(createChatStore(stored(entry, "answer-shape")), "answer-shape");
  }
});

test("a stored kept item or undo time with a wrong shape starts a fresh conversation", () => {
  const baseItem = plainItem();
  for (const field of ["id", "kind", "text", "origin", "passage", "importedAt", "retractedAt", "source"]) {
    const item: Record<string, unknown> = { ...baseItem };
    delete item[field];
    const entry = { ...said({ key: 1 }), item };
    assertFresh(createChatStore(stored(entry, "item-shape")), "item-shape");
  }
  const wrongItems: unknown[] = [
    null,
    "item",
    [],
    { ...baseItem, id: "5" },
    { ...baseItem, kind: "toString" },
    { ...baseItem, kind: "bogus" },
    { ...baseItem, text: 5 },
    { ...baseItem, origin: "made up" },
    { ...baseItem, passage: 5 },
    { ...baseItem, importedAt: 5 },
    { ...baseItem, retractedAt: 5 },
    { ...baseItem, source: null },
    { ...baseItem, source: { title: 5, locator: null, kind: "conversation" } },
    { ...baseItem, source: { title: "T", locator: 5, kind: "conversation" } },
    { ...baseItem, source: { title: "T", locator: null, kind: 5 } },
  ];
  for (const item of wrongItems) {
    const entry = { ...said({ key: 1 }), item };
    assertFresh(createChatStore(stored(entry, "item-shape")), "item-shape");
  }
  for (const undoUntil of ["later", null, true, [], {}]) {
    const entry = { ...said({ key: 1 }), undoUntil };
    assertFresh(createChatStore(stored(entry, "item-shape")), "item-shape");
  }
});

test("a kept note with a valid item, undo time and answer restores unchanged", () => {
  const kept = { ...said({ key: 4, state: "kept" }), item: plainItem(), undoUntil: 123456 };
  const answered = { ...said({ key: 5, text: "why?" }), answer: plainAnswer() };
  const storage = storageWith({
    said: [kept, answered],
    conversationId: "valid-nested",
    offWords: "paused",
  });
  const store = createChatStore(storage);
  assert.equal(store.get().conversationId, "valid-nested");
  assert.equal(store.get().offWords, "paused");
  assert.deepEqual(store.get().said, [kept, answered]);
  assert.equal(store.nextKey(), 6);
});

test("text with quotes, backslashes, emoji and non-English letters survives save and reopen", () => {
  const storage = fakeStorage();
  const first = createChatStore(storage);
  const text = 'He said "yes" and \'no\' \\ line one\nline two\t日本語 العربية Привет emoji 🙏🏽👩‍💻';
  const answerText = '«maybe» — "quoted" 🙂 回答 "yes"';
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

test("names such as toString and __proto__ as keys or values do not break saving or restoring", () => {
  const entry = {
    key: 1,
    text: "toString",
    kind: "note",
    state: "kept",
    toString: "not a function",
    ["__proto__"]: { polluted: true },
  };
  const payload = {
    said: [entry],
    conversationId: "toString",
    offWords: "__proto__",
    ["__proto__"]: { polluted: true },
  };
  const storage = storageWith(payload);
  const store = createChatStore(storage);
  assert.equal(store.get().conversationId, "toString");
  assert.equal(store.get().offWords, "__proto__");
  assert.equal(store.get().said.length, 1);
  assert.equal(store.get().said[0].text, "toString");
  assert.equal(({} as Record<string, unknown>).polluted, undefined);
  assert.equal(([] as unknown as Record<string, unknown>).polluted, undefined);

  store.set((s) => ({ ...s, said: [...s.said, said({ key: 2, text: "__proto__" })] }));
  const reopened = createChatStore(storage);
  assert.equal(reopened.get().said.length, 2);
  assert.equal(reopened.get().said[1].text, "__proto__");

  for (const kind of ["toString", "__proto__", "constructor"]) {
    assertFresh(createChatStore(stored({ key: 1, text: "x", kind, state: "kept" }, "proto-names")), "proto-names");
  }
  for (const state of ["toString", "__proto__", "hasOwnProperty"]) {
    assertFresh(createChatStore(stored({ key: 1, text: "x", kind: "note", state }, "proto-names")), "proto-names");
  }
});

test("repeated reads and repeated opens of unchanged storage give the same conversation", () => {
  const storage = fakeStorage();
  const first = createChatStore(storage);
  first.set((s) => ({ ...s, said: [said({ key: 3, text: "kept" })], offWords: "paused" }));
  const snapshot = first.get();
  assert.equal(first.get(), snapshot);
  assert.equal(first.get(), snapshot);

  const a = createChatStore(storage);
  const b = createChatStore(storage);
  assert.equal(a.get(), a.get());
  assert.equal(b.get(), b.get());
  assert.deepEqual(a.get(), b.get());
  assert.equal(a.get().conversationId, first.get().conversationId);
});

test("repeated nextKey calls give distinct keys above the kept turns", () => {
  const fresh = createChatStore(null);
  assert.deepEqual([fresh.nextKey(), fresh.nextKey(), fresh.nextKey()], [1, 2, 3]);

  const storage = fakeStorage();
  const store = createChatStore(storage);
  store.set((s) => ({ ...s, said: [said({ key: 10, text: "tenth" })] }));
  const eleven = store.nextKey();
  assert.equal(eleven, 11);
  store.set((s) => ({ ...s, said: [...s.said, said({ key: eleven, text: "eleventh" })] }));
  const twelve = store.nextKey();
  assert.equal(twelve, 12);
  store.set((s) => ({ ...s, said: [...s.said, said({ key: twelve, text: "twelfth" })] }));
  const reopened = createChatStore(storage);
  assert.equal(reopened.nextKey(), 13);
});

// Fault: a restored key at the safe integer limit used to make nextKey repeat the same unsafe number.
test("the largest safe stored key still lets nextKey give fresh keys that collide with nothing", () => {
  const max = Number.MAX_SAFE_INTEGER;
  const storage = storageWith({
    said: [said({ key: 1, text: "first" }), said({ key: max, text: "last" })],
    conversationId: "safe-limit",
    offWords: null,
  });
  const store = createChatStore(storage);
  assert.equal(store.get().said[1].key, max);

  const first = store.nextKey();
  const second = store.nextKey();
  assert.ok(Number.isSafeInteger(first));
  assert.ok(Number.isSafeInteger(second));
  assert.notEqual(first, second);
  assert.notEqual(first, max);
  assert.notEqual(second, max);
  assert.ok(!store.get().said.some((s) => s.key === first || s.key === second));
  assert.equal(first, 2);
  assert.equal(second, 3);
});

// Fault: stored keys that were zero, negative, fractional or outside the safe integers used to be restored whole.
test("a stored key that is not a positive safe whole number starts a fresh conversation", () => {
  for (const key of [0, -1, 1.5, 1e308, Number.MAX_SAFE_INTEGER + 1]) {
    const storage = storageWith({
      said: [said({ key, text: "lost" })],
      conversationId: "bad-key",
      offWords: null,
    });
    assertFresh(createChatStore(storage), "bad-key");
  }
});

test("a turn that was still streaming when the person left comes back as failed with a cut-off answer", () => {
  const storage = fakeStorage();
  const first = createChatStore(storage);
  first.set((s) => ({
    ...s,
    offWords: "paused",
    said: [
      said({ key: 1, text: "still sending", state: "sending" }),
      {
        ...said({ key: 2, text: "why?" }),
        answer: { text: "half an answer", sources: [], used: [], writing: true, error: null },
      },
    ],
  }));

  const second = createChatStore(storage);
  assert.equal(second.get().conversationId, first.get().conversationId);
  assert.equal(second.get().offWords, "paused");
  assert.equal(second.get().said[0].state, "failed");
  assert.equal(second.get().said[0].text, "still sending");
  assert.equal(second.get().said[1].answer?.text, "half an answer");
  assert.equal(second.get().said[1].answer?.writing, false);
  assert.equal(second.get().said[1].answer?.error, CUT_OFF);
});

test("clearing the conversation empties the turns, gives a new id and aborts a running answer", () => {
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
  const before = store.get().conversationId;
  const control = new AbortController();
  let aborted = false;
  control.signal.addEventListener("abort", () => { aborted = true; });
  store.controls.set(1, control);

  store.clear();
  assert.equal(aborted, true);
  assert.equal(store.controls.size, 0);
  assert.deepEqual(store.get().said, []);
  assert.equal(store.get().offWords, "paused");
  assert.notEqual(store.get().conversationId, before);

  const afterFirst = store.get().conversationId;
  store.clear();
  assert.deepEqual(store.get().said, []);
  assert.notEqual(store.get().conversationId, afterFirst);

  const reopened = createChatStore(storage);
  assert.deepEqual(reopened.get().said, []);
  assert.equal(reopened.get().conversationId, store.get().conversationId);
});

test("two tabs writing at once stay separate in memory and the last save wins on reopen", () => {
  const storage = fakeStorage();
  const tabA = createChatStore(storage);
  const tabB = createChatStore(storage);

  tabA.set((s) => ({ ...s, said: [...s.said, said({ key: 1, text: "A first" })] }));
  tabB.set((s) => ({
    ...s,
    said: [...s.said, said({ key: 1, text: "B first" })],
    offWords: "B paused",
  }));
  tabA.set((s) => ({ ...s, said: [...s.said, said({ key: 2, text: "A second" })] }));

  assert.deepEqual(tabA.get().said.map((s) => s.text), ["A first", "A second"]);
  assert.equal(tabA.get().offWords, null);
  assert.deepEqual(tabB.get().said.map((s) => s.text), ["B first"]);
  assert.equal(tabB.get().offWords, "B paused");

  const afterA = createChatStore(storage);
  assert.equal(afterA.get().conversationId, tabA.get().conversationId);
  assert.deepEqual(afterA.get().said.map((s) => s.text), ["A first", "A second"]);

  tabB.set((s) => ({ ...s, said: [...s.said, said({ key: 2, text: "B second" })] }));
  const afterB = createChatStore(storage);
  assert.equal(afterB.get().conversationId, tabB.get().conversationId);
  assert.deepEqual(afterB.get().said.map((s) => s.text), ["B first", "B second"]);
  assert.equal(afterB.get().offWords, "B paused");
});

test("a storage that refuses to be read starts fresh and a storage that refuses writes keeps turns in memory", () => {
  const readBroken = {
    getItem(): string | null { throw new Error("blocked read"); },
    setItem(): void {},
  };
  const fromUnreadable = createChatStore(readBroken);
  assertFresh(fromUnreadable);
  assert.doesNotThrow(() => {
    fromUnreadable.set((s) => ({ ...s, said: [said({ key: 1, text: "still in memory" })] }));
  });
  assert.equal(fromUnreadable.get().said[0].text, "still in memory");

  const storage = fakeStorage();
  storage.state.failWrite = true;
  const store = createChatStore(storage);
  assert.doesNotThrow(() => {
    store.set((s) => ({ ...s, said: [said({ key: 1, text: "not saved" })] }));
  });
  assert.equal(store.get().said[0].text, "not saved");
  assert.equal(storage.map.size, 0);
  assertFresh(createChatStore(storage));
});

test("a full storage keeps earlier saves and a later save writes the whole conversation", () => {
  const storage = fakeStorage();
  const store = createChatStore(storage);
  store.set((s) => ({ ...s, said: [said({ key: 1, text: "turn one" })] }));
  const savedOnce = storage.map.get(KEY);

  storage.state.failWrite = true;
  assert.doesNotThrow(() => {
    store.set((s) => ({ ...s, said: [...s.said, said({ key: 2, text: "turn two" })] }));
  });
  assert.equal(store.get().said.length, 2);
  assert.equal(storage.map.get(KEY), savedOnce);
  assert.equal(createChatStore(storage).get().said.length, 1);

  storage.state.failWrite = false;
  store.set((s) => ({ ...s, offWords: "back again" }));
  const reopened = createChatStore(storage);
  assert.equal(reopened.get().said.length, 2);
  assert.equal(reopened.get().said[1].text, "turn two");
  assert.equal(reopened.get().offWords, "back again");
});

test("a subscriber that throws does not stop the next subscriber or the save", () => {
  const storage = fakeStorage();
  const store = createChatStore(storage);
  let good = 0;
  store.subscribe(() => { throw new Error("boom"); });
  store.subscribe(() => { good += 1; });
  assert.doesNotThrow(() => {
    store.set((s) => ({ ...s, said: [said({ key: 1, text: "saved anyway" })] }));
  });
  assert.equal(good, 1);
  const parsed = JSON.parse(storage.map.get(KEY) ?? "null");
  assert.equal(parsed.said[0].text, "saved anyway");
});

test("a set updater that throws leaves memory, subscribers and storage unchanged", () => {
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

test("a snapshot that cannot be serialised still updates memory without throwing", () => {
  const storage = fakeStorage();
  const store = createChatStore(storage);
  let calls = 0;
  store.subscribe(() => { calls += 1; });
  const loop: Record<string, unknown> = {};
  loop.self = loop;
  const entry = { ...said({ key: 1, text: "still here" }), extra: loop } as unknown as Said;

  assert.doesNotThrow(() => {
    store.set((s) => ({ ...s, said: [entry] }));
  });
  assert.equal(calls, 1);
  assert.equal(store.get().said[0].text, "still here");
  assert.equal(storage.map.size, 0);
});
