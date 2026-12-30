import { test } from "node:test";
import assert from "node:assert/strict";
import {
  SEARCH_EMPTY_BODY,
  SEARCH_EMPTY_TITLE,
  SEARCH_ERROR_TITLE,
  SEARCH_QUERY_MAX,
  createSearchStore,
  foundWords,
  initialSearchState,
  kindWords,
  markWords,
  resultView,
  searchReducer,
  searchStore,
  searchView,
} from "../src/search-model.ts";
import type { LastSearch, SearchAction, SearchState } from "../src/search-model.ts";
import type { Hit, Item, Kind } from "../src/api.ts";

function item(overrides: Partial<Item> = {}): Item {
  return {
    id: 1,
    kind: "note",
    text: "The roof budget is two thousand pounds.",
    origin: "said",
    passage: null,
    importedAt: new Date(2026, 11, 15, 14, 32).toISOString(),
    retractedAt: null,
    source: { title: "Said in AGNTI", locator: null, kind: "conversation" },
    ...overrides,
  };
}

function hit(overrides: Partial<Item> = {}): Hit {
  return { item: item(overrides), match: "exact" };
}

function fakeStorage(entries = new Map<string, string>()) {
  return {
    entries,
    getItem(key: string) { return entries.get(key) ?? null; },
    setItem(key: string, value: string) { entries.set(key, value); },
    removeItem(key: string) { entries.delete(key); },
  };
}

function restoreGlobal(name: string, descriptor: PropertyDescriptor | undefined): void {
  if (descriptor) Object.defineProperty(globalThis, name, descriptor);
  else delete (globalThis as Record<string, unknown>)[name];
}

test("an empty query starts idle with no results and no error", () => {
  const state = initialSearchState();
  assert.deepEqual(state, { query: "", hits: null, loading: false, error: null });
  assert.deepEqual(searchView(state), { kind: "idle" });
});

test("a query of only spaces is kept exactly as typed", () => {
  const state = searchReducer(initialSearchState(), { type: "query", value: "   " });
  assert.equal(state.query, "   ");
  assert.deepEqual(searchView(state), { kind: "idle" });
});

test("a one-letter query is kept and can lead to one found note", () => {
  let state = searchReducer(initialSearchState(), { type: "query", value: "a" });
  assert.equal(state.query, "a");
  state = searchReducer(state, { type: "start" });
  state = searchReducer(state, { type: "found", hits: [hit({ id: 9, text: "a" })] });
  const view = searchView(state);
  assert.equal(view.kind, "found");
  if (view.kind !== "found") return;
  assert.equal(view.count, "1 result");
  assert.equal(view.results.length, 1);
  assert.equal(view.results[0].text, "a");
});

test("a query of exactly two hundred letters is kept whole", () => {
  const long = "a".repeat(SEARCH_QUERY_MAX);
  const state = searchReducer(initialSearchState(), { type: "query", value: long });
  assert.equal(state.query, long);
  assert.equal([...state.query].length, SEARCH_QUERY_MAX);
});

// Fault: the query action let more than the 200 characters the search address accepts through; it now keeps only the first 200.
test("one letter past two hundred is cut to two hundred", () => {
  const query = "b".repeat(SEARCH_QUERY_MAX + 1);
  const state = searchReducer(initialSearchState(), { type: "query", value: query });
  assert.equal(state.query, "b".repeat(SEARCH_QUERY_MAX));
});

// Fault: the query action counted emoji as two characters and kept half a pair past the limit; it now keeps 200 whole characters.
test("two hundred emoji count as two hundred characters and the next is dropped", () => {
  const emoji = "😀".repeat(SEARCH_QUERY_MAX);
  assert.equal(searchReducer(initialSearchState(), { type: "query", value: emoji }).query, emoji);
  assert.equal(
    searchReducer(initialSearchState(), { type: "query", value: `${emoji}😀` }).query,
    emoji,
  );
});

test("a query action with a non-string value leaves the state unchanged", () => {
  const state = initialSearchState();
  for (const value of [42, null, undefined, {}, ["roof"]]) {
    const next = searchReducer(state, { type: "query", value } as unknown as SearchAction);
    assert.equal(next, state);
  }
});

// Fault: kindWords looked names like toString up on the object prototype and returned a function instead of Note.
test("unknown kinds and inherited object names fall back to Note", () => {
  for (const kind of ["mystery", "toString", "constructor", "__proto__", "hasOwnProperty", null, 7]) {
    assert.equal(kindWords(kind as unknown as Kind), "Note", String(kind));
  }
});

test("the found count handles zero, one, fractions, negatives and non-finite values", () => {
  assert.equal(foundWords(0), "0 results");
  assert.equal(foundWords(1), "1 result");
  assert.equal(foundWords(2.9), "2 results");
  assert.equal(foundWords(-5), "0 results");
  assert.equal(foundWords(NaN), "0 results");
  assert.equal(foundWords(Infinity), "0 results");
  assert.equal(foundWords(-Infinity), "0 results");
});

test("the found count treats non-number values as zero", () => {
  for (const bad of ["3", null, undefined, {}, [], 3n]) {
    assert.equal(foundWords(bad as unknown as number), "0 results", String(bad));
  }
});

test("a result keeps quotes, emoji and non-English letters in its words and source", () => {
  const text = '  He said "the roof" — café 🏠 日本語  ';
  const sourceTitle = 'Réunion 🌍 — "notes"';
  const view = resultView(hit({
    text,
    source: { title: sourceTitle, locator: null, kind: "conversation" },
  }));
  assert.equal(view.text, text);
  assert.equal(view.sourceTitle, sourceTitle);
});

test("the same result call twice gives equal views and leaves the hit unchanged", () => {
  const input = hit({ id: 4, kind: "fact", text: 'Café "roof" 🚀' });
  const copy = structuredClone(input);
  const first = resultView(input);
  const second = resultView(input);
  assert.deepEqual(first, second);
  assert.deepEqual(input, copy);
});

test("the same search state viewed twice gives equal views", () => {
  const state = searchReducer(initialSearchState(), {
    type: "found",
    hits: [hit({ id: 1 }), hit({ id: 2 })],
  });
  assert.deepEqual(searchView(state), searchView(state));
});

test("no results shows the empty state with the Chat hint", () => {
  const state = searchReducer(initialSearchState(), { type: "found", hits: [] });
  const view = searchView(state);
  assert.deepEqual(view, {
    kind: "empty",
    title: SEARCH_EMPTY_TITLE,
    body: SEARCH_EMPTY_BODY,
  });
  if (view.kind !== "empty") return;
  assert.match(view.body, /Chat/);
});

test("one result shows a singular count and its card details", () => {
  const only = hit({
    id: 12,
    kind: "commitment",
    text: "Call the roofer on Monday.",
    source: { title: "Roof conversation", locator: null, kind: "conversation" },
  });
  const state = searchReducer(initialSearchState(), { type: "found", hits: [only] });
  const view = searchView(state);
  assert.equal(view.kind, "found");
  if (view.kind !== "found") return;
  assert.equal(view.count, "1 result");
  assert.deepEqual(view.results, [resultView(only)]);
  assert.equal(view.results[0].kindWords, "Promise");
  assert.equal(view.results[0].sourceTitle, "Roof conversation");
});

test("two hundred results are all kept in order and counted as results", () => {
  const hits = Array.from({ length: 200 }, (_, index) => hit({ id: index + 1, text: `Note ${index + 1}` }));
  const state = searchReducer(initialSearchState(), { type: "found", hits });
  const view = searchView(state);
  assert.equal(view.kind, "found");
  if (view.kind !== "found") return;
  assert.equal(view.count, "200 results");
  assert.equal(view.results.length, 200);
  assert.equal(view.results[0].id, 1);
  assert.equal(view.results[199].id, 200);
  assert.deepEqual(view.results.map((result) => result.id), hits.map((entry) => entry.item.id));
});

// Fault: resultView read item.source.title and returned non-string text when a result had missing fields; missing text and source now become empty strings.
test("results with missing imported date, kind, text and source still render safely", () => {
  const raw = {
    item: { id: 5, kind: "mystery", text: undefined, importedAt: undefined, source: undefined },
  } as unknown as Hit;
  const view = resultView(raw);
  assert.equal(view.id, 5);
  assert.equal(view.kindWords, "Note");
  assert.equal(view.text, "");
  assert.equal(view.sourceTitle, "");
  assert.equal(view.saidAt, "not known");
});

test("empty text and source title are kept as empty strings", () => {
  const view = resultView(hit({
    text: "",
    source: { title: "", locator: null, kind: "conversation" },
  }));
  assert.equal(view.text, "");
  assert.equal(view.sourceTitle, "");
});

test("a null hit is refused with a TypeError", () => {
  assert.throws(() => resultView(null as unknown as Hit), TypeError);
});

test("loading takes priority over an error and stored results", () => {
  const state: SearchState = {
    query: "roof",
    hits: [hit()],
    loading: true,
    error: "The network is down.",
  };
  assert.deepEqual(searchView(state), { kind: "loading" });
});

test("an error is shown with its reason even when old results are present", () => {
  const state: SearchState = {
    query: "roof",
    hits: [hit()],
    loading: false,
    error: "The network is down.",
  };
  assert.deepEqual(searchView(state), {
    kind: "error",
    title: SEARCH_ERROR_TITLE,
    reason: "The network is down.",
  });
});

test("an empty error reason is still shown as an error", () => {
  let state = searchReducer(initialSearchState(), { type: "start" });
  state = searchReducer(state, { type: "failed", error: "" });
  assert.equal(state.loading, false);
  assert.equal(state.error, "");
  assert.deepEqual(searchView(state), {
    kind: "error",
    title: SEARCH_ERROR_TITLE,
    reason: "",
  });
});

test("a successful search clears an earlier error and loading flag", () => {
  let state = searchReducer(initialSearchState(), { type: "start" });
  state = searchReducer(state, { type: "failed", error: "The network is down." });
  state = searchReducer(state, { type: "found", hits: [] });
  assert.equal(state.loading, false);
  assert.equal(state.error, null);
  assert.equal(searchView(state).kind, "empty");
});

// Fault: an action with an unknown type made searchReducer return undefined instead of the unchanged state.
test("an unknown action type leaves the search state unchanged", () => {
  const state = initialSearchState();
  const unknown = { type: "waiting" } as unknown as SearchAction;
  assert.equal(searchReducer(state, unknown), state);
});

test("initial state can start from a restored empty result or missing fields", () => {
  assert.deepEqual(initialSearchState(null), {
    query: "",
    hits: null,
    loading: false,
    error: null,
  });
  const restored = initialSearchState({ query: "roof", hits: [] });
  assert.equal(restored.query, "roof");
  assert.deepEqual(restored.hits, []);
  const missing = initialSearchState({} as unknown as LastSearch);
  assert.equal(missing.query, "");
  assert.equal(missing.hits, null);
});

test("a saved search with quotes, emoji and non-English letters round-trips through storage", () => {
  const storage = fakeStorage();
  const store = createSearchStore(storage);
  const query = 'café "roof" 🏠 日本語';
  const hits = [hit({
    id: 3,
    text: 'He said "yes" 🚀',
    source: { title: "Réunion 🌍", locator: null, kind: "conversation" },
  })];
  store.save(query, hits);
  assert.deepEqual(createSearchStore(storage).read(), { query, hits });
});

// Fault: the search store restored a saved query longer than the 200 characters the search address accepts.
test("a saved query of exactly two hundred characters round-trips and one past it is refused", () => {
  const storage = fakeStorage();
  const store = createSearchStore(storage);
  const longest = "q".repeat(SEARCH_QUERY_MAX);
  const hits = [hit()];
  store.save(longest, hits);
  assert.deepEqual(store.read(), { query: longest, hits });
  store.save(`${longest}q`, hits);
  assert.equal(store.read(), null);
});

// Fault: the search store restored a result with an unknown kind instead of treating the saved search as unreadable.
test("a stored search with an unknown result kind is refused", () => {
  const storage = fakeStorage();
  const good = item();
  storage.setItem("agnti.search.v1", JSON.stringify({
    query: "roof",
    hits: [{ item: { ...good, kind: "mystery" }, match: "exact" }],
  }));
  assert.equal(createSearchStore(storage).read(), null);
});

test("a stored search with any wrong shape is ignored", () => {
  const good = item();
  const cases: unknown[] = [
    null,
    [],
    "text",
    7,
    { query: "roof", hits: "not a list" },
    { query: 7, hits: [] },
    { query: "roof", hits: [null] },
    { query: "roof", hits: [{}] },
    { query: "roof", hits: [{ item: null }] },
    { query: "roof", hits: [{ item: [] }] },
    { query: "roof", hits: [{ item: { ...good, id: "1" } }] },
    { query: "roof", hits: [{ item: { ...good, kind: 7 } }] },
    { query: "roof", hits: [{ item: { ...good, text: 7 } }] },
    { query: "roof", hits: [{ item: { ...good, importedAt: 7 } }] },
    { query: "roof", hits: [{ item: { ...good, source: null } }] },
    { query: "roof", hits: [{ item: { ...good, source: { title: 7 } } }] },
  ];
  for (const value of cases) {
    const storage = fakeStorage();
    storage.setItem("agnti.search.v1", JSON.stringify(value));
    assert.equal(createSearchStore(storage).read(), null, JSON.stringify(value));
  }
});

test("missing session storage never breaks read, save or clear", () => {
  const store = createSearchStore(null);
  assert.equal(store.read(), null);
  assert.doesNotThrow(() => store.save("roof", [hit()]));
  assert.doesNotThrow(() => store.clear());
  assert.equal(searchStore.read(), null);
});

test("storage read failures, invalid json and throwing writes are contained", () => {
  const throwingRead = {
    getItem(): string | null { throw new Error("blocked"); },
    setItem(): void {},
    removeItem(): void {},
  };
  assert.equal(createSearchStore(throwingRead).read(), null);

  const storage = fakeStorage();
  storage.setItem("agnti.search.v1", "{not json");
  assert.equal(createSearchStore(storage).read(), null);

  const throwingWrite = {
    getItem(): string | null { return null; },
    setItem(): void { throw new Error("full"); },
    removeItem(): void { throw new Error("blocked"); },
  };
  const store = createSearchStore(throwingWrite);
  assert.doesNotThrow(() => store.save("roof", [hit()]));
  assert.doesNotThrow(() => store.clear());

  const cyclic: Record<string, unknown> = {};
  cyclic.self = cyclic;
  const capture = createSearchStore(fakeStorage());
  assert.doesNotThrow(() => capture.save("roof", cyclic as unknown as Hit[]));
});

test("marking matches keeps punctuation, emoji and non-English letters and ignores wrong types", () => {
  const text = "Le café 🏠 has a roof and a roofline, with quotes.";
  const parts = markWords(text, "roof quote");
  assert.equal(parts.map((part) => part.text).join(""), text);
  assert.deepEqual(
    parts.filter((part) => part.match).map((part) => part.text),
    ["roof", "roofline", "quotes"],
  );
  assert.deepEqual(markWords("", "roof"), []);
  assert.deepEqual(markWords("Roof", "!!!"), [{ text: "Roof", match: false }]);
  assert.deepEqual(markWords("Roof", null as unknown as string), [{ text: "Roof", match: false }]);
  assert.deepEqual(markWords(null as unknown as string, "roof"), []);
});

test("a result with a wrong field has no date line or marked words", () => {
  const view = resultView({
    item: {
      id: 5,
      kind: "mystery",
      text: null,
      importedAt: "not a date",
      source: null,
    },
    match: "exact",
  } as unknown as Hit, new Date(2026, 11, 16, 12, 0));
  assert.equal(view.dateLine, "");
  assert.equal(view.quietLine, "");
  assert.deepEqual(view.textParts, []);
  assert.deepEqual(view.sourceParts, []);
  assert.equal(view.label, "Note");
});

test("a working browser session is used by the default store", async () => {
  const map = new Map<string, string>();
  const savedWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  const savedStorage = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
  try {
    Object.defineProperty(globalThis, "window", { value: {}, configurable: true });
    Object.defineProperty(globalThis, "sessionStorage", {
      value: {
        getItem(key: string) { return map.get(key) ?? null; },
        setItem(key: string, value: string) { map.set(key, value); },
        removeItem(key: string) { map.delete(key); },
      },
      configurable: true,
    });
    const mod = await import("../src/search-model.ts?browser=working");
    assert.equal(mod.searchStore.read(), null);
    mod.searchStore.save("roof", [hit()]);
    assert.deepEqual(mod.searchStore.read(), { query: "roof", hits: [hit()] });
    mod.searchStore.clear();
    assert.equal(mod.searchStore.read(), null);
  } finally {
    restoreGlobal("window", savedWindow);
    restoreGlobal("sessionStorage", savedStorage);
  }
});

test("a browser session that throws while checking leaves the default store empty", async () => {
  const savedWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  const savedStorage = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
  try {
    Object.defineProperty(globalThis, "window", { value: {}, configurable: true });
    Object.defineProperty(globalThis, "sessionStorage", {
      value: {
        getItem(): string | null { throw new Error("blocked"); },
        setItem(): void {},
        removeItem(): void {},
      },
      configurable: true,
    });
    const mod = await import("../src/search-model.ts?browser=throwing");
    assert.equal(mod.searchStore.read(), null);
    assert.doesNotThrow(() => mod.searchStore.save("roof", [hit()]));
    assert.doesNotThrow(() => mod.searchStore.clear());
  } finally {
    restoreGlobal("window", savedWindow);
    restoreGlobal("sessionStorage", savedStorage);
  }
});

test("a capital that is two characters in small letters marks its own word and no other", () => {
  assert.deepEqual(markWords("In İstanbul it is late", "İstanbul").filter((p) => p.match).map((p) => p.text), ["İstanbul"]);
});
