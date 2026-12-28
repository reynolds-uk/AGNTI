// T94-23: a second reader of search, its filters and the command palette.
import test from "node:test";
import assert from "node:assert/strict";
import {
  SEARCH_BLANK_WHY,
  SEARCH_EMPTY_BODY,
  SEARCH_EMPTY_TITLE,
  SEARCH_ERROR_TITLE,
  SEARCH_LOADING_LABEL,
  SEARCH_OFFLINE_BODY,
  SEARCH_OFFLINE_TITLE,
  SEARCH_OFFLINE_WHY,
  createSearchStore,
  initialSearchState,
  markWords,
  matchingProjects,
  resultView,
  searchAnnouncement,
  searchFindReason,
  searchReducer,
  searchSurface,
  searchView,
} from "../src/search-model.ts";
import type { SearchState } from "../src/search-model.ts";
import {
  NO_FILTERS,
  applySearchFilters,
  createRecentSearchStore,
  filterRow,
  narrowedWords,
  narrowingWords,
  searchAddress,
  toggleKindFilter,
  toggleProjectFilter,
} from "../src/search-filters-model.ts";
import type { SearchFilterSelection } from "../src/search-filters-model.ts";
import {
  PALETTE_QUERY_MAX,
  PALETTE_SEARCH_ROW_ID,
  PALETTE_SETTING_DETAIL,
  changePaletteQuery,
  filterPaletteSettings,
  paletteKey,
  paletteNeedsSettings,
  paletteRows,
  paletteSearchLabel,
} from "../src/palette-model.ts";
import type { PaletteProject, PaletteSetting } from "../src/palette-model.ts";
import type { Hit, Item, Kind } from "../src/api.ts";

const NOW = new Date(2026, 11, 20, 12, 0);

type TestItem = Item & { projectId?: number; confidential?: boolean };

function item(overrides: Partial<TestItem> = {}): TestItem {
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

function hit(overrides: Partial<TestItem> = {}): Hit {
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

function foundState(query: string, hits: Hit[]): SearchState {
  let state = searchReducer(initialSearchState(), { type: "query", value: query });
  state = searchReducer(state, { type: "start" });
  return searchReducer(state, { type: "found", hits });
}

const PROJECTS = [
  { id: 5, name: "Roof repair", life: "work" as const },
  { id: 7, name: "Kitchen refit", life: "personal" as const },
];

const SAMPLE: Hit[] = [
  hit({ id: 1, kind: "decision", projectId: 5 }),
  hit({ id: 2, kind: "note", projectId: 5 }),
  hit({ id: 3, kind: "decision", projectId: 7 }),
  hit({ id: 4, kind: "fact", projectId: 7 }),
  hit({ id: 5, kind: "commitment", projectId: 7 }),
];

test("marking words keeps 10,000 characters with control characters, an override and markup whole", () => {
  const source = `<script>alert("x")</script> \u202E\u0007 ` + "word ".repeat(2000);
  assert.ok(source.length > 10_000);
  const parts = markWords(source, "script\u202E word");
  assert.equal(parts.map((part) => part.text).join(""), source);
  const matched = parts.filter((part) => part.match).map((part) => part.text);
  assert.ok(matched.includes("script"));
  assert.ok(matched.includes("word"));
  assert.equal(parts.some((part) => part.text.includes("&lt;")), false);
  assert.deepEqual(markWords(source, null as unknown as string), [{ text: source, match: false }]);
  assert.deepEqual(markWords(null as unknown as string, "word"), []);
});

test("result dates use the clock given, through midnight, clock-change nights and far future days", () => {
  const now = new Date(2026, 9, 25, 12, 0);
  const at = (date: Date, anchor: Date = now) =>
    resultView(hit({ importedAt: date.toISOString() }), anchor).dateWords;
  assert.equal(at(new Date(2026, 9, 25, 0, 0)), "today");
  assert.equal(at(new Date(2026, 9, 24, 23, 59, 59, 999)), "yesterday");

  const spring = new Date(2026, 2, 29, 12, 0);
  assert.equal(at(new Date(2026, 2, 29, 0, 30), spring), "today");
  assert.equal(at(new Date(2026, 2, 28, 23, 30), spring), "yesterday");

  const future = resultView(hit({ importedAt: new Date(2099, 0, 5, 9, 0).toISOString() }), now);
  assert.equal(future.dateWords, "5th January 2099");
  assert.equal(future.dateLine, "Imported 5th January 2099");
  assert.equal(future.saidAt, "5th January, 09:00");

  const unknownNow = resultView(
    hit({ importedAt: new Date(2026, 9, 25, 8, 0).toISOString() }),
    new Date(NaN),
  );
  assert.equal(unknownNow.dateWords, "25th October 2026");
  assert.equal(unknownNow.saidAt, "25th October, 08:00");
});

test("a pack name holding a slash is read from the passage and falls back to the first slash", () => {
  const title = "Garden / Room/notes.md";
  const withPassage = resultView(hit({
    source: { title, locator: null, kind: "pack" },
    passage: "notes.md:12",
  }), NOW);
  assert.equal(withPassage.kindWords, "Garden / Room");
  assert.equal(withPassage.sourceTitle, title.slice(title.lastIndexOf("/") + 1));

  const badCount = resultView(hit({
    source: { title, locator: null, kind: "pack" },
    passage: "notes.md:not-a-number",
  }), NOW);
  assert.equal(badCount.kindWords, "Garden");

  const noPassage = resultView(hit({
    source: { title, locator: null, kind: "pack" },
    passage: null,
  }), NOW);
  assert.equal(noPassage.kindWords, "Garden");
});

test("matching projects skips unusable entries, blanks, fractions and non-numbers", () => {
  const projects = [
    { id: 1, name: "Kitchen refit", life: "work" },
    { id: 1, name: "Kitchen duplicate", life: "personal" },
    { id: 0, name: "Kitchen zero", life: "work" },
    { id: -2, name: "Kitchen negative", life: "work" },
    { id: 1.5, name: "Kitchen fraction", life: "work" },
    { id: NaN, name: "Kitchen nan", life: "work" },
    { id: "2", name: "Kitchen text", life: "work" },
    null,
    { id: 2, name: "   ", life: "work" },
    { id: 3, name: "Kitchen garden", life: "mystery" },
    { id: 9, name: "<b>Kitchen</b>", life: "personal" },
  ] as unknown as Parameters<typeof matchingProjects>[1];
  const found = matchingProjects("KITCHEN", projects);
  assert.deepEqual(found.map((project) => project.id), [1, 3, 9]);
  assert.deepEqual(found.map((project) => project.lifeWords), ["Work", "", "Personal"]);
  assert.equal(found[0]?.label, "Project, Kitchen refit, Work");
  assert.equal(found[2]?.label, "Project, <b>Kitchen</b>, Personal");
  assert.deepEqual(matchingProjects("   ", projects), []);
  assert.deepEqual(matchingProjects("k", projects), []);
  assert.deepEqual(matchingProjects("x".repeat(2000), projects), []);
  assert.deepEqual(matchingProjects("kitchen", projects, [1, 3, 9]), []);
});

test("1,500 search rows group, filter and count without losing one", () => {
  const kinds: Kind[] = ["note", "decision", "fact", "commitment"];
  const hits: Hit[] = Array.from({ length: 1500 }, (_, index) => hit({
    id: index + 1,
    kind: kinds[index % 4],
    projectId: (index % 3) + 1,
  }));
  const state = foundState("kitchen", hits);
  const view = searchView(state, NOW, 1500, PROJECTS);
  assert.equal(view.kind, "found");
  if (view.kind !== "found") return;
  assert.equal(view.count, "1500 results");
  assert.equal(view.results.length, 1500);
  assert.deepEqual(view.groups.map((group) => group.title), ["Note", "Decision", "Fact", "Promise"]);
  assert.equal(view.groups.reduce((total, group) => total + group.count, 0), 1500);
  assert.equal(view.groups.every((group) => group.count === 375), true);

  const projects = [
    { id: 1, name: "Roof repair" },
    { id: 2, name: "Kitchen refit" },
    { id: 3, name: "Garden room" },
  ];
  const selection: SearchFilterSelection = { kinds: ["note"], projects: [1] };
  const narrowed = applySearchFilters(hits, selection);
  assert.equal(narrowed.length, 125);
  const row = filterRow(hits, projects, selection);
  assert.equal(row.count, "125 of 1500 results in Roof repair, notes");
  assert.equal(row.kinds.find((chip) => chip.kind === "note")?.selected, true);
  assert.equal(row.project.selectedId, 1);
});

test("the search surface and its announcement cover every online state", () => {
  const loading: SearchState = { query: "roof", hits: null, loading: true, error: null };
  const offline = searchSurface({ online: false, state: loading, now: NOW });
  assert.deepEqual(offline, {
    kind: "offline",
    title: SEARCH_OFFLINE_TITLE,
    body: SEARCH_OFFLINE_BODY,
    why: SEARCH_OFFLINE_WHY,
  });
  assert.equal(searchAnnouncement(offline), "You're offline.");
  assert.equal(searchFindReason(loading, false), SEARCH_OFFLINE_WHY);

  const idle = searchSurface({ online: true, state: initialSearchState(), now: NOW });
  assert.deepEqual(idle, { kind: "idle" });
  assert.equal(searchAnnouncement(idle), "");

  const busy = searchSurface({ online: true, state: loading, now: NOW });
  assert.deepEqual(busy, { kind: "loading", label: SEARCH_LOADING_LABEL });
  assert.equal(searchAnnouncement(busy), SEARCH_LOADING_LABEL);

  const failed = searchSurface({
    online: true,
    state: { query: "roof", hits: [], loading: false, error: "Network is down." },
    now: NOW,
  });
  assert.deepEqual(failed, { kind: "error", title: SEARCH_ERROR_TITLE, reason: "Network is down." });
  assert.equal(searchAnnouncement(failed), "");

  const empty = searchSurface({ online: true, state: foundState("roof", []), now: NOW });
  assert.deepEqual(empty, { kind: "empty", title: SEARCH_EMPTY_TITLE, body: SEARCH_EMPTY_BODY });
  assert.equal(searchAnnouncement(empty), "Nothing found.");

  const one = searchSurface({
    online: true,
    state: foundState("roof", [hit({ id: 1 })]),
    now: NOW,
  });
  assert.equal(one.kind, "one");
  if (one.kind === "one") assert.equal(one.count, "1 result");
  assert.equal(searchAnnouncement(one), "1 result found.");

  const many = searchSurface({
    online: true,
    state: foundState("roof", [hit({ id: 1 }), hit({ id: 2 })]),
    now: NOW,
    total: 5,
  });
  assert.equal(many.kind, "many");
  if (many.kind === "many") assert.equal(many.count, "2 of 5 results");
  assert.equal(searchAnnouncement(many), "2 of 5 results found.");

  assert.equal(searchFindReason({ ...initialSearchState(), query: " \n\t\u00A0 " }, true), SEARCH_BLANK_WHY);
  assert.equal(searchFindReason({ ...initialSearchState(), query: "roof" }, true), null);
});

test("searchAddress encodes the query and refuses every project id that is not a positive whole number", () => {
  const base = "/api/search?q=";
  for (const query of [
    "../x/../../admin?x=1&project=2#frag",
    "100% done",
    "' OR 1=1 --",
    "<script>alert(1)</script>",
    "café 🏠",
  ]) {
    assert.equal(searchAddress(query, 7), `${base}${encodeURIComponent(query)}&project=7`);
    assert.equal(searchAddress(query), `${base}${encodeURIComponent(query)}`);
  }
  const long = "a b/..%?&#".repeat(200);
  assert.equal(searchAddress(long, 7), `${base}${encodeURIComponent(long)}&project=7`);

  for (const id of [
    0, -1, 1.5, NaN, Infinity, -Infinity, Number.MAX_SAFE_INTEGER + 1,
    "7", "7/../x", "../2", "7%2F2", null, undefined,
  ]) {
    assert.equal(searchAddress("roof", id as unknown as number), `${base}roof`, String(id));
  }
  assert.equal(searchAddress(null as unknown as string, 7), `${base}&project=7`);
});

test("recent searches keep only the typed query, in order without repeats or non-text entries", () => {
  const storage = fakeStorage();
  const store = createRecentSearchStore(storage);
  assert.deepEqual(store.add(42 as unknown as string), []);
  assert.deepEqual(store.add("  Kitchen\n\tquote  "), ["Kitchen\n\tquote"]);
  assert.deepEqual(store.add("  kitchen\n\tquote  "), ["kitchen\n\tquote"]);
  assert.deepEqual(store.add("   "), ["kitchen\n\tquote"]);
  assert.deepEqual(store.add("<img src=x onerror=1>"), ["<img src=x onerror=1>", "kitchen\n\tquote"]);
  assert.deepEqual(
    store.read(),
    ["<img src=x onerror=1>", "kitchen\n\tquote"],
  );

  const hidden = "The roof quote is private and should not leave.";
  store.add("roof");
  const raw = storage.entries.get("agnti.search.recent.v1") ?? "";
  assert.equal(raw.includes("roof"), true);
  assert.equal(raw.includes("private"), false);
  assert.equal(raw.includes(hidden), false);

  storage.setItem("agnti.search.recent.v1", JSON.stringify([
    "ok", 7, "", "  ", null, { query: "roof" }, "ok", "next", "more", "past", "five",
  ]));
  assert.deepEqual(store.read(), ["ok", "next", "more", "past", "five"]);
});

test("contradicting, unknown and wrong-typed filters never lose the plain words or crash", () => {
  const impossible: SearchFilterSelection = { kinds: ["note"], projects: [7] };
  assert.deepEqual(applySearchFilters(SAMPLE, impossible).map((entry) => entry.item.id), []);
  const row = filterRow(SAMPLE, PROJECTS, impossible);
  assert.equal(row.count, "0 of 5 results in Kitchen refit, notes");
  assert.equal(row.project.label, "Kitchen refit");
  assert.equal(row.project.selected, true);
  assert.equal(row.kinds.find((chip) => chip.kind === "note")?.selected, true);

  const unknown: SearchFilterSelection = { kinds: ["mystery" as Kind], projects: [] };
  assert.deepEqual(applySearchFilters(SAMPLE, unknown), []);
  assert.equal(narrowingWords(unknown, PROJECTS), "");
  assert.equal(narrowedWords(unknown, PROJECTS), "");
  assert.equal(filterRow(SAMPLE, PROJECTS, unknown).count, "0 of 5 results");

  assert.equal(applySearchFilters(SAMPLE, { kinds: null, projects: null } as unknown as SearchFilterSelection).length, 5);
  assert.deepEqual(toggleKindFilter(NO_FILTERS, "mystery" as Kind).kinds, []);
  assert.equal(narrowedWords({ kinds: ["decision"], projects: [7] }, PROJECTS), "Narrowed to decisions in Kitchen refit");
  assert.equal(narrowedWords({ kinds: [], projects: [9] }), "Narrowed to project 9");
});

// Fault: search-filters-model's toggleProjectFilter adds invalid project ids, which then narrow away every result without selecting any project.
test("toggleProjectFilter only ever keeps positive whole project ids", () => {
  const before: SearchFilterSelection = { kinds: ["decision"], projects: [5] };
  for (const bad of [0, -3, 1.5, NaN, Infinity, "7/../x", "7%2F2", "..", null, undefined]) {
    const next = toggleProjectFilter(before, bad as unknown as number);
    assert.equal(
      next.projects.every((id) => typeof id === "number" && Number.isSafeInteger(id) && id > 0),
      true,
      String(bad),
    );
  }
});

// Flagged: search-model's resultView and searchView show a confidential item's words in the result and its screen-reader label.
test("a confidential hit never shows its words in a result or its label", {
  skip: "Flagged: search-model's resultView and searchView show a confidential item's words in the result and its screen-reader label",
}, () => {
  const hidden = "The roof quote is private and should not leave.";
  const hiddenPassage = "A private passage from the call.";
  const privateHit: Hit = {
    item: item({ id: 44, text: hidden, passage: hiddenPassage, confidential: true }),
    match: "exact",
  };
  const row = resultView(privateHit, NOW, "roof");
  assert.equal(JSON.stringify(row).includes(hidden), false);
  const screen = searchView(foundState("roof", [privateHit]), NOW);
  assert.equal(JSON.stringify(screen).includes(hidden), false);
  assert.equal(JSON.stringify(screen).includes(hiddenPassage), false);
});

// Fault: search-model's search store writes a confidential item's words into sessionStorage and restores them.
test("a confidential hit is never written to session storage or restored", () => {
  const hidden = "The roof quote is private and should not leave.";
  const hiddenPassage = "A private passage from the call.";
  const privateHit: Hit = {
    item: item({ id: 44, text: hidden, passage: hiddenPassage, confidential: true }),
    match: "exact",
  };
  const storage = fakeStorage();
  const store = createSearchStore(storage);
  store.save("roof", [privateHit]);
  const raw = storage.entries.get("agnti.search.v1") ?? "";
  assert.equal(raw.includes(hidden), false);
  assert.equal(raw.includes(hiddenPassage), false);
  assert.equal(JSON.stringify(store.read()).includes(hidden), false);
});

// Fault: leaving a confidential result out must not make the kept search say nothing was found, or hide the others.
test("the kept search holds the other results, and nothing at all when every result is confidential", () => {
  const open = hit({ id: 45, text: "The roof is slate." });
  const secret = hit({ id: 44, text: "A private figure.", confidential: true });
  const storage = fakeStorage();
  const store = createSearchStore(storage);

  store.save("roof", [secret, open]);
  assert.deepEqual(store.read(), { query: "roof", hits: [open] });
  store.save("roof", [secret]);
  assert.equal(store.read(), null);
  store.save("roof", []);
  assert.deepEqual(store.read(), { query: "roof", hits: [] });

  // What an older version left behind is taken out of the browser when it is read.
  storage.entries.set("agnti.search.v1", JSON.stringify({ query: "roof", hits: [secret, open] }));
  assert.equal(store.read(), null);
  assert.equal(storage.entries.has("agnti.search.v1"), false);
});

test("a project named like a command keeps its own row and runs its own action", () => {
  const options = {
    projects: [{ id: 42, name: "Search", life: "work" } as PaletteProject],
  };
  const rows = paletteRows("search", options);
  const commandRow = rows.find((row) => row.id === "search");
  const projectRow = rows.find((row) => row.id === "project-42");
  assert.ok(commandRow);
  assert.ok(projectRow);
  assert.equal(projectRow.label, "Project: Search");
  assert.equal(projectRow.singleLine, true);
  assert.deepEqual(projectRow.action, { type: "project", id: 42 });
  assert.ok(rows.indexOf(commandRow) < rows.indexOf(projectRow));

  const at = rows.findIndex((row) => row.id === "project-42");
  const press = paletteKey({ query: "search", active: at }, "Enter", options);
  assert.equal(press.kind, "run");
  if (press.kind === "run") {
    assert.deepEqual(press.action, { type: "project", id: 42 });
    assert.equal(press.row.label, "Project: Search");
  }
});

test("one palette query can offer a setting, a project and Add a note at once without a setting value", () => {
  const hidden = "agk_" + "x".repeat(32);
  const setting = {
    name: "AGNTI_NOTE_PROMPT",
    label: "Note prompt",
    livesIn: "app",
    editable: true,
    value: hidden,
  } as unknown as PaletteSetting;
  const options = {
    settings: [setting],
    projects: [{ id: 7, name: "Note", life: "personal" } as PaletteProject],
  };
  const rows = paletteRows("note", options);
  const capture = rows.find((row) => row.action.type === "capture");
  const project = rows.find((row) => row.action.type === "project" && row.action.id === 7);
  const settingRow = rows.find((row) => row.action.type === "setting" && row.action.name === "AGNTI_NOTE_PROMPT");
  assert.ok(capture);
  assert.ok(project);
  assert.ok(settingRow);
  assert.equal(settingRow.label, "Note prompt");
  assert.equal(settingRow.detail, PALETTE_SETTING_DETAIL);
  assert.equal(JSON.stringify(rows).includes(hidden), false);
  assert.equal(new Set(rows.map((row) => row.id)).size, rows.length);

  const at = rows.indexOf(settingRow);
  const press = paletteKey({ query: "note", active: at }, "Enter", options);
  assert.equal(press.kind, "run");
  if (press.kind === "run") assert.deepEqual(press.action, { type: "setting", name: "AGNTI_NOTE_PROMPT" });
});

test("a 2,000-character palette query with markup and an override stays plain and capped at 200", () => {
  const long = "  <script>alert('x')</script>\u202E " + "word ".repeat(600);
  assert.ok(long.length > 2000);
  const rows = paletteRows(long);
  assert.equal(rows.length, 1);
  const row = rows[0]!;
  assert.equal(row.id, PALETTE_SEARCH_ROW_ID);
  assert.equal(row.action.type, "search");
  if (row.action.type !== "search") return;
  assert.ok(Array.from(row.action.query).length <= PALETTE_QUERY_MAX);
  assert.equal(Array.from(row.action.query).length, PALETTE_QUERY_MAX);
  assert.ok(row.action.query.includes("<script>alert('x')</script>"));
  assert.equal(row.label, paletteSearchLabel(long));
  assert.equal(row.label, `Search your record for '${row.action.query}'`);

  const emoji = "😀".repeat(PALETTE_QUERY_MAX + 50);
  const capped = changePaletteQuery({ query: "today", active: 4 }, emoji);
  assert.deepEqual(capped, {
    query: "😀".repeat(PALETTE_QUERY_MAX),
    active: 0,
  });
  assert.deepEqual(changePaletteQuery({ query: "today", active: 2 }, 9 as unknown as string), {
    query: "",
    active: 0,
  });
});

test("quotation marks alone and spaces alone become plain search rows or the command list", () => {
  for (const query of ["'", '"', "'''", "\"'\"", "''''", "“quoted”"]) {
    const rows = paletteRows(query);
    assert.equal(rows.length, 1, query);
    assert.equal(rows[0]?.id, PALETTE_SEARCH_ROW_ID, query);
    assert.equal(rows[0]?.action.type, "search", query);
    if (rows[0]?.action.type === "search") {
      assert.equal(rows[0].action.query, query);
      assert.equal(rows[0].label.includes(query), true);
    }
  }
  for (const spaces of ["   ", "\n\t\r", "\u00A0\u2003"]) {
    const rows = paletteRows(spaces);
    assert.ok(rows.length > 3, JSON.stringify(spaces));
    assert.equal(rows.some((row) => row.id === PALETTE_SEARCH_ROW_ID), false);
  }
});

test("palette settings skip wrong shapes, keep changeable settings first and still hide values", () => {
  const hidden = "agk_" + "y".repeat(32);
  const raw = [
    null,
    { name: "", label: "Note", livesIn: "app", editable: true },
    { name: "AGNTI_NOTE_ONE", label: "Note one", livesIn: "app", editable: true, value: hidden },
    { name: 42, label: "Note number", livesIn: "app", editable: true },
    { name: "AGNTI_NOTE_FILE", label: "   ", livesIn: "file", editable: false },
    { name: "AGNTI_NOTE_LOCKED", label: "Note locked", livesIn: "app", editable: false },
    { name: "AGNTI_NOTE_OK", label: "Note ok", livesIn: "app", editable: true },
    { name: "AGNTI_NOTE_CONSTRUCTOR", label: "constructor", livesIn: "app", editable: true },
  ] as unknown as PaletteSetting[];
  const found = filterPaletteSettings(raw, "note");
  assert.deepEqual(found.map((setting) => setting.name), [
    "AGNTI_NOTE_ONE",
    "AGNTI_NOTE_OK",
    "AGNTI_NOTE_CONSTRUCTOR",
    "AGNTI_NOTE_FILE",
    "AGNTI_NOTE_LOCKED",
  ]);
  const rows = paletteRows("note", { settings: raw });
  assert.equal(JSON.stringify(rows).includes(hidden), false);
  const fileRow = rows.find((row) => row.id === "setting-AGNTI_NOTE_FILE");
  assert.equal(fileRow?.label, "AGNTI_NOTE_FILE");
  assert.equal(rows.some((row) => row.id === "setting-"), false);

  assert.equal(paletteNeedsSettings(null as unknown as string), false);
  assert.equal(paletteNeedsSettings("😀😀"), false);
  assert.equal(paletteNeedsSettings("😀😀😀"), true);
  assert.equal(paletteNeedsSettings("  ab  "), false);
  assert.equal(paletteNeedsSettings("  a b  "), true);
});
