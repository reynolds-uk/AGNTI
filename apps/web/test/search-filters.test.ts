import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  KIND_FILTER_LABELS,
  NO_FILTERS,
  RECENT_SEARCH_MAX,
  applySearchFilters,
  createRecentSearchStore,
  kindChips,
  narrowedWords,
  projectChips,
  projectIdsIn,
  searchAddress,
  toggleKindFilter,
  toggleProjectFilter,
} from "../src/search-filters-model.ts";
import type { Hit, Item, Kind } from "../src/api.ts";

function item(overrides: Partial<Item> & { projectId?: number | null } = {}): Item {
  const { projectId = 1, ...rest } = overrides;
  const base: Item & { projectId: number | null } = {
    id: 1,
    projectId,
    kind: "note",
    text: "The roof budget is two thousand pounds.",
    origin: "said",
    passage: null,
    importedAt: new Date(2026, 11, 16, 9, 0).toISOString(),
    retractedAt: null,
    source: { title: "Said in AGNTI", locator: null, kind: "conversation" },
    ...rest,
  };
  return base;
}

function hit(overrides: Partial<Item> & { projectId?: number | null } = {}): Hit {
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

const SAMPLE: Hit[] = [
  hit({ id: 1, kind: "decision", projectId: 5 }),
  hit({ id: 2, kind: "note", projectId: 5 }),
  hit({ id: 3, kind: "decision", projectId: 7 }),
  hit({ id: 4, kind: "fact", projectId: 7 }),
  hit({ id: 5, kind: "commitment", projectId: 7 }),
];

test("the kind chips have plain names, true counts and pressed state", () => {
  assert.deepEqual(KIND_FILTER_LABELS.map((option) => option.label), [
    "Notes",
    "Decisions",
    "Promises",
    "Sources",
  ]);
  const chips = kindChips(SAMPLE, { kinds: ["decision"], projects: [] });
  assert.deepEqual(chips, [
    { kind: "note", label: "Notes", count: 1, selected: false },
    { kind: "decision", label: "Decisions", count: 2, selected: true },
    { kind: "commitment", label: "Promises", count: 1, selected: false },
    { kind: "fact", label: "Sources", count: 1, selected: false },
  ]);
  assert.equal(kindChips(SAMPLE, NO_FILTERS).reduce((total, chip) => total + chip.count, 0), SAMPLE.length);
});

test("choosing a kind narrows at once, keeps order and toggles off", () => {
  const decisions = applySearchFilters(SAMPLE, { kinds: ["decision"], projects: [] });
  assert.deepEqual(decisions.map((entry) => entry.item.id), [1, 3]);

  const twoKinds = applySearchFilters(SAMPLE, { kinds: ["fact", "decision"], projects: [] });
  assert.deepEqual(twoKinds.map((entry) => entry.item.id), [1, 3, 4]);

  const on = toggleKindFilter(NO_FILTERS, "decision");
  assert.deepEqual(on.kinds, ["decision"]);
  const off = toggleKindFilter(on, "decision");
  assert.deepEqual(off.kinds, []);
  assert.equal(narrowedWords(on), "Narrowed to decisions");
});

test("project chips appear only once results span more than one project", () => {
  const oneProject = SAMPLE.filter((entry) => (entry.item as Item & { projectId?: number }).projectId === 5);
  assert.deepEqual(projectIdsIn(oneProject), [5]);
  assert.deepEqual(projectChips(oneProject, [{ id: 5, name: "Roof repair" }], NO_FILTERS), []);

  assert.deepEqual(projectIdsIn(SAMPLE), [5, 7]);
  const chips = projectChips(SAMPLE, [
    { id: 5, name: "Roof repair" },
    { id: 7, name: "Kitchen refit" },
  ], NO_FILTERS);
  assert.deepEqual(chips, [
    { id: 5, name: "Roof repair", count: 2, selected: false },
    { id: 7, name: "Kitchen refit", count: 3, selected: false },
  ]);

  const inKitchen = applySearchFilters(SAMPLE, { kinds: [], projects: [7] });
  assert.deepEqual(inKitchen.map((entry) => entry.item.id), [3, 4, 5]);
  assert.equal(toggleProjectFilter(NO_FILTERS, 7).projects[0], 7);
  assert.deepEqual(toggleProjectFilter(toggleProjectFilter(NO_FILTERS, 7), 7).projects, []);
});

test("kind and project filters combine and count the full words", () => {
  const selection = { kinds: ["decision" as Kind], projects: [7] };
  const narrowed = applySearchFilters(SAMPLE, selection);
  assert.deepEqual(narrowed.map((entry) => entry.item.id), [3]);
  assert.equal(kindChips(SAMPLE, selection).find((chip) => chip.kind === "decision")?.count, 2);
  assert.equal(
    narrowedWords(selection, [
      { id: 5, name: "Roof repair" },
      { id: 7, name: "Kitchen refit" },
    ]),
    "Narrowed to decisions in Kitchen refit",
  );
  assert.equal(
    searchAddress("roof quote", 7),
    "/api/search?q=roof%20quote&project=7",
  );
  assert.equal(searchAddress("roof quote"), "/api/search?q=roof%20quote");
});

test("recent searches keep the last five, newest first and without repeats", () => {
  const storage = fakeStorage();
  const store = createRecentSearchStore(storage);
  assert.deepEqual(store.read(), []);
  for (const query of ["one", "two", "three", "four", "five", "six"]) {
    store.add(query);
  }
  assert.deepEqual(store.read(), ["six", "five", "four", "three", "two"]);
  assert.equal(store.read().length, RECENT_SEARCH_MAX);
  store.add("four");
  assert.deepEqual(store.read(), ["four", "six", "five", "three", "two"]);
  store.add("   ");
  assert.deepEqual(store.read(), ["four", "six", "five", "three", "two"]);
});

test("recent searches survive a fresh store, skip bad entries and clear", () => {
  const storage = fakeStorage();
  const first = createRecentSearchStore(storage);
  first.add("  roof quote  ");
  first.add("kitchen quote");
  assert.deepEqual(createRecentSearchStore(storage).read(), ["kitchen quote", "roof quote"]);
  first.clear();
  assert.deepEqual(first.read(), []);
  assert.deepEqual(createRecentSearchStore(storage).read(), []);

  storage.setItem("agnti.search.recent.v1", JSON.stringify(["ok", 7, "", "ok", "next", "more", "past", "five"]));
  assert.deepEqual(createRecentSearchStore(storage).read(), ["ok", "next", "more", "past", "five"]);

  for (const bad of ["not json", "{\"one\":true}", "null"]) {
    storage.setItem("agnti.search.recent.v1", bad);
    assert.deepEqual(createRecentSearchStore(storage).read(), [], bad);
  }
});

test("missing, full and throwing recent stores never break the sheet", () => {
  const none = createRecentSearchStore(null);
  assert.deepEqual(none.read(), []);
  assert.deepEqual(none.add("roof"), []);
  assert.doesNotThrow(() => none.clear());

  const broken = {
    getItem(): string | null { throw new Error("blocked"); },
    setItem(): void { throw new Error("full"); },
    removeItem(): void { throw new Error("blocked"); },
  };
  const store = createRecentSearchStore(broken);
  assert.deepEqual(store.read(), []);
  assert.doesNotThrow(() => store.add("roof"));
  assert.doesNotThrow(() => store.clear());

  const full = fakeStorage();
  full.setItem = () => { throw new Error("full"); };
  const quiet = createRecentSearchStore(full);
  assert.doesNotThrow(() => quiet.add("roof"));
  assert.deepEqual(quiet.read(), []);
});

test("the search sheet has quiet filter chips, recent searches and one primary button", () => {
  const source = readFileSync(new URL("../src/screens/Search.tsx", import.meta.url), "utf8");
  assert.match(source, /aria-pressed=\{pressed\}/);
  assert.match(source, /Filter by kind/);
  assert.match(source, /Filter by project/);
  assert.match(source, /RECENT_SEARCH_LABEL/);
  assert.match(source, /recentSearchStore\.clear\(\)/);
  assert.equal((source.match(/look="primary"/g) ?? []).length, 1);
  assert.match(source, /h-tap/);
  assert.doesNotMatch(source, /style=\{\{/);
});
