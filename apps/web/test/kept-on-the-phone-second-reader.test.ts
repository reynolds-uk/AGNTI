import test from "node:test";
import assert from "node:assert/strict";
import { signedOut } from "../src/signed-out.ts";
import {
  CONFIDENTIAL_ITEM_TEXT,
  LAST_GOOD_KEY,
  LAST_GOOD_MAX_CHARS,
  createLastGoodStore,
  decodeLastGood,
  encodeLastGood,
} from "../src/last-good-model.ts";
import { createChatStore } from "../src/chat-store.ts";
import { readDeviceItem, writeDeviceItem } from "../src/device-store.ts";
import { createRecentSearchStore, recentSearchStore } from "../src/search-filters-model.ts";
import { createSearchStore, searchStore } from "../src/search-model.ts";
import { api } from "../src/api.ts";
import {
  clearCaptureDraft,
  loadCaptureDraft,
  saveCaptureDraft,
  saveLastProject,
} from "../src/capture-model.ts";
import { forgetWords } from "../src/typed-words.ts";

const savedGlobals = new Map<string, PropertyDescriptor | undefined>();

function setGlobal(name: string, value: unknown): void {
  if (!savedGlobals.has(name)) {
    savedGlobals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
  }
  Object.defineProperty(globalThis, name, {
    value,
    configurable: true,
    writable: true,
  });
}

function restoreGlobals(): void {
  for (const [name, descriptor] of savedGlobals) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
  savedGlobals.clear();
}

function memoryStorage(options: {
  failRead?: boolean;
  failWrite?: boolean;
  failRemove?: boolean;
} = {}) {
  const items = new Map<string, string>();
  return {
    items,
    getItem(key: string): string | null {
      if (options.failRead) throw new Error("storage read refused");
      return items.get(key) ?? null;
    },
    setItem(key: string, value: string): void {
      if (options.failWrite) throw new Error("storage full");
      items.set(key, value);
    },
    removeItem(key: string): void {
      if (options.failRemove) throw new Error("storage remove refused");
      items.delete(key);
    },
  };
}

function noteTurn(key: number, text: string) {
  return { key, text, kind: "note" as const, state: "kept" as const };
}

test("last-good writes only its own versioned key and clearing leaves other device choices", () => {
  const storage = memoryStorage();
  storage.items.set("agnti.theme", "dark");
  const store = createLastGoodStore(storage, { now: () => 1_000 });

  assert.ok(store.keep("today", { note: "first" }));
  assert.ok(store.keep("item:4", { item: { id: 4, text: "public words" } }));

  assert.deepEqual([...storage.items.keys()].sort(), ["agnti.last-good.v1", "agnti.theme"]);
  const saved = JSON.parse(storage.items.get(LAST_GOOD_KEY) ?? "null");
  assert.equal(saved.version, 1);
  assert.ok(saved.entries.today);
  assert.ok(saved.entries["item:4"]);

  store.clear();
  assert.equal(storage.items.has(LAST_GOOD_KEY), false);
  assert.equal(storage.items.get("agnti.theme"), "dark");
  assert.deepEqual(store.snapshot(), {});
});

test("last-good ignores an older version, a wrong shape and a 5 MB value without throwing", () => {
  const older = JSON.stringify({
    version: 0,
    entries: { today: { key: "today", savedAt: 1, data: { note: "older" } } },
  });
  const future = JSON.stringify({
    version: 2,
    entries: { today: { key: "today", savedAt: 1, data: { note: "future" } } },
  });
  const huge = "x".repeat(5_000_000);
  const oneHugeEntry = JSON.stringify({
    version: 1,
    entries: { today: { key: "today", savedAt: 1, data: { text: "y".repeat(5_000_000) } } },
  });
  const values = [
    older,
    future,
    "[]",
    "null",
    huge,
    JSON.stringify(huge),
    JSON.stringify({ version: 1, entries: [] }),
    JSON.stringify({ version: 1, entries: { today: { key: "today", savedAt: 1 } } }),
    JSON.stringify({ version: 1, entries: { today: { key: "today", savedAt: null, data: {} } } }),
    oneHugeEntry,
  ];
  for (const raw of values) {
    assert.doesNotThrow(() => assert.deepEqual(decodeLastGood(raw), {}), raw.slice(0, 24));
  }

  const storage = memoryStorage();
  storage.items.set(LAST_GOOD_KEY, huge);
  const store = createLastGoodStore(storage);
  assert.equal(store.read("today"), null);
  assert.ok(store.keep("today", { note: "fresh" }));
  assert.deepEqual(store.read("today")?.data, { note: "fresh" });
  assert.ok((storage.items.get(LAST_GOOD_KEY) ?? "").length <= LAST_GOOD_MAX_CHARS);
});

test("last-good replaces every confidential item's words, title and passage and leaves the live reply alone", () => {
  const hiddenWords = "The roof quote is private and should not leave.";
  const hiddenTitle = "Private title about the roof quote";
  const hiddenPassage = "A private passage from the call.";
  const input = {
    title: hiddenTitle,
    item: {
      id: 7,
      kind: "note",
      text: hiddenWords,
      title: hiddenTitle,
      passage: hiddenPassage,
      confidential: true,
      source: { title: "Call with the joiner", locator: null, kind: "conversation" },
    },
    recent: [
      { id: 8, kind: "note", text: "The floor is oak." },
      { id: 9, kind: "note", text: hiddenWords, title: hiddenTitle, passage: hiddenPassage, confidential: true },
    ],
  };
  const storage = memoryStorage();
  const store = createLastGoodStore(storage, { now: () => 2_000 });
  const kept = store.keep("item:7", input);
  assert.ok(kept);

  const raw = storage.items.get(LAST_GOOD_KEY) ?? "";
  assert.equal(raw.includes("private and should not leave"), false);
  assert.equal(raw.includes("Private title"), false);
  assert.equal(raw.includes("private passage"), false);
  assert.equal(raw.includes("The floor is oak."), true);
  const stored = kept?.data as { item: { text: string; title: string; passage: string | null } };
  assert.equal(stored.item.text, CONFIDENTIAL_ITEM_TEXT);
  assert.equal(stored.item.title, CONFIDENTIAL_ITEM_TEXT);
  assert.equal(stored.item.passage, null);
  assert.equal(input.item.text, hiddenWords);
  assert.equal(input.item.title, hiddenTitle);
  assert.equal(input.recent[1]?.text, hiddenWords);
});

test("chat-store writes only its own key and a 5 MB wrong value opens as a fresh conversation", () => {
  const storage = memoryStorage();
  const store = createChatStore(storage);
  assert.equal(storage.items.size, 0);

  store.set((s) => ({ ...s, said: [noteTurn(1, "answer words")] }));
  assert.deepEqual([...storage.items.keys()], ["agnti.chat.v1"]);
  const saved = JSON.parse(storage.items.get("agnti.chat.v1") ?? "null");
  assert.equal(saved.said[0].text, "answer words");

  const huge = memoryStorage();
  huge.items.set("agnti.chat.v1", JSON.stringify({
    said: "x".repeat(5_000_000),
    conversationId: "c-1",
    offWords: null,
  }));
  assert.doesNotThrow(() => {
    const reopened = createChatStore(huge);
    assert.deepEqual(reopened.get().said, []);
  });

  store.newConversation();
  assert.equal((storage.items.get("agnti.chat.v1") ?? "").includes("answer words"), false);
});

test("device-store reads and writes one key and a blocked or full store never throws", () => {
  const storage = memoryStorage();
  writeDeviceItem("agnti.first-day.v1", "hidden", storage);
  assert.equal(readDeviceItem("agnti.first-day.v1", storage), "hidden");
  assert.deepEqual([...storage.items.keys()], ["agnti.first-day.v1"]);

  const blocked = memoryStorage({ failRead: true, failWrite: true });
  assert.equal(readDeviceItem("agnti.first-day.v1", blocked), null);
  assert.doesNotThrow(() => writeDeviceItem("agnti.first-day.v1", "hidden", blocked));
  assert.equal(readDeviceItem("agnti.first-day.v1", null), null);
  assert.doesNotThrow(() => writeDeviceItem("agnti.first-day.v1", "hidden", null));
});

test("reading and clearing kept values never sends anything over the network", () => {
  const realFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (async () => {
    calls += 1;
    throw new Error("network not allowed");
  }) as typeof fetch;
  try {
    const storage = memoryStorage();
    const good = createLastGoodStore(storage, { now: () => 1_000 });
    good.keep("today", { note: "kept" });
    good.read("today");
    good.clear();

    const chat = createChatStore(storage);
    chat.set((s) => ({ ...s, said: [noteTurn(1, "question")] }));
    chat.get();
    chat.newConversation();

    const recent = createRecentSearchStore(storage);
    recent.add("kitchen");
    recent.read();
    recent.clear();

    const search = createSearchStore(storage);
    search.save("kitchen", []);
    search.read();
    search.clear();

    saveCaptureDraft({
      text: "Ring the joiner",
      kind: "note",
      projectId: null,
      projectName: "",
      due: "",
    }, storage);
    loadCaptureDraft(storage);
    clearCaptureDraft(storage);

    writeDeviceItem("agnti.first-day.v1", "hidden", storage);
    readDeviceItem("agnti.first-day.v1", storage);

    assert.equal(calls, 0);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("a full or refused storage leaves every local store working in memory without throwing", () => {
  const blockedWrite = memoryStorage({ failWrite: true });
  const blockedRead = memoryStorage({ failRead: true });

  const good = createLastGoodStore(blockedWrite, { now: () => 1_000 });
  assert.doesNotThrow(() => assert.ok(good.keep("today", { note: "in memory" })));
  assert.deepEqual(good.read("today")?.data, { note: "in memory" });
  assert.equal(blockedWrite.items.size, 0);
  assert.equal(createLastGoodStore(blockedRead).read("today"), null);

  const chat = createChatStore(blockedWrite);
  assert.doesNotThrow(() => chat.set((s) => ({ ...s, said: [noteTurn(1, "still here")] })));
  assert.equal(chat.get().said[0]?.text, "still here");

  const recent = createRecentSearchStore(blockedWrite);
  assert.doesNotThrow(() => assert.deepEqual(recent.add("kitchen"), ["kitchen"]));
  assert.doesNotThrow(() => recent.read());

  const search = createSearchStore(blockedWrite);
  assert.doesNotThrow(() => search.save("kitchen", []));
  assert.equal(search.read(), null);

  const capture = memoryStorage({ failWrite: true, failRemove: true });
  assert.doesNotThrow(() => saveCaptureDraft({
    text: "draft",
    kind: "note",
    projectId: null,
    projectName: "",
    due: "",
  }, capture));
  assert.doesNotThrow(() => clearCaptureDraft(capture));
  const blockedDraft = memoryStorage({ failRead: true });
  assert.equal(loadCaptureDraft(blockedDraft).text, "");
});

test("last-good scrubs cycles and refuses unserialisable or negative-time answers without losing what it already kept", () => {
  const storage = memoryStorage();
  const store = createLastGoodStore(storage, { now: () => 1_000 });
  assert.ok(store.keep("today", { note: "safe" }));

  const loop: Record<string, unknown> = {};
  loop.self = loop;
  const keptLoop = store.keep("work", loop);
  assert.ok(keptLoop);
  assert.deepEqual(keptLoop?.data, { self: null });
  assert.equal(store.keep("projects", { value: 1n }), null);
  assert.equal(store.keep("work", { note: "earlier" }, -5), null);

  assert.deepEqual(store.read("today")?.data, { note: "safe" });
  assert.deepEqual(store.read("work")?.data, { self: null });
  assert.equal(store.read("projects"), null);
  const saved = decodeLastGood(storage.items.get(LAST_GOOD_KEY));
  assert.equal(encodeLastGood(saved)?.includes("safe"), true);
});

test("being signed out clears the last-good key written by a browser store", async () => {
  const storage = memoryStorage();
  setGlobal("localStorage", storage);
  try {
    const mod = await import("../src/last-good.ts?signedout-clear=1");
    assert.ok(mod.keepLastGood("today", { note: "kept before sign out" }));
    assert.ok(storage.items.has(LAST_GOOD_KEY));
    assert.match(storage.items.get(LAST_GOOD_KEY) ?? "", /kept before sign out/);

    signedOut();

    assert.equal(storage.items.has(LAST_GOOD_KEY), false);
    assert.equal(mod.readLastGood("today"), null);
  } finally {
    restoreGlobals();
  }
});

// Fault: chat-store writes a confidential item's words into localStorage and restores them unchanged.
test("a confidential item's words are never written into the chat store", () => {
  const storage = memoryStorage();
  const store = createChatStore(storage);
  const hiddenWords = "The roof quote is private and should not leave.";
  const hiddenPassage = "A private passage from the call.";
  const item = {
    id: 5,
    kind: "decision",
    text: hiddenWords,
    origin: "said",
    passage: hiddenPassage,
    importedAt: "2026-12-20T10:00:00.000Z",
    retractedAt: null,
    source: { title: "Said in AGNTI", locator: null, kind: "conversation" },
    confidential: true,
  };
  store.set((s) => ({ ...s, said: [{ ...noteTurn(1, "what did I decide?"), item }] }));

  const raw = storage.items.get("agnti.chat.v1") ?? "";
  assert.equal(raw.includes(hiddenWords), false);
  assert.equal(raw.includes(hiddenPassage), false);
  const reopened = createChatStore(storage);
  assert.equal((reopened.get().said[0]?.item?.text ?? "").includes(hiddenWords), false);
});

// Fault: search-filters-model never subscribes to signed-out, so recent searches stay in localStorage after a sign-out.
test("signing out clears the recent searches kept on the device", async () => {
  const storage = memoryStorage();
  setGlobal("window", {});
  setGlobal("localStorage", storage);
  try {
    const mod = await import("../src/search-filters-model.ts?signedout-recent=1");
    assert.deepEqual(mod.recentSearchStore.add("kitchen quote"), ["kitchen quote"]);
    assert.ok(storage.items.has("agnti.search.recent.v1"));

    signedOut();

    assert.equal(storage.items.has("agnti.search.recent.v1"), false);
    assert.deepEqual(mod.recentSearchStore.read(), []);
  } finally {
    restoreGlobals();
  }
});

// Fault: search-model never subscribes to signed-out, so the last search and its hits stay in sessionStorage after a sign-out.
test("signing out clears the last search and its hits kept in the session", async () => {
  const storage = memoryStorage();
  setGlobal("window", {});
  setGlobal("sessionStorage", storage);
  try {
    const mod = await import("../src/search-model.ts?signedout-search=1");
    const hit = {
      match: "exact",
      item: {
        id: 1,
        kind: "note",
        text: "The roof quote is oak.",
        importedAt: "2026-12-20T10:00:00.000Z",
        origin: "said",
        passage: null,
        retractedAt: null,
        source: { title: "Said in AGNTI", locator: null, kind: "conversation" },
      },
    };
    mod.searchStore.save("roof quote", [hit]);
    assert.match(storage.items.get("agnti.search.v1") ?? "", /roof quote/);

    signedOut();

    assert.equal(storage.items.has("agnti.search.v1"), false);
    assert.equal(mod.searchStore.read(), null);
  } finally {
    restoreGlobals();
  }
});

// Fault: capture-model never subscribes to signed-out, so the draft note stays in localStorage after a sign-out.
test("signing out clears the draft note kept on the device", async () => {
  const storage = memoryStorage();
  setGlobal("localStorage", storage);
  try {
    const mod = await import("../src/capture-model.ts?signedout-draft=1");
    mod.saveCaptureDraft({
      text: "Ring the joiner about the private worktop",
      kind: "note",
      projectId: null,
      projectName: "",
      due: "",
    });
    assert.ok(storage.items.has("agnti.capture.draft"));

    signedOut();

    assert.equal(storage.items.has("agnti.capture.draft"), false);
    // The page that is open still has it, for when the session was ended on another device. A new page has nothing.
    assert.equal(mod.loadCaptureDraft().text, "Ring the joiner about the private worktop");
    forgetWords();
    assert.equal(mod.loadCaptureDraft().text, "");
  } finally {
    restoreGlobals();
  }
});

// Fault: chat-store clear saves an empty conversation instead of removing the key, so a refused write leaves the old chat words in localStorage.
test("clearing the chat with a full storage removes the old conversation words from the device", () => {
  const options = { failWrite: false };
  const storage = memoryStorage(options);
  const store = createChatStore(storage);
  store.set((s) => ({ ...s, said: [noteTurn(1, "private chat answer")] }));
  assert.match(storage.items.get("agnti.chat.v1") ?? "", /private chat answer/);

  options.failWrite = true;
  assert.doesNotThrow(() => store.clear());

  assert.equal((storage.items.get("agnti.chat.v1") ?? "").includes("private chat answer"), false);
  const reopened = createChatStore(storage);
  assert.equal(reopened.get().said.some((turn) => turn.text.includes("private chat answer")), false);
});

// Fault: decodeLastGood checks each entry's size but not the whole stored book, so a 5 MB book of valid entries is restored.
test("a stored last-good book of many valid entries over the size limit is ignored", () => {
  const entries: Record<string, unknown> = {};
  for (let i = 1; i <= 30; i += 1) {
    entries[`item:${i}`] = {
      key: `item:${i}`,
      savedAt: i,
      data: { item: { id: i, text: "a".repeat(180_000) } },
    };
  }
  const raw = JSON.stringify({ version: 1, entries });
  assert.ok(raw.length > 5_000_000);
  assert.deepEqual(decodeLastGood(raw), {});
});

// Fault: the Sign out button ends the session without the signed-out signal, so only the stores it names itself were cleared.
test("the Sign out button clears the searches, the draft note and the last project too", async () => {
  const storage = memoryStorage();
  setGlobal("localStorage", storage);
  const realFetch = globalThis.fetch;
  const cleared: string[] = [];
  const clearSearch = searchStore.clear;
  const clearRecent = recentSearchStore.clear;
  searchStore.clear = () => { cleared.push("last search"); };
  recentSearchStore.clear = () => { cleared.push("recent searches"); };
  try {
    saveCaptureDraft({ text: "Ring the joiner", kind: "note", projectId: null, projectName: "", due: "" });
    saveLastProject({ id: 3, name: "Kitchen refit" });
    storage.items.set("agnti.theme", "dark");
    globalThis.fetch = (async () => new Response(JSON.stringify({ signedIn: false }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    })) as typeof fetch;

    await api.signOut();

    assert.deepEqual(cleared, ["last search", "recent searches"]);
    assert.deepEqual([...storage.items.keys()], ["agnti.theme"]);
  } finally {
    globalThis.fetch = realFetch;
    searchStore.clear = clearSearch;
    recentSearchStore.clear = clearRecent;
    restoreGlobals();
  }
});

// Fault: an answer written from a confidential item was kept in the browser with that item's words.
test("a turn with a confidential source is left out of the chat store and stays on the screen", () => {
  const storage = memoryStorage();
  const store = createChatStore(storage);
  const hiddenWords = "The roof quote is private and should not leave.";
  const source = {
    n: 1,
    id: 5,
    kind: "decision",
    text: hiddenWords,
    origin: "said" as const,
    passage: null,
    source: { title: "Said in AGNTI", locator: null, kind: "conversation" },
    at: "2026-12-20T10:00:00.000Z",
    confidential: true,
  };
  const answer = { text: hiddenWords, sources: [source], used: [1], writing: false, error: null };
  store.set((s) => ({ ...s, said: [noteTurn(1, "public question"), { ...noteTurn(2, "what did I decide?"), answer }] }));

  assert.equal(store.get().said.length, 2);
  assert.equal((storage.items.get("agnti.chat.v1") ?? "").includes(hiddenWords), false);
  assert.deepEqual(createChatStore(storage).get().said.map((turn) => turn.text), ["public question"]);

  // Words an older version left behind are dropped, and taken off the device, as the store opens.
  storage.items.set("agnti.chat.v1", JSON.stringify(store.get()));
  assert.ok((storage.items.get("agnti.chat.v1") ?? "").includes(hiddenWords));
  assert.deepEqual(createChatStore(storage).get().said.map((turn) => turn.text), ["public question"]);
  assert.equal((storage.items.get("agnti.chat.v1") ?? "").includes(hiddenWords), false);
});
