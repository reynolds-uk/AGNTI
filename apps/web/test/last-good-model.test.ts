import test from "node:test";
import assert from "node:assert/strict";
import {
  CONFIDENTIAL_ITEM_TEXT,
  LAST_GOOD_KEY,
  LAST_GOOD_MAX_CHARS,
  createLastGoodStore,
  decodeLastGood,
  encodeLastGood,
  isLastGoodKey,
  isOfflineFailure,
  lastGoodKey,
  putLastGood,
  scrubLastGoodData,
  staleWords,
} from "../src/last-good-model.ts";
import { clearLastGood, keepLastGood, lastGood, readLastGood } from "../src/last-good.ts";
import { signedOut } from "../src/signed-out.ts";
import { api } from "../src/api.ts";

const realFetch = globalThis.fetch;

function fakeStorage(options: {
  failGet?: boolean;
  failSet?: boolean;
  failRemove?: boolean;
} = {}) {
  const map = new Map<string, string>();
  return {
    map,
    getItem(key: string): string | null {
      if (options.failGet) throw new Error("blocked");
      return map.get(key) ?? null;
    },
    setItem(key: string, value: string): void {
      if (options.failSet) throw new Error("full");
      map.set(key, value);
    },
    removeItem(key: string): void {
      if (options.failRemove) throw new Error("blocked");
      map.delete(key);
    },
  };
}

test("a kept answer is read back by the same store and by a new store over the same storage", () => {
  const storage = fakeStorage();
  const first = createLastGoodStore(storage, { now: () => 1_000 });
  const kept = first.keep("today", {
    approvals: [],
    jobs: [],
    today: { commitments: [], stuck: [] },
    activity: [],
  });
  assert.ok(kept);
  assert.equal(kept?.savedAt, 1_000);
  assert.deepEqual(first.read("today")?.data, kept?.data);

  const project = first.keep("project:7", { project: { id: 7, name: "Kitchen" } });
  const item = first.keep("item:12", { item: { id: 12, text: "The floor is oak." } });
  assert.ok(project);
  assert.ok(item);

  const reopened = createLastGoodStore(storage);
  assert.deepEqual(reopened.read("today")?.data, kept?.data);
  assert.equal(reopened.read("project:7")?.savedAt, 1_000);
  assert.equal((reopened.read("item:12")?.data as { item: { text: string } }).item.text, "The floor is oak.");
});

test("only read-only screen keys are kept, never a sign-in answer or a changing route", () => {
  assert.equal(lastGoodKey("today"), "today");
  assert.equal(lastGoodKey("work"), "work");
  assert.equal(lastGoodKey("projects"), "projects");
  assert.equal(lastGoodKey("project", 7), "project:7");
  assert.equal(lastGoodKey("item", "12"), "item:12");
  assert.equal(lastGoodKey("item", 0), null);
  assert.equal(lastGoodKey("project", -3), null);
  assert.equal(lastGoodKey("session"), null);
  assert.equal(lastGoodKey("POST /api/records"), null);
  assert.equal(isLastGoodKey("today"), true);
  assert.equal(isLastGoodKey("project:7"), true);
  assert.equal(isLastGoodKey("sign-in"), false);
  assert.equal(isLastGoodKey("POST /api/records"), false);

  const store = createLastGoodStore(fakeStorage());
  assert.equal(store.keep("session", { signedIn: true }), null);
  assert.equal(store.keep("POST /api/records", { text: "no" }), null);
  assert.equal(store.keep("item:0", { text: "no" }), null);
  assert.equal(store.read("session"), null);
  assert.deepEqual(store.snapshot(), {});
});

test("a value over the size limit is refused and old answers leave when room is needed", () => {
  const storage = fakeStorage();
  const store = createLastGoodStore(storage, { now: () => 5_000 });
  const small = store.keep("today", { note: "small" });
  assert.ok(small);
  const tooBig = store.keep("work", { text: "x".repeat(LAST_GOOD_MAX_CHARS) });
  assert.equal(tooBig, null);
  assert.deepEqual(store.read("today")?.data, { note: "small" });
  assert.ok((storage.map.get(LAST_GOOD_KEY) ?? "").length <= LAST_GOOD_MAX_CHARS);

  const tiny = createLastGoodStore(fakeStorage(), { now: () => 2_000, maxChars: 220 });
  assert.ok(tiny.keep("today", { v: "a".repeat(60) }, 1_000));
  assert.ok(tiny.keep("work", { v: "b".repeat(60) }, 1_100));
  assert.ok(tiny.keep("projects", { v: "c".repeat(60) }, 1_200));
  assert.equal(tiny.read("today"), null);
  assert.equal(tiny.read("work"), null);
  assert.ok(tiny.read("projects"));
  assert.ok((encodeLastGood(tiny.snapshot()) ?? "").length <= 220);
  assert.ok(decodeLastGood(encodeLastGood(tiny.snapshot())).projects);

  const book = putLastGood({}, "today", { v: "a".repeat(60) }, 1_000, 220);
  const trimmed = putLastGood(book, "work", { v: "b".repeat(60) }, 1_100, 220);
  assert.equal(trimmed.today, undefined);
  assert.ok(trimmed.work);
});

test("blocked storage, bad JSON and wrong shapes never throw", () => {
  const broken = createLastGoodStore(fakeStorage({ failGet: true, failSet: true, failRemove: true }));
  assert.doesNotThrow(() => {
    assert.equal(broken.read("today"), null);
    assert.ok(broken.keep("today", { note: "in memory" }));
    assert.deepEqual(broken.read("today")?.data, { note: "in memory" });
    broken.clear();
    assert.equal(broken.read("today"), null);
  });

  const storage = fakeStorage();
  storage.map.set(LAST_GOOD_KEY, "{not json");
  assert.deepEqual(decodeLastGood("{not json"), {});
  const reopened = createLastGoodStore(storage);
  assert.equal(reopened.read("today"), null);
  assert.ok(reopened.keep("today", { note: "fresh" }));
  assert.deepEqual(decodeLastGood(storage.map.get(LAST_GOOD_KEY)).today?.data, { note: "fresh" });

  const wrong = JSON.stringify({
    version: 1,
    entries: {
      session: { key: "session", savedAt: 1, data: { signedIn: true } },
      "item:0": { key: "item:0", savedAt: 1, data: { text: "no" } },
      today: { key: "today", savedAt: "yesterday", data: { note: "no" } },
      work: { key: "projects", savedAt: 1, data: { note: "wrong key" } },
    },
  });
  assert.deepEqual(decodeLastGood(wrong), {});
});

test("a confidential item's text and passage are never kept, while public text stays", () => {
  const storage = fakeStorage();
  const store = createLastGoodStore(storage, { now: () => 3_000 });
  const confidentialText = "The roof quote is private and should not leave.";
  const confidentialPassage = "A private passage from the call.";
  const input = {
    item: {
      id: 7,
      kind: "note",
      text: confidentialText,
      origin: "said",
      passage: confidentialPassage,
      importedAt: "2026-12-20T10:00:00.000Z",
      confidential: true,
      source: { title: "Call with the joiner", locator: null, kind: "conversation" },
    },
  };
  const kept = store.keep("item:7", input);
  assert.ok(kept);
  const stored = kept?.data as { item: { text: string; passage: string | null } };
  assert.equal(stored.item.text, CONFIDENTIAL_ITEM_TEXT);
  assert.equal(stored.item.passage, null);
  assert.equal((input.item.text), confidentialText, "the live answer is not changed");
  const raw = storage.map.get(LAST_GOOD_KEY) ?? "";
  assert.equal(raw.includes(confidentialText), false);
  assert.equal(raw.includes(confidentialPassage), false);

  const publicText = "The floor is oak.";
  store.keep("project:3", {
    recent: [
      { id: 8, kind: "note", text: publicText, importedAt: "2026-12-20T10:00:00.000Z", source: { title: "Said in AGNTI" } },
      { id: 9, kind: "note", text: confidentialText, confidential: true, importedAt: "2026-12-20T10:00:00.000Z", source: { title: "Said in AGNTI" } },
    ],
  });
  const recent = (store.read("project:3")?.data as { recent: Array<{ id: number; text: string }> }).recent;
  assert.equal(recent[0]?.text, publicText);
  assert.equal(recent[1]?.text, CONFIDENTIAL_ITEM_TEXT);
  assert.deepEqual(
    (scrubLastGoodData({ items: [{ text: confidentialText, confidential: true }] }) as { items: Array<{ text: string }> }).items[0]?.text,
    CONFIDENTIAL_ITEM_TEXT,
  );
  assert.equal((storage.map.get(LAST_GOOD_KEY) ?? "").includes(confidentialText), false);
});

test("the stale line puts the kept time through dates.ts in plain words", () => {
  const at = new Date(2026, 11, 25, 14, 20, 0).getTime();
  assert.equal(staleWords(at), "As of 14:20. You are offline.");
  assert.equal(staleWords(new Date(at)), "As of 14:20. You are offline.");
  assert.equal(staleWords(Number.NaN), "You are offline.");
  assert.equal(staleWords("not a date"), "You are offline.");
  assert.doesNotMatch(staleWords(at), /!/);
});

test("offline and unreachable failures are told apart from server refusals", () => {
  assert.equal(isOfflineFailure(new Error("You're offline. Try again when you're back online.")), true);
  assert.equal(isOfflineFailure(new Error("Can't reach AGNTI. Check you're on your private network and try again.")), true);
  assert.equal(isOfflineFailure(new Error("The Record machine took too long to answer. Try again.")), true);
  assert.equal(isOfflineFailure(new TypeError("Failed to fetch")), true);
  assert.equal(isOfflineFailure("NetworkError when attempting to fetch resource."), true);
  assert.equal(isOfflineFailure(new Error("Something went wrong on the Record machine. Try again.")), false);
  assert.equal(isOfflineFailure(new Error("That was too large to send.")), false);
  assert.equal(isOfflineFailure(null), false);
  assert.equal(isOfflineFailure(null, false), true);
});

test("signing out clears every kept answer", () => {
  lastGood.clear();
  try {
    assert.ok(keepLastGood("today", { note: "before sign out" }));
    assert.ok(keepLastGood("item", { item: { id: 1, text: "note" } }, 1));
    assert.ok(readLastGood("today"));
    assert.ok(readLastGood("item", 1));

    signedOut();

    assert.equal(readLastGood("today"), null);
    assert.equal(readLastGood("item", 1), null);
    assert.deepEqual(lastGood.snapshot(), {});
  } finally {
    clearLastGood();
  }
});

test("api.signOut and a 401 both clear the kept answers", async () => {
  lastGood.clear();
  const ok = (async () => new Response(JSON.stringify({ signedIn: false }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  })) as typeof fetch;
  globalThis.fetch = ok;
  try {
    assert.ok(keepLastGood("projects", { projects: [] }));
    await api.signOut();
    assert.equal(readLastGood("projects"), null);

    assert.ok(keepLastGood("work", { rows: [], waiting: [], filter: "running" }));
    globalThis.fetch = (async () => new Response(JSON.stringify({ error: "sign in first" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    })) as typeof fetch;
    await assert.rejects(api.projects());
    assert.equal(readLastGood("work"), null);
  } finally {
    globalThis.fetch = realFetch;
    clearLastGood();
  }
});
