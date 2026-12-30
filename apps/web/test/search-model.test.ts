import { test } from "node:test";
import assert from "node:assert/strict";
import {
  SEARCH_EMPTY_BODY,
  SEARCH_EMPTY_TITLE,
  SEARCH_ERROR_TITLE,
  createSearchStore,
  foundWords,
  initialSearchState,
  kindWords,
  markWords,
  matchingProjects,
  resultView,
  searchGroups,
  searchReducer,
  searchView,
} from "../src/search-model.ts";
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

function fakeStorage() {
  const map = new Map<string, string>();
  return {
    map,
    getItem(key: string) { return map.get(key) ?? null; },
    setItem(key: string, value: string) { map.set(key, value); },
    removeItem(key: string) { map.delete(key); },
  };
}

test("a result shows its kind, words, source title and when it was said", () => {
  const view = resultView(hit({
    kind: "decision",
    text: "Use the cheaper roof quote.",
    source: { title: "Roof conversation", locator: null, kind: "conversation" },
  }), new Date("2026-12-20T12:00:00.000Z"));
  // Fault: this test read the machine's clock, so "the 15th" was right only in December 2026.

  assert.equal(view.id, 1);
  assert.equal(view.kind, "decision");
  assert.equal(view.kindWords, "Decision");
  assert.equal(view.text, "Use the cheaper roof quote.");
  assert.equal(view.sourceTitle, "Roof conversation");
  assert.equal(view.dateLine, "Imported the 15th");
  assert.equal(view.saidAt, "15th December, 14:32");
});

test("a result's quiet line joins its source and date only when both are shown", () => {
  const now = new Date(2026, 11, 20, 12, 0);
  const both = resultView(hit({
    source: { title: "Kitchen refit", locator: null, kind: "conversation" },
    importedAt: new Date(2026, 11, 20, 9, 0).toISOString(),
  }), now);
  assert.equal(both.quietLine, "Kitchen refit · Imported today");
  assert.equal(
    both.label,
    "Note, Imported today, The roof budget is two thousand pounds., Kitchen refit",
  );

  const dateOnly = resultView(hit({
    source: { title: "", locator: null, kind: "conversation" },
    importedAt: new Date(2026, 11, 20, 9, 0).toISOString(),
  }), now);
  assert.equal(dateOnly.quietLine, "Imported today");
  assert.equal(dateOnly.quietLine.includes("·"), false);

  const blankSource = resultView(hit({
    source: { title: "   ", locator: null, kind: "conversation" },
    importedAt: new Date(2026, 11, 20, 9, 0).toISOString(),
  }), now);
  assert.equal(blankSource.quietLine, "Imported today");

  const sourceOnly = resultView(hit({
    source: { title: "Kitchen refit", locator: null, kind: "conversation" },
    importedAt: "not a date",
  }), now);
  assert.equal(sourceOnly.quietLine, "Kitchen refit");
  assert.equal(sourceOnly.quietLine.includes("·"), false);

  const neither = resultView(hit({
    source: { title: "", locator: null, kind: "conversation" },
    importedAt: "not a date",
  }), now);
  assert.equal(neither.quietLine, "");
});

test("matching query words are marked in the result words and source title", () => {
  const state = searchReducer(
    searchReducer(initialSearchState(), { type: "query", value: "roof quote" }),
    { type: "found", hits: [hit({
      text: "The roof quote includes two new quotes for the roof.",
      source: { title: "Roof repair quote", locator: null, kind: "conversation" },
      importedAt: new Date(2026, 11, 16, 9, 0).toISOString(),
    })] },
  );
  const view = searchView(state, new Date(2026, 11, 16, 12, 0));
  assert.equal(view.kind, "found");
  if (view.kind !== "found") return;
  const result = view.results[0];
  assert.ok(result);
  assert.equal(result.textParts.map((part) => part.text).join(""), result.text);
  assert.deepEqual(
    result.textParts.filter((part) => part.match).map((part) => part.text),
    ["roof", "quote", "quotes", "roof"],
  );
  assert.deepEqual(
    result.sourceParts.filter((part) => part.match).map((part) => part.text),
    ["Roof", "quote"],
  );
  assert.deepEqual(markWords("The roof, the roof!", ""), [{ text: "The roof, the roof!", match: false }]);
});

test("results are grouped by kind in first-seen order with true counts", () => {
  const state = searchReducer(initialSearchState(), {
    type: "found",
    hits: [
      hit({ id: 1, kind: "decision" }),
      hit({ id: 2, kind: "note" }),
      hit({ id: 3, kind: "decision" }),
      hit({ id: 4, kind: "fact" }),
    ],
  });
  const view = searchView(state, new Date(2026, 11, 16, 12, 0));
  assert.equal(view.kind, "found");
  if (view.kind !== "found") return;
  assert.deepEqual(view.groups.map((group) => [group.title, group.count]), [
    ["Decision", 2],
    ["Note", 1],
    ["Fact", 1],
  ]);
  assert.deepEqual(view.groups.map((group) => group.results.map((result) => result.id)), [
    [1, 3],
    [2],
    [4],
  ]);
  assert.equal(searchGroups([]).length, 0);
});

test("each kind has its plain word", () => {
  const expected: Record<Kind, string> = {
    note: "Note",
    decision: "Decision",
    fact: "Fact",
    commitment: "Promise",
  };
  for (const [kind, words] of Object.entries(expected) as [Kind, string][]) {
    assert.equal(kindWords(kind), words);
  }
});

test("an unreadable imported date says not known", () => {
  const view = resultView(hit({ importedAt: "not a date" }));
  assert.equal(view.saidAt, "not known");
});

test("the found count names results and pluralises", () => {
  assert.equal(foundWords(0), "0 results");
  assert.equal(foundWords(1), "1 result");
  assert.equal(foundWords(3), "3 results");
  assert.equal(foundWords(5, 20), "5 of 20 results");
  assert.equal(foundWords(1, 1), "1 result");
  assert.equal(foundWords(20, 20), "20 results");
  assert.equal(foundWords(2, 20, "Kitchen refit"), "2 of 20 results in Kitchen refit");
  assert.equal(foundWords(1, 20, "Kitchen refit, decisions"), "1 of 20 results in Kitchen refit, decisions");
  assert.equal(foundWords(5, 20, "decisions"), "5 of 20 results in decisions");
  assert.equal(foundWords(5, 20, ""), "5 of 20 results");
  assert.equal(foundWords(20, 20, "decisions"), "20 results in decisions");
});

test("an empty search offers Chat as another way", () => {
  const state = searchReducer(initialSearchState(), { type: "found", hits: [] });
  const view = searchView(state);
  assert.equal(view.kind, "empty");
  if (view.kind !== "empty") return;
  assert.equal(view.title, SEARCH_EMPTY_TITLE);
  assert.equal(view.body, SEARCH_EMPTY_BODY);
  assert.match(view.body, /Chat/);
});

test("a search shows loading, then its results", () => {
  let state = searchReducer(initialSearchState(), { type: "query", value: "roof" });
  assert.equal(state.query, "roof");
  assert.deepEqual(searchView(state), { kind: "idle" });

  state = searchReducer(state, { type: "start" });
  assert.deepEqual(searchView(state), { kind: "loading" });

  state = searchReducer(state, { type: "found", hits: [hit({ id: 1 }), hit({ id: 2 }), hit({ id: 3 })] });
  const view = searchView(state);
  assert.equal(view.kind, "found");
  if (view.kind !== "found") return;
  assert.equal(view.count, "3 results");
  assert.equal(view.results.length, 3);
  assert.equal(view.results[0].kindWords, "Note");
});

test("a failed search shows the reason and Try again clears it on retry", () => {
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

test("the last search is restored from session storage", () => {
  const storage = fakeStorage();
  const first = createSearchStore(storage);
  assert.equal(first.read(), null);

  const hits = [hit({ id: 7, text: "Keep this result." })];
  first.save("roof", hits);

  const second = createSearchStore(storage);
  const restored = second.read();
  assert.deepEqual(restored, { query: "roof", hits });
  const view = searchView(initialSearchState(restored));
  assert.equal(view.kind, "found");
  if (view.kind !== "found") return;
  assert.equal(view.results[0].text, "Keep this result.");
});

test("clearing the store forgets the last search", () => {
  const storage = fakeStorage();
  const store = createSearchStore(storage);
  store.save("roof", [hit()]);
  store.clear();
  assert.equal(store.read(), null);
  assert.equal(createSearchStore(storage).read(), null);
});

test("missing, broken and throwing storage never breaks search", () => {
  const none = createSearchStore(null);
  assert.equal(none.read(), null);
  assert.doesNotThrow(() => none.save("roof", [hit()]));
  assert.doesNotThrow(() => none.clear());

  const storage = fakeStorage();
  storage.setItem("agnti.search.v1", "not json");
  assert.equal(createSearchStore(storage).read(), null);

  storage.setItem("agnti.search.v1", JSON.stringify({ query: "roof", hits: [{ nope: true }] }));
  assert.equal(createSearchStore(storage).read(), null);

  const broken = {
    getItem(): string | null { throw new Error("blocked"); },
    setItem(): void { throw new Error("full"); },
    removeItem(): void { throw new Error("blocked"); },
  };
  const store = createSearchStore(broken);
  assert.equal(store.read(), null);
  assert.doesNotThrow(() => store.save("roof", [hit()]));
  assert.doesNotThrow(() => store.clear());
});

// Fault: a note of 20,000 characters was drawn whole, and once cut to two lines its row did not show why it was found.
test("a row of a long note begins near the word that was looked for", () => {
  const long = `${"nothing of note here. ".repeat(500)}Then the glazier came. ${"and so on. ".repeat(500)}`;
  const view = resultView(hit({ text: long }), new Date("2026-12-20T12:00:00.000Z"), "glazier");
  assert.ok(view.text.startsWith("…"), view.text.slice(0, 40));
  assert.ok(view.text.indexOf("glazier") < 60);
  assert.ok(view.text.length <= 301);
  assert.ok(view.textParts.some((part) => part.match && part.text === "glazier"));
  assert.equal(resultView(hit({ text: "A short one about the glazier." }), undefined, "glazier").text, "A short one about the glazier.");
  assert.equal(resultView(hit({ text: "w".repeat(500) }), undefined, "wwww").text, "w".repeat(300));
});

// Fault: an unaccented or straight-quoted name found the notes and never the project of that name.
test("a project is found without its accents and with a plain apostrophe", () => {
  const projects = [{ id: 1, name: "O’Brien & Zoë’s café" }];
  for (const words of ["cafe", "O'Brien", "zoe’s", "CAFÉ"]) assert.equal(matchingProjects(words, projects).length, 1, words);
  assert.ok(markWords("the café", "cafe").some((part) => part.match && part.text === "café"));
});

// Fault: the results of the last search were marked with the words typed since, as if they had been asked for.
test("what is found belongs to the words that were asked, not to those typed since", () => {
  let state = searchReducer(initialSearchState(), { type: "query", value: " roof " });
  state = searchReducer(state, { type: "start" });
  state = searchReducer(state, { type: "query", value: "budget" });
  state = searchReducer(state, { type: "found", hits: [hit()], more: true });
  const view = searchView(state);
  assert.equal(view.kind, "found");
  if (view.kind !== "found") return;
  assert.deepEqual(view.results[0]!.textParts.filter((part) => part.match).map((part) => part.text), ["roof"]);
  assert.equal(view.count, "The first 1 result");
  assert.equal(searchReducer(state, { type: "found", hits: [hit()] }).more, false);
});

test("that there was more is kept with the last search", () => {
  const store = createSearchStore(fakeStorage());
  store.save("roof", [hit()], true);
  assert.equal(store.read()?.more, true);
  assert.equal(initialSearchState(store.read()).more, true);
  store.save("roof", [hit()]);
  assert.equal(store.read()?.more, undefined);
});

// Fault: one letter said "Try fewer words".
test("one letter that finds nothing asks for two", () => {
  let state = searchReducer(initialSearchState(), { type: "query", value: "r" });
  state = searchReducer(searchReducer(state, { type: "start" }), { type: "found", hits: [] });
  const view = searchView(state);
  assert.equal(view.kind === "empty" && view.body, "Type at least two letters.");
});
