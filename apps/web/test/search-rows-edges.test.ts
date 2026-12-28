import { test } from "node:test";
import assert from "node:assert/strict";
import { ordinal, recentDay } from "../src/dates.ts";
import {
  SEARCH_EMPTY_BODY,
  SEARCH_EMPTY_TITLE,
  SEARCH_ERROR_TITLE,
  SEARCH_QUERY_MAX,
  createSearchStore,
  foundWords,
  initialSearchState,
  kindWords,
  resultView,
  searchReducer,
  searchStore,
  searchView,
} from "../src/search-model.ts";
import type { SearchAction, SearchState } from "../src/search-model.ts";
import type { Hit, Item, Kind } from "../src/api.ts";

const now = new Date(2026, 11, 16, 12, 0);

function item(overrides: Partial<Item> = {}): Item {
  return {
    id: 1,
    kind: "note",
    text: "The roof budget is two thousand pounds.",
    origin: "said",
    passage: null,
    importedAt: new Date(2026, 11, 16, 9, 0).toISOString(),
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

test("an empty query starts idle and stays empty when sent as a query action", () => {
  const state = initialSearchState();
  assert.deepEqual(searchView(state), { kind: "idle" });
  const next = searchReducer(state, { type: "query", value: "" });
  assert.equal(next.query, "");
  assert.deepEqual(searchView(next), { kind: "idle" });
});

test("an empty search result list shows the nothing found state with the Chat hint", () => {
  let state = searchReducer(initialSearchState(), { type: "start" });
  state = searchReducer(state, { type: "found", hits: [] });
  assert.deepEqual(searchView(state), {
    kind: "empty",
    title: SEARCH_EMPTY_TITLE,
    body: SEARCH_EMPTY_BODY,
  });
  assert.match(SEARCH_EMPTY_BODY, /Chat/);
});

test("a query of exactly the largest allowed length is kept whole", () => {
  const longest = "a".repeat(SEARCH_QUERY_MAX);
  const state = searchReducer(initialSearchState(), { type: "query", value: longest });
  assert.equal(state.query, longest);
  assert.equal([...state.query].length, SEARCH_QUERY_MAX);
});

test("a query one letter past the largest allowed length is cut to the limit", () => {
  const over = "x".repeat(SEARCH_QUERY_MAX + 1);
  const state = searchReducer(initialSearchState(), { type: "query", value: over });
  assert.equal(state.query, "x".repeat(SEARCH_QUERY_MAX));
  assert.equal([...state.query].length, SEARCH_QUERY_MAX);
});

test("emoji count as whole characters at the limit and one past is dropped", () => {
  const emoji = "😀".repeat(SEARCH_QUERY_MAX);
  assert.equal(searchReducer(initialSearchState(), { type: "query", value: emoji }).query, emoji);
  assert.equal(
    searchReducer(initialSearchState(), { type: "query", value: `${emoji}😀` }).query,
    emoji,
  );
});

test("a query action with a wrong type value leaves the state object unchanged", () => {
  const state = initialSearchState();
  const values: unknown[] = [42, null, undefined, {}, ["roof"], true, Symbol("q"), 10n];
  for (const value of values) {
    const next = searchReducer(state, { type: "query", value } as unknown as SearchAction);
    assert.equal(next, state, String(value));
  }
});

test("the saved search keeps a query at the limit and refuses one past it", () => {
  const storage = fakeStorage();
  const store = createSearchStore(storage);
  const longest = "q".repeat(SEARCH_QUERY_MAX);
  const hits = [hit()];
  store.save(longest, hits);
  assert.deepEqual(store.read(), { query: longest, hits });
  store.save(`${longest}q`, hits);
  assert.equal(store.read(), null);
});

test("saved search results with quotes, emoji and non-English letters round-trip unchanged", () => {
  const storage = fakeStorage();
  const store = createSearchStore(storage);
  const query = 'café "roof" 🏠 日本語';
  const hits = [hit({
    id: 3,
    text: 'He said "yes" 🚀',
    source: { title: 'Réunion 🌍 — "notes"', locator: null, kind: "conversation" },
  })];
  store.save(query, hits);
  assert.deepEqual(createSearchStore(storage).read(), { query, hits });
});

test("wrongly shaped stored searches are refused", () => {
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
    { query: "roof", hits: [{ item: { ...good, id: "1" }, match: "exact" }] },
    { query: "roof", hits: [{ item: { ...good, kind: "mystery" }, match: "exact" }] },
    { query: "roof", hits: [{ item: { ...good, kind: 7 }, match: "exact" }] },
    { query: "roof", hits: [{ item: { ...good, text: 7 }, match: "exact" }] },
    { query: "roof", hits: [{ item: { ...good, importedAt: 7 }, match: "exact" }] },
    { query: "roof", hits: [{ item: { ...good, source: null }, match: "exact" }] },
    { query: "roof", hits: [{ item: { ...good, source: { title: 7 } }, match: "exact" }] },
  ];
  for (const value of cases) {
    const storage = fakeStorage();
    storage.setItem("agnti.search.v1", JSON.stringify(value));
    assert.equal(createSearchStore(storage).read(), null, JSON.stringify(value));
  }
});

// Fault: the search store accepted a saved result with no match or an unknown match value instead of refusing the saved search.
test("a stored search result with a missing or unknown match kind is refused", () => {
  const good = item();
  for (const match of [undefined, "fuzzy", 7, null]) {
    const storage = fakeStorage();
    const savedHit: Record<string, unknown> = { item: good };
    if (match !== undefined) savedHit.match = match;
    storage.setItem("agnti.search.v1", JSON.stringify({ query: "roof", hits: [savedHit] }));
    assert.equal(createSearchStore(storage).read(), null, String(match));
  }
  for (const match of ["exact", "words"]) {
    const storage = fakeStorage();
    storage.setItem("agnti.search.v1", JSON.stringify({
      query: "roof",
      hits: [{ item: good, match }],
    }));
    const restored = createSearchStore(storage).read();
    assert.equal(restored?.hits[0].match, match);
  }
});

// Fault: resultView built a Date from importedAt before checking it was a string, so a symbol or bigint threw instead of showing no date.
test("a result with a non-string imported date shows no date rather than throwing", () => {
  const badValues: unknown[] = [Symbol("date"), 10n, 12345, {}, [], true, null];
  for (const bad of badValues) {
    const view = resultView({
      item: { ...item(), importedAt: bad as string },
      match: "exact",
    }, now);
    assert.equal(view.dateWords, "", String(bad));
    assert.equal(view.saidAt, "not known", String(bad));
    assert.equal(view.label.startsWith("Note, The roof budget"), true, String(bad));
  }
});

test("a result with wrong field types uses safe empty text, source and kind word", () => {
  const cases: Hit[] = [
    {
      item: {
        id: 5,
        kind: 7,
        text: null,
        importedAt: "not a date",
        source: { title: 9, kind: "pack" },
      },
      match: "exact",
    } as unknown as Hit,
    {
      item: {
        id: 6,
        kind: "toString",
        text: 42,
        importedAt: undefined,
        source: null,
      },
      match: "exact",
    } as unknown as Hit,
  ];
  for (const raw of cases) {
    const view = resultView(raw, now);
    assert.equal(view.kindWords, "Note");
    assert.equal(view.text, "");
    assert.equal(view.sourceTitle, "");
    assert.equal(view.dateWords, "");
    assert.equal(view.saidAt, "not known");
  }
});

test("a result with a missing hit or item is refused with a TypeError", () => {
  assert.throws(() => resultView(null as unknown as Hit), TypeError);
  assert.throws(() => resultView({ match: "exact" } as unknown as Hit), TypeError);
  assert.throws(() => resultView({ item: null, match: "exact" } as unknown as Hit), TypeError);
});

test("a result keeps quotes, emoji and non-English letters in its text, source and row label", () => {
  const text = '  He said "the roof" — café 🏠 日本語  ';
  const sourceTitle = 'Réunion 🌍 — "notes"';
  const view = resultView(hit({
    kind: "decision",
    text,
    importedAt: new Date(2026, 11, 16, 9, 0).toISOString(),
    source: { title: sourceTitle, locator: null, kind: "conversation" },
  }), now);
  assert.equal(view.text, text);
  assert.equal(view.sourceTitle, sourceTitle);
  assert.equal(view.label, `Decision, Imported today, ${text}, ${sourceTitle}`);
});

test("calling resultView twice gives equal rows and leaves the hit unchanged", () => {
  const input = hit({ id: 4, kind: "fact", text: 'Café "roof" 🚀' });
  const copy = structuredClone(input);
  const first = resultView(input, now);
  const second = resultView(input, now);
  assert.deepEqual(first, second);
  assert.deepEqual(input, copy);
});

test("calling searchView twice on the same state gives equal views", () => {
  const state = searchReducer(initialSearchState(), {
    type: "found",
    hits: [hit({ id: 1 }), hit({ id: 2 })],
  });
  assert.deepEqual(searchView(state, now), searchView(state, now));
});

test("foundWords handles zero, one, fractions, negatives, non-finite and wrong types", () => {
  assert.equal(foundWords(0), "0 results");
  assert.equal(foundWords(1), "1 result");
  assert.equal(foundWords(2.9), "2 results");
  assert.equal(foundWords(-5), "0 results");
  assert.equal(foundWords(NaN), "0 results");
  assert.equal(foundWords(Infinity), "0 results");
  assert.equal(foundWords(-Infinity), "0 results");
  const badValues: unknown[] = ["3", null, undefined, {}, [], 3n, Symbol("n")];
  for (const bad of badValues) {
    assert.equal(foundWords(bad as unknown as number), "0 results", String(bad));
  }
});

test("kindWords turns unknown kinds and inherited object names into Note", () => {
  const badValues: unknown[] = [
    "mystery",
    "toString",
    "constructor",
    "__proto__",
    "hasOwnProperty",
    null,
    7,
    Symbol("k"),
    10n,
  ];
  for (const kind of badValues) {
    assert.equal(kindWords(kind as unknown as Kind), "Note", String(kind));
  }
});

test("a failed search shows its reason and a retry returns to loading", () => {
  let state = searchReducer(initialSearchState(), { type: "start" });
  state = searchReducer(state, { type: "failed", error: "Network is down." });
  const view = searchView(state);
  assert.equal(view.kind, "error");
  if (view.kind !== "error") return;
  assert.equal(view.title, SEARCH_ERROR_TITLE);
  assert.equal(view.reason, "Network is down.");
  state = searchReducer(state, { type: "start" });
  assert.deepEqual(searchView(state), { kind: "loading" });
});

test("loading wins over an error and the error wins over stale results", () => {
  const base: SearchState = {
    query: "roof",
    hits: [hit()],
    loading: true,
    error: "Network is down.",
  };
  assert.deepEqual(searchView(base), { kind: "loading" });
  assert.deepEqual(searchView({ ...base, loading: false }), {
    kind: "error",
    title: SEARCH_ERROR_TITLE,
    reason: "Network is down.",
  });
  assert.deepEqual(searchView({ ...base, loading: false, error: "" }), {
    kind: "error",
    title: SEARCH_ERROR_TITLE,
    reason: "",
  });
});

test("a successful search clears loading and an earlier error", () => {
  let state = searchReducer(initialSearchState(), { type: "start" });
  state = searchReducer(state, { type: "failed", error: "The network is down." });
  state = searchReducer(state, { type: "found", hits: [] });
  assert.equal(state.loading, false);
  assert.equal(state.error, null);
  assert.equal(searchView(state).kind, "empty");
});

test("an unknown action type leaves the state unchanged while a null action throws", () => {
  const state = initialSearchState();
  assert.equal(searchReducer(state, { type: "waiting" } as unknown as SearchAction), state);
  assert.throws(() => searchReducer(state, null as unknown as SearchAction), TypeError);
});

test("a pack result shows its pack name and falls back safely for an unusable title", () => {
  const packed = resultView(hit({
    source: { title: "Garden Room/notes.md", locator: null, kind: "pack" },
  }), now);
  assert.equal(packed.kindWords, "Garden Room");
  assert.equal(packed.sourceTitle, "Garden Room/notes.md");

  const noSlash = resultView(hit({
    source: { title: "Garden Room", locator: null, kind: "pack" },
  }), now);
  assert.equal(noSlash.kindWords, "Garden Room");

  for (const title of ["  /notes.md", "   ", ""]) {
    const view = resultView(hit({
      source: { title, locator: null, kind: "pack" },
    }), now);
    assert.equal(view.kindWords, "Note", JSON.stringify(title));
  }

  const notPack = resultView(hit({
    source: { title: "Garden Room/notes.md", locator: null, kind: "file" },
  }), now);
  assert.equal(notPack.kindWords, "Note");
});

test("a row label includes kind, date, text and source and skips missing parts", () => {
  const full = resultView(hit({
    kind: "decision",
    text: "Use the cheaper quote.",
    importedAt: new Date(2026, 11, 16, 9, 0).toISOString(),
    source: { title: "Roof conversation", locator: null, kind: "conversation" },
  }), now);
  assert.equal(full.label, "Decision, Imported today, Use the cheaper quote., Roof conversation");

  const noDate = resultView(hit({
    text: "Use the cheaper quote.",
    importedAt: "not a date",
    source: { title: "Roof conversation", locator: null, kind: "conversation" },
  }), now);
  assert.equal(noDate.label, "Note, Use the cheaper quote., Roof conversation");

  const bare = resultView(hit({
    text: "",
    importedAt: new Date(2026, 11, 16, 9, 0).toISOString(),
    source: { title: "", locator: null, kind: "conversation" },
  }), now);
  assert.equal(bare.label, "Note, Imported today");
});

test("storage failures on read, save and clear are caught", () => {
  const broken = {
    getItem(): string | null { throw new Error("blocked"); },
    setItem(): void { throw new Error("full"); },
    removeItem(): void { throw new Error("blocked"); },
  };
  const store = createSearchStore(broken);
  assert.equal(store.read(), null);
  assert.doesNotThrow(() => store.save("roof", [hit()]));
  assert.doesNotThrow(() => store.clear());

  const badJson = fakeStorage();
  badJson.setItem("agnti.search.v1", "{not json");
  assert.equal(createSearchStore(badJson).read(), null);

  const cyclic: Record<string, unknown> = {};
  cyclic.self = cyclic;
  const capture = createSearchStore(fakeStorage());
  assert.doesNotThrow(() => capture.save("roof", cyclic as unknown as Hit[]));

  const none = createSearchStore(null);
  assert.equal(none.read(), null);
  assert.doesNotThrow(() => none.save("roof", [hit()]));
  assert.doesNotThrow(() => none.clear());
});

test("the default search store does nothing without window or session storage", () => {
  assert.equal(searchStore.read(), null);
  assert.doesNotThrow(() => searchStore.save("roof", [hit()]));
  assert.doesNotThrow(() => searchStore.clear());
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
    const mod = await import("../src/search-model.ts?browser=rows-throwing");
    assert.equal(mod.searchStore.read(), null);
    assert.doesNotThrow(() => mod.searchStore.save("roof", [hit()]));
    assert.doesNotThrow(() => mod.searchStore.clear());
  } finally {
    restoreGlobal("window", savedWindow);
    restoreGlobal("sessionStorage", savedStorage);
  }
});

test("a date at midnight today is today and midnight yesterday is yesterday", () => {
  assert.equal(recentDay(new Date(2026, 11, 16, 0, 0), now), "today");
  assert.equal(recentDay(new Date(2026, 11, 15, 0, 0), now), "yesterday");
  assert.equal(recentDay(new Date(2026, 11, 16, 23, 59), new Date(2026, 11, 16, 0, 0)), "today");
});

test("yesterday works across the end of a month", () => {
  assert.equal(recentDay(new Date(2026, 1, 28, 23, 59), new Date(2026, 2, 1, 0, 0)), "yesterday");
  assert.equal(recentDay(new Date(2026, 3, 30, 0, 0), new Date(2026, 4, 1, 0, 0)), "yesterday");
});

test("yesterday works across the end of a year", () => {
  assert.equal(recentDay(new Date(2026, 11, 31, 23, 59), new Date(2027, 0, 1, 0, 0)), "yesterday");
});

test("ordinals use the right ending for the listed days", () => {
  const expected: [number, string][] = [
    [1, "1st"],
    [2, "2nd"],
    [3, "3rd"],
    [4, "4th"],
    [11, "11th"],
    [12, "12th"],
    [13, "13th"],
    [21, "21st"],
    [22, "22nd"],
    [23, "23rd"],
    [31, "31st"],
  ];
  for (const [day, words] of expected) {
    assert.equal(ordinal(day), words, String(day));
  }
});

test("every day of a month appears as its ordinal in a recent result date", () => {
  for (let day = 1; day <= 31; day++) {
    const dayDate = new Date(2026, 0, day, 9, 0);
    const differentDay = day <= 15 ? new Date(2026, 0, 25, 12, 0) : new Date(2026, 0, 5, 12, 0);
    assert.equal(recentDay(dayDate, differentDay), `the ${ordinal(day)}`, String(day));
  }
});

test("a date in the future shows its day and month, with the year when it is another year", () => {
  assert.equal(recentDay(new Date(2026, 11, 17, 9, 0), now), "the 17th");
  assert.equal(recentDay(new Date(2027, 0, 5, 9, 0), now), "5th January 2027");
});

test("a date that is not a date has no words and a result shows no date", () => {
  assert.equal(recentDay(new Date("not a date"), now), "");
  const view = resultView(hit({ importedAt: "not a date" }), now);
  assert.equal(view.dateWords, "");
  assert.equal(view.saidAt, "not known");
  assert.equal(view.label.includes("not known"), false);
});

test("recentDay refuses a value that is not a Date object", () => {
  assert.throws(() => recentDay(null as unknown as Date, now), TypeError);
  assert.throws(() => recentDay(42 as unknown as Date, now), TypeError);
  assert.throws(() => recentDay("2026-12-15" as unknown as Date, now), TypeError);
});

test("repeated recentDay calls with the same dates give the same words", () => {
  const date = new Date(2026, 11, 5, 9, 0);
  assert.equal(recentDay(date, now), recentDay(date, now));
  assert.equal(recentDay(date, now), "the 5th");
});
