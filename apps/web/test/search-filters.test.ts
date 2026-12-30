import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  KIND_FILTER_LABELS,
  NO_FILTERS,
  RECENT_SEARCH_MAX,
  applySearchFilters,
  chooseProjectFilter,
  clearProjectFilter,
  createRecentSearchStore,
  filterRow,
  kindChips,
  narrowedWords,
  narrowingWords,
  partCount,
  projectChips,
  projectControl,
  projectIdsIn,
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
    { id: 7, name: "Kitchen refit", count: 3, selected: false },
    { id: 5, name: "Roof repair", count: 2, selected: false },
  ]);

  const inKitchen = applySearchFilters(SAMPLE, { kinds: [], projects: [7] });
  assert.deepEqual(inKitchen.map((entry) => entry.item.id), [3, 4, 5]);
  assert.equal(toggleProjectFilter(NO_FILTERS, 7).projects[0], 7);
  assert.deepEqual(toggleProjectFilter(toggleProjectFilter(NO_FILTERS, 7), 7).projects, []);
});

test("the filter row has kind chips in order, one project control and a count line", () => {
  const projects = [
    { id: 5, name: "Roof repair" },
    { id: 7, name: "Kitchen refit" },
  ];
  const row = filterRow(SAMPLE, projects, NO_FILTERS);
  assert.deepEqual(row.kinds.map((chip) => chip.kind), ["note", "decision", "commitment", "fact"]);
  assert.equal(Array.isArray(row.project), false);
  assert.equal(row.project.label, "Project");
  assert.equal(row.project.selected, false);
  assert.equal(row.project.visible, true);
  assert.deepEqual(row.project.options.map((option) => [option.name, option.count]), [
    ["Kitchen refit", 3],
    ["Roof repair", 2],
  ]);
  assert.equal(row.count, "5 results");
  assert.deepEqual(projectControl(SAMPLE, projects, NO_FILTERS), row.project);
});

test("the count line says 1 result, 5 results and 5 of 20 results", () => {
  const projects = [{ id: 5, name: "Roof repair" }];
  assert.equal(filterRow([hit({ id: 1 })], projects, NO_FILTERS).count, "1 result");
  assert.equal(filterRow(SAMPLE, projects, NO_FILTERS).count, "5 results");
  const many = Array.from({ length: 20 }, (_, index) =>
    hit({ id: index + 1, kind: index < 5 ? "decision" : "note", projectId: 5 }));
  assert.equal(filterRow(many, projects, NO_FILTERS).count, "20 results");
  assert.equal(
    filterRow(many, projects, { kinds: ["decision"], projects: [] }).count,
    "5 of 20 results in decisions",
  );
  assert.equal(
    filterRow(many, projects, { kinds: [], projects: [9] }).count,
    "0 of 20 results in project 9",
  );
  assert.equal(filterRow(many, projects, { kinds: ["decision"], projects: [5] }).count, "5 of 20 results in Roof repair, decisions");
});

test("the count line names the project and the kind, project first, and nothing when unfiltered", () => {
  const projects = [
    { id: 5, name: "Roof repair" },
    { id: 7, name: "Kitchen refit" },
  ];
  assert.equal(filterRow(SAMPLE, projects, NO_FILTERS).count, "5 results");
  assert.equal(
    filterRow(SAMPLE, projects, { kinds: [], projects: [7] }).count,
    "3 of 5 results in Kitchen refit",
  );
  assert.equal(
    filterRow(SAMPLE, projects, { kinds: ["decision"], projects: [] }).count,
    "2 of 5 results in decisions",
  );
  assert.equal(
    filterRow(SAMPLE, projects, { kinds: ["decision"], projects: [7] }).count,
    "1 of 5 results in Kitchen refit, decisions",
  );
  assert.equal(narrowingWords(NO_FILTERS, projects), "");
  assert.equal(narrowingWords({ kinds: ["decision"], projects: [7] }, projects), "Kitchen refit, decisions");
  assert.equal(narrowingWords({ kinds: ["decision"], projects: [7] }), "project 7, decisions");
});

test("the filter row puts a chosen project and chosen kinds first, keeping today's order when nothing is chosen", () => {
  const projects = [
    { id: 5, name: "Roof repair" },
    { id: 7, name: "Kitchen refit" },
  ];
  const none = filterRow(SAMPLE, projects, NO_FILTERS);
  assert.deepEqual(none.kinds.map((chip) => chip.kind), ["note", "decision", "commitment", "fact"]);
  assert.equal(none.project.selected, false);

  const project = filterRow(SAMPLE, projects, { kinds: [], projects: [7] });
  assert.deepEqual(project.kinds.map((chip) => chip.kind), ["note", "decision", "commitment", "fact"]);
  assert.equal(project.project.selected, true);
  assert.equal(project.project.label, "Kitchen refit");

  const kind = filterRow(SAMPLE, projects, { kinds: ["decision"], projects: [] });
  assert.deepEqual(kind.kinds.map((chip) => chip.kind), ["decision", "note", "commitment", "fact"]);
  assert.equal(kind.project.selected, false);

  const both = filterRow(SAMPLE, projects, { kinds: ["fact", "decision"], projects: [7] });
  assert.deepEqual(both.kinds.map((chip) => chip.kind), ["decision", "fact", "note", "commitment"]);
  assert.equal(both.project.selected, true);

  const again = filterRow([...SAMPLE].reverse(), projects, { kinds: ["fact", "decision"], projects: [7] });
  assert.deepEqual(again.kinds.map((chip) => chip.kind), both.kinds.map((chip) => chip.kind));
});

test("a chosen project shows its name and stays shown with no results until cleared", () => {
  const projects = [
    { id: 5, name: "Roof repair" },
    { id: 7, name: "Kitchen refit" },
  ];
  const chosen = filterRow(SAMPLE, projects, { kinds: [], projects: [7] });
  assert.equal(chosen.project.selected, true);
  assert.equal(chosen.project.label, "Kitchen refit");
  assert.equal(chosen.project.clearLabel, "Clear project");
  assert.equal(chosen.project.selectedId, 7);

  const inRoofOnly = SAMPLE.filter((entry) => (entry.item as Item & { projectId?: number }).projectId === 5);
  const none = filterRow(inRoofOnly, projects, { kinds: [], projects: [7] });
  assert.equal(none.project.selected, true);
  assert.equal(none.project.label, "Kitchen refit");
  assert.equal(none.project.visible, true);
  assert.equal(none.count, "0 of 2 results in Kitchen refit");

  const unknown = filterRow(inRoofOnly, [], { kinds: [], projects: [9] });
  assert.equal(unknown.project.label, "Project 9");
  assert.equal(unknown.project.selected, true);

  assert.deepEqual(chooseProjectFilter({ kinds: ["note"], projects: [5] }, 7), {
    kinds: ["note"],
    projects: [7],
  });
  assert.deepEqual(clearProjectFilter({ kinds: ["note"], projects: [7] }), {
    kinds: ["note"],
    projects: [],
  });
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

test("the search sheet has quiet filter chips, one project control, recent searches and one primary button", () => {
  const source = readFileSync(new URL("../src/screens/Search.tsx", import.meta.url), "utf8");
  assert.match(source, /aria-pressed=\{pressed\}/);
  assert.match(source, /Filter by kind/);
  assert.match(source, /Filter by project/);
  assert.match(source, /RECENT_SEARCH_LABEL/);
  assert.match(source, /recentSearchStore\.clear\(\)/);
  assert.match(source, /search-filter-row[^"]*overflow-x-auto|overflow-x-auto[^"]*search-filter-row/);
  assert.match(source, /projectOptions\.map/);
  assert.match(source, /clearProject/);
  assert.equal((source.match(/look="primary"/g) ?? []).length, 1);
  assert.match(source, /h-tap/);
  assert.doesNotMatch(source, /style=\{\{/);
});

// Fault: a common word in a big record said "20 results", and a kind with none among those 20 could not be pressed.
test("when more was found than is shown, the count says so and gives no whole number", () => {
  assert.equal(partCount(20, true, NO_FILTERS), "The first 20 results. Add a word to find fewer.");
  assert.equal(partCount(20, true, { kinds: ["commitment"], projects: [] }), "The first 20 results in promises. Add a word to find fewer.");
  assert.equal(partCount(1, false, { kinds: [], projects: [4] }, [{ id: 4, name: "Garden" }]), "1 result in Garden");
});
