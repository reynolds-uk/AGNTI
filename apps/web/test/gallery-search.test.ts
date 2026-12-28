import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  filterTargets,
  keptSearch,
  projects,
  queries,
  recentSearches,
  states,
} from "../src/gallery/search-data.ts";
import { fetchFromGallery } from "../src/gallery/fake-fetch.ts";
import { api } from "../src/api.ts";
import type { Hit, Project } from "../src/api.ts";
import {
  NO_FILTERS,
  applySearchFilters,
  filterRow,
  kindChips,
  narrowedWords,
  projectChips,
} from "../src/search-filters-model.ts";
import {
  SEARCH_EMPTY_BODY,
  SEARCH_EMPTY_TITLE,
  SEARCH_ERROR_TITLE,
  SEARCH_LOADING_LABEL,
  SEARCH_OFFLINE_BODY,
  SEARCH_OFFLINE_TITLE,
  SEARCH_OFFLINE_WHY,
  SEARCH_QUERY_MAX,
  initialSearchState,
  resultView,
  searchReducer,
  searchSurface,
} from "../src/search-model.ts";
import type { SearchSurfaceState } from "../src/search-model.ts";

type GalleryState = (typeof states)[number];
type Replies = GalleryState["replies"];
type Reply = Replies[string];

const SEARCH_KEY = "GET /api/search";
const PROJECTS_KEY = "GET /api/projects";
const NOW = new Date("2026-12-26T12:00:00.000Z");

const STATE_NAMES = [
  "Before typing",
  "Recent searches",
  "Last search kept",
  "Searching",
  "Nothing found",
  "One result",
  "Twenty results",
  "Project found by name",
  "Narrowed to decisions",
  "Narrowed to a project",
  "Long titles",
  "Query past the limit",
  "Error",
  "Offline",
];

const EXPECTED_KINDS: Record<string, SearchSurfaceState["kind"]> = {
  "Before typing": "idle",
  "Recent searches": "idle",
  "Last search kept": "many",
  Searching: "loading",
  "Nothing found": "empty",
  "One result": "one",
  "Twenty results": "many",
  "Project found by name": "many",
  "Narrowed to decisions": "many",
  "Narrowed to a project": "many",
  "Long titles": "many",
  "Query past the limit": "error",
  Error: "error",
  Offline: "offline",
};

const EXPECTED_REPLIES: Record<string, string[]> = {
  "Before typing": [],
  "Recent searches": [],
  "Last search kept": [PROJECTS_KEY],
  Searching: [SEARCH_KEY],
  "Nothing found": [SEARCH_KEY],
  "One result": [SEARCH_KEY],
  "Twenty results": [SEARCH_KEY, PROJECTS_KEY],
  "Project found by name": [SEARCH_KEY, PROJECTS_KEY],
  "Narrowed to decisions": [SEARCH_KEY, PROJECTS_KEY],
  "Narrowed to a project": [SEARCH_KEY, PROJECTS_KEY],
  "Long titles": [SEARCH_KEY, PROJECTS_KEY],
  "Query past the limit": [SEARCH_KEY],
  Error: [SEARCH_KEY],
  Offline: [SEARCH_KEY],
};

const KINDS = ["fact", "decision", "commitment", "note"];
const ORIGINS = ["said", "inferred", "checked"];
const MATCHES = ["exact", "words"];
const HIT_FIELDS = ["item", "match"];
const ITEM_FIELDS = [
  "id",
  "projectId",
  "kind",
  "text",
  "origin",
  "passage",
  "importedAt",
  "retractedAt",
  "source",
];
const SOURCE_FIELDS = ["title", "locator", "kind"];

function stateNamed(name: string): GalleryState {
  const found = states.find((item) => item.state === name);
  if (!found) throw new Error(`missing search gallery state: ${name}`);
  return found;
}

function selectionFor(name: string) {
  const target = filterTargets[name];
  if (!target) throw new Error(`missing filter target: ${name}`);
  const ids = target.selection.projects.map((projectName) => {
    const project = projects.find((item) => item.name === projectName);
    if (!project) throw new Error(`missing search gallery project: ${projectName}`);
    return project.id;
  });
  return { kinds: [...target.selection.kinds], projects: ids };
}

function standIn(replies: Replies): typeof fetch {
  return ((input: RequestInfo | URL, init?: RequestInit) =>
    fetchFromGallery(replies, input, init)) as typeof fetch;
}

function exactKeys(value: unknown, expected: string[], label: string): void {
  assert.ok(typeof value === "object" && value !== null && !Array.isArray(value), label);
  assert.deepEqual(
    Object.keys(value as Record<string, unknown>).sort(),
    [...expected].sort(),
    label,
  );
}

async function outcome(promise: Promise<unknown>): Promise<string> {
  return Promise.race([
    promise.then(() => "settled", () => "rejected"),
    Promise.resolve("pending"),
  ]);
}

async function readSearch(
  query: string,
  replies: Replies,
): Promise<{ hits: Hit[] | null; error: string | null }> {
  const original = globalThis.fetch;
  globalThis.fetch = standIn(replies);
  try {
    const reply = await api.search(query);
    return { hits: reply.hits, error: null };
  } catch (error) {
    return {
      hits: null,
      error: error instanceof Error && error.message ? error.message : "Unknown error.",
    };
  } finally {
    globalThis.fetch = original;
  }
}

async function searchWaiting(query: string, replies: Replies): Promise<string> {
  const originalFetch = globalThis.fetch;
  const originalTimeout = globalThis.setTimeout;
  globalThis.fetch = standIn(replies);
  globalThis.setTimeout = (() => 0) as unknown as typeof setTimeout;
  let call: Promise<unknown>;
  try {
    call = api.search(query);
  } finally {
    globalThis.setTimeout = originalTimeout;
    globalThis.fetch = originalFetch;
  }
  return outcome(call);
}

function projectsFor(state: GalleryState): Project[] {
  const reply = state.replies[PROJECTS_KEY];
  if (!reply || "wait" in reply || "fail" in reply || reply.status !== 200) return [];
  return (reply.body as { projects: Project[] }).projects;
}

async function surfaceFor(state: GalleryState): Promise<SearchSurfaceState> {
  const query = queries[state.state];
  if (query === undefined) throw new Error(`missing search query: ${state.state}`);
  const projects = projectsFor(state);

  if (state.state === "Last search kept") {
    const search = initialSearchState({ query: keptSearch.query, hits: keptSearch.hits });
    return searchSurface({ online: true, state: search, now: NOW, projects });
  }

  const reply = state.replies[SEARCH_KEY];
  if (query === "" && reply === undefined) {
    return searchSurface({ online: true, state: initialSearchState(), now: NOW, projects });
  }
  if (!reply) throw new Error(`missing search reply: ${state.state}`);

  if ("wait" in reply) {
    let search = searchReducer(initialSearchState(), { type: "query", value: query });
    search = searchReducer(search, { type: "start" });
    return searchSurface({ online: true, state: search, now: NOW, projects });
  }
  if ("fail" in reply) {
    const search = searchReducer(initialSearchState(), { type: "query", value: query });
    return searchSurface({ online: false, state: search, now: NOW, projects });
  }

  const read = await readSearch(query, state.replies);
  if (query === "") {
    if (read.error !== null) throw new Error(read.error);
    return searchSurface({ online: true, state: initialSearchState(), now: NOW, projects });
  }

  let search = searchReducer(initialSearchState(), { type: "query", value: query });
  search = searchReducer(search, { type: "start" });
  const total = (read.hits ?? []).length;
  if (read.error !== null) {
    search = searchReducer(search, { type: "failed", error: read.error });
  } else {
    const target = filterTargets[state.state];
    const hits = target ? applySearchFilters(read.hits ?? [], selectionFor(state.state)) : read.hits ?? [];
    search = searchReducer(search, { type: "found", hits });
  }
  return searchSurface({
    online: true,
    state: search,
    now: NOW,
    total,
    projects,
    chosenProjects: filterTargets[state.state] ? selectionFor(state.state).projects : [],
  });
}

test("the search gallery lists the fourteen named states with plain notes and reply keys", () => {
  assert.equal(states.every((state) => state.surface === "Search"), true);
  assert.deepEqual(states.map((state) => state.state), STATE_NAMES);
  for (const state of states) {
    assert.equal(typeof state.note, "string", state.state);
    assert.match(state.note ?? "", /^[A-Z].*\.$/, state.state);
    assert.doesNotMatch(state.note ?? "", /!/, state.state);
    for (const key of Object.keys(state.replies)) {
      assert.ok(key === SEARCH_KEY || key === PROJECTS_KEY, `${state.state}: ${key}`);
    }
    assert.equal(typeof queries[state.state], "string", state.state);
  }
});

test("before typing has no reply to ask for and the model stays idle with a blank query", async () => {
  const state = stateNamed("Before typing");
  assert.equal(queries[state.state], "");
  assert.deepEqual(Object.keys(state.replies), []);
  const surface = await surfaceFor(state);
  assert.equal(surface.kind, "idle");
});

test("last search kept restores the saved words and results without asking search again", async () => {
  const state = stateNamed("Last search kept");
  assert.equal(queries[state.state], keptSearch.query);
  assert.deepEqual(Object.keys(state.replies), [PROJECTS_KEY]);
  const surface = await surfaceFor(state);
  assert.equal(surface.kind, "many");
  if (surface.kind !== "many") throw new Error("expected many");
  assert.equal(surface.count, "2 results");
  assert.deepEqual(
    surface.results.map((result) => result.text),
    keptSearch.hits.map((hit) => hit.item.text),
  );
});

test("searching leaves the fetch and the api reader waiting and the model loading", async () => {
  const state = stateNamed("Searching");
  const reply = state.replies[SEARCH_KEY];
  assert.ok(reply && "wait" in reply);
  assert.equal(
    await outcome(fetchFromGallery(state.replies, `/api/search?q=${encodeURIComponent(queries[state.state])}`, { method: "GET" })),
    "pending",
  );
  assert.equal(await searchWaiting(queries[state.state], state.replies), "pending");
  const surface = await surfaceFor(state);
  assert.equal(surface.kind, "loading");
  if (surface.kind !== "loading") throw new Error("expected loading");
  assert.equal(surface.label, SEARCH_LOADING_LABEL);
});

test("nothing found reads no hits and reaches the empty state with Ask in Chat", async () => {
  const state = stateNamed("Nothing found");
  const read = await readSearch(queries[state.state], state.replies);
  assert.equal(read.error, null);
  assert.deepEqual(read.hits, []);
  const surface = await surfaceFor(state);
  assert.equal(surface.kind, "empty");
  if (surface.kind !== "empty") throw new Error("expected empty");
  assert.equal(surface.title, SEARCH_EMPTY_TITLE);
  assert.equal(surface.body, SEARCH_EMPTY_BODY);
  assert.match(surface.body, /Chat/);
});

test("one result reads its decision, date and source and reaches the one state", async () => {
  const state = stateNamed("One result");
  const read = await readSearch(queries[state.state], state.replies);
  assert.equal(read.error, null);
  assert.equal(read.hits?.length, 1);
  const only = read.hits?.[0];
  if (!only) throw new Error("expected one hit");
  assert.equal(only.item.kind, "decision");
  assert.equal(resultView(only, NOW).kindWords, "Decision");
  assert.ok(resultView(only, NOW).dateWords.length > 0);

  const surface = await surfaceFor(state);
  assert.equal(surface.kind, "one");
  if (surface.kind !== "one") throw new Error("expected one");
  assert.equal(surface.count, "1 result");
  assert.equal(surface.results.length, 1);
  assert.equal(surface.results[0]?.kindWords, "Decision");
  assert.equal(surface.results[0]?.sourceTitle, "Roof repair");
  assert.ok(surface.results[0]?.dateWords.length);
});

test("twenty results read every kind with dates and projects and reach the many state", async () => {
  const state = stateNamed("Twenty results");
  const read = await readSearch(queries[state.state], state.replies);
  assert.equal(read.error, null);
  const hits = read.hits ?? [];
  assert.equal(hits.length, 20);
  assert.equal(new Set(hits.map((hit) => hit.item.id)).size, 20);
  assert.deepEqual(
    [...new Set(hits.map((hit) => hit.item.kind))].sort(),
    [...KINDS].sort(),
  );

  const projectNames = new Set(hits.map((hit) => hit.item.source.title.split("/")[0]?.trim()));
  assert.ok(projectNames.size >= 6, `expected varied projects, got ${projectNames.size}`);
  assert.equal(projectNames.has(""), false);

  const dates = new Set(hits.map((hit) => hit.item.importedAt));
  assert.ok(dates.size >= 10, `expected varied dates, got ${dates.size}`);
  for (const hit of hits) {
    assert.ok(Number.isFinite(Date.parse(hit.item.importedAt)), hit.item.text);
  }

  const surface = await surfaceFor(state);
  assert.equal(surface.kind, "many");
  if (surface.kind !== "many") throw new Error("expected many");
  assert.equal(surface.count, "20 results");
  assert.equal(surface.results.length, 20);
  for (const result of surface.results) {
    assert.ok(result.dateWords.length > 0, result.text);
    assert.ok(result.kindWords.length > 0, result.text);
  }
});

test("the project found by name state puts the project above its results", async () => {
  const state = stateNamed("Project found by name");
  assert.equal(queries[state.state], "kitchen");
  const surface = await surfaceFor(state);
  assert.equal(surface.kind, "many");
  if (surface.kind !== "many") throw new Error("expected many");
  assert.equal(surface.projects.some((project) => project.name === "Kitchen refit"), true);
  assert.equal(surface.projects.some((project) => project.lifeWords === "Work"), true);
  assert.equal(surface.count, "2 results");
  assert.equal(surface.results.length, 2);
  const searchSource = readFileSync(new URL("../src/screens/Search.tsx", import.meta.url), "utf8");
  assert.match(searchSource, /SEARCH_PROJECTS_TITLE[\s\S]*?surface\.groups\.map/);
});

test("the gallery has a long titles state and a single item state", async () => {
  const long = stateNamed("Long titles");
  const readLong = await readSearch(queries[long.state] ?? "", long.replies);
  assert.equal(readLong.error, null);
  const hits = readLong.hits ?? [];
  assert.ok(hits.length >= 2);
  assert.equal(hits.some((hit) => hit.item.text.length > 60), true);
  assert.equal(hits.some((hit) => hit.item.source.title.length > 60), true);

  const single = stateNamed("One result");
  const readSingle = await readSearch(queries[single.state] ?? "", single.replies);
  assert.equal(readSingle.error, null);
  assert.equal(readSingle.hits?.length, 1);
});

test("results are grouped by kind with true counts and matching words marked", async () => {
  const state = stateNamed("Twenty results");
  const surface = await surfaceFor(state);
  assert.equal(surface.kind, "many");
  if (surface.kind !== "many") throw new Error("expected many");
  assert.equal(
    surface.groups.reduce((total, group) => total + group.results.length, 0),
    surface.results.length,
  );
  for (const group of surface.groups) {
    assert.equal(group.count, group.results.length);
    assert.equal(group.results.every((result) => result.kindWords === group.title), true);
  }
  assert.deepEqual(
    surface.groups.map((group) => group.title).sort(),
    [...new Set(surface.results.map((result) => result.kindWords))].sort(),
  );
  assert.equal(
    surface.groups.some((group) => group.results.some((result) => result.textParts.some((part) => part.match))),
    true,
  );
});

test("a query past the limit is refused with plain server words and clipped by the reducer", async () => {
  const state = stateNamed("Query past the limit");
  const query = queries[state.state];
  if (query === undefined) throw new Error("missing long query");
  assert.ok([...query].length > SEARCH_QUERY_MAX);
  const clipped = searchReducer(initialSearchState(), { type: "query", value: query });
  assert.equal([...clipped.query].length, SEARCH_QUERY_MAX);

  const read = await readSearch(query, state.replies);
  assert.equal(read.hits, null);
  assert.equal(read.error, "Search must be 200 characters or fewer");

  const surface = await surfaceFor(state);
  assert.equal(surface.kind, "error");
  if (surface.kind !== "error") throw new Error("expected error");
  assert.equal(surface.title, SEARCH_ERROR_TITLE);
  assert.equal(surface.reason, "Search must be 200 characters or fewer");
});

test("the error reply is refused by the reader and reaches the error state with its reason", async () => {
  const state = stateNamed("Error");
  const reply = state.replies[SEARCH_KEY];
  if (!reply || "wait" in reply || "fail" in reply) throw new Error("expected a status reply");
  assert.ok(reply.status >= 400);
  const body = reply.body as { error: string };
  const read = await readSearch(queries[state.state], state.replies);
  assert.equal(read.hits, null);
  assert.equal(read.error, body.error);
  const surface = await surfaceFor(state);
  assert.equal(surface.kind, "error");
  if (surface.kind !== "error") throw new Error("expected error");
  assert.equal(surface.title, SEARCH_ERROR_TITLE);
  assert.equal(surface.reason, body.error);
  assert.doesNotMatch(surface.reason, /!/);
});

test("the offline reply fails at fetch and the reader and reaches the offline state", async () => {
  const state = stateNamed("Offline");
  const reply = state.replies[SEARCH_KEY];
  assert.ok(reply && "fail" in reply);
  await assert.rejects(
    fetchFromGallery(state.replies, `/api/search?q=${encodeURIComponent(queries[state.state])}`, { method: "GET" }),
    (error: unknown) => error instanceof TypeError && error.message === "Failed to fetch",
  );
  const read = await readSearch(queries[state.state], state.replies);
  assert.equal(read.hits, null);
  assert.ok(read.error && read.error.length > 0);
  const surface = await surfaceFor(state);
  assert.equal(surface.kind, "offline");
  if (surface.kind !== "offline") throw new Error("expected offline");
  assert.equal(surface.title, SEARCH_OFFLINE_TITLE);
  assert.equal(surface.body, SEARCH_OFFLINE_BODY);
  assert.equal(surface.why, SEARCH_OFFLINE_WHY);
});

test("every reply holds only fields its reader knows and every field it needs", () => {
  for (const state of states) {
    for (const [key, reply] of Object.entries(state.replies)) {
      const label = `${state.state}: ${key}`;
      if (key === PROJECTS_KEY) {
        if ("wait" in reply || "fail" in reply) throw new Error(label);
        assert.equal(reply.status, 200, label);
        exactKeys(reply.body, ["projects"], label);
        const listed = (reply.body as { projects: unknown }).projects;
        assert.ok(Array.isArray(listed), label);
        for (const value of listed) {
          exactKeys(value, ["id", "name", "life"], label);
          const project = value as Record<string, unknown>;
          assert.equal(typeof project.id, "number", label);
          assert.equal(typeof project.name, "string", label);
          assert.ok(project.name !== "", label);
          assert.ok(project.life === "work" || project.life === "personal", label);
        }
        continue;
      }
      assert.equal(key, SEARCH_KEY, label);
      if ("wait" in reply || "fail" in reply) continue;
      assert.equal(typeof reply.status, "number", label);
      if (reply.status >= 400) {
        exactKeys(reply.body, ["error"], label);
        const reason = (reply.body as { error: unknown }).error;
        assert.equal(typeof reason, "string", label);
        assert.ok(typeof reason === "string" && reason.length > 0, label);
        assert.doesNotMatch(String(reason), /!/, label);
        continue;
      }
      assert.equal(reply.status, 200, label);
      exactKeys(reply.body, ["hits"], label);
      const hits = (reply.body as { hits: unknown }).hits;
      assert.ok(Array.isArray(hits), label);
      for (const value of hits) {
        exactKeys(value, HIT_FIELDS, label);
        const hit = value as Record<string, unknown>;
        assert.ok(MATCHES.includes(hit.match as string), label);
        exactKeys(hit.item, ITEM_FIELDS, label);
        const item = hit.item as Record<string, unknown>;
        assert.equal(typeof item.id, "number", label);
        assert.ok(Number.isSafeInteger(item.id) && (item.id as number) > 0, label);
        assert.equal(typeof item.projectId, "number", label);
        assert.ok(Number.isSafeInteger(item.projectId) && (item.projectId as number) > 0, label);
        assert.ok(KINDS.includes(item.kind as string), label);
        assert.equal(typeof item.text, "string", label);
        assert.ok((item.text as string).length > 0, label);
        assert.ok(ORIGINS.includes(item.origin as string), label);
        assert.ok(item.passage === null || typeof item.passage === "string", label);
        assert.equal(typeof item.importedAt, "string", label);
        assert.ok(Number.isFinite(Date.parse(item.importedAt as string)), label);
        assert.ok(item.retractedAt === null || typeof item.retractedAt === "string", label);
        exactKeys(item.source, SOURCE_FIELDS, label);
        const source = item.source as Record<string, unknown>;
        assert.equal(typeof source.title, "string", label);
        assert.ok((source.title as string).length > 0, label);
        assert.ok(source.locator === null || typeof source.locator === "string", label);
        assert.equal(typeof source.kind, "string", label);
        assert.ok((source.kind as string).length > 0, label);
      }
    }
  }
});

test("every state passes through the reader and model to the state it is named for", async () => {
  for (const state of states) {
    const expected = EXPECTED_KINDS[state.state];
    assert.ok(expected, state.state);
    const surface = await surfaceFor(state);
    assert.equal(surface.kind, expected, state.state);
  }
});

test("the narrowed state has a chip count for each kind and shows only decisions when narrowed", async () => {
  const state = stateNamed("Narrowed to decisions");
  const read = await readSearch(queries[state.state] ?? "", state.replies);
  assert.equal(read.error, null);
  const hits = read.hits ?? [];
  assert.ok(hits.length > 0);

  const chips = kindChips(hits, NO_FILTERS);
  assert.deepEqual(chips.map((chip) => chip.label), ["Notes", "Decisions", "Promises", "Sources"]);
  assert.equal(chips.reduce((total, chip) => total + chip.count, 0), hits.length);
  const decisionCount = hits.filter((hit) => hit.item.kind === "decision").length;
  assert.equal(chips.find((chip) => chip.kind === "decision")?.count, decisionCount);

  const narrowed = applySearchFilters(hits, { kinds: ["decision"], projects: [] });
  assert.equal(narrowed.length, decisionCount);
  assert.ok(narrowed.every((hit) => hit.item.kind === "decision"));
  assert.equal(narrowedWords({ kinds: ["decision"], projects: [] }), "Narrowed to decisions");

  const projectList = projectChips(hits, projects, NO_FILTERS);
  assert.ok(projectList.length > 1);
  assert.equal(projectList.reduce((total, project) => total + project.count, 0), hits.length);
  const inProject = applySearchFilters(hits, { kinds: [], projects: [projectList[0].id] });
  assert.equal(inProject.length, projectList[0].count);

  const row = filterRow(hits, projects, selectionFor(state.state));
  assert.equal(row.kinds[0]?.kind, "decision");
  assert.equal(row.kinds[0]?.selected, true);
  assert.equal(row.project.selected, false);
  assert.equal(row.count, `${narrowed.length} of ${hits.length} results in decisions`);
});

test("the narrowed to a project state filters to its project and keeps the other project chips", async () => {
  const state = stateNamed("Narrowed to a project");
  const read = await readSearch(queries[state.state] ?? "", state.replies);
  assert.equal(read.error, null);
  const hits = read.hits ?? [];
  const selection = selectionFor(state.state);
  assert.equal(selection.kinds.length, 0);
  assert.equal(selection.projects.length, 1);
  const projectId = selection.projects[0];
  const project = projects.find((item) => item.id === projectId);
  assert.ok(project);
  assert.equal(filterTargets[state.state]?.chip, project.name);

  const narrowed = applySearchFilters(hits, selection);
  assert.ok(narrowed.length > 0);
  assert.ok(narrowed.length < hits.length);
  assert.ok(narrowed.every((hit) => hit.item.projectId === projectId));
  const chips = projectChips(hits, projects, selection);
  assert.ok(chips.length > 1);
  assert.equal(chips.find((chip) => chip.id === projectId)?.count, narrowed.length);
  assert.equal(chips.find((chip) => chip.id === projectId)?.selected, true);

  const surface = await surfaceFor(state);
  assert.equal(surface.kind, "many");
  if (surface.kind !== "many") throw new Error("expected many");
  assert.equal(surface.results.length, narrowed.length);
  assert.equal(surface.count, `${narrowed.length} of ${hits.length} results`);

  const row = filterRow(hits, projects, selection);
  assert.equal(row.project.selected, true);
  assert.equal(row.project.label, "Kitchen refit");
  assert.deepEqual(row.kinds.map((chip) => chip.kind), ["note", "decision", "commitment", "fact"]);
  assert.equal(row.kinds.some((chip) => chip.selected), false);
  assert.equal(row.count, `${narrowed.length} of ${hits.length} results in Kitchen refit`);
});

test("the recent searches state has five made-up searches and a blank query", () => {
  const state = stateNamed("Recent searches");
  assert.equal(queries[state.state], "");
  assert.deepEqual(Object.keys(state.replies), []);
  assert.equal(recentSearches.length, 5);
  assert.equal(new Set(recentSearches).size, 5);
  for (const query of recentSearches) {
    assert.ok(query.trim().length > 0);
    assert.doesNotMatch(query, /!/);
  }
});

// Signed out, something waiting for a yes and a very large number cannot happen here: signing out leaves for the Sign in surface, Search has no approvals, and its count is just the results found.
test("the gallery covers every kind of state, one lead, unique names, the replies each screen asks for and a different picture for every state", () => {
  const names = states.map((state) => state.state);
  assert.equal(new Set(names).size, names.length);

  const leads = states.filter((state) => state.lead === true);
  assert.equal(leads.length, 1);
  assert.equal(leads[0]?.state, "Twenty results");

  const kinds = new Set(Object.values(EXPECTED_KINDS));
  for (const kind of ["loading", "empty", "one", "many", "error", "offline", "idle"]) {
    assert.ok(kinds.has(kind as SearchSurfaceState["kind"]), kind);
  }
  for (const special of [
    "Before typing",
    "Recent searches",
    "Last search kept",
    "Narrowed to decisions",
    "Narrowed to a project",
    "Long titles",
    "Query past the limit",
  ]) {
    assert.ok(names.includes(special), special);
  }

  const twenty = stateNamed("Twenty results").replies[SEARCH_KEY];
  if (!twenty || "wait" in twenty || "fail" in twenty) throw new Error("expected twenty hits");
  const manyHits = (twenty.body as { hits: unknown[] }).hits;
  assert.ok(manyHits.length >= 15, "many results must be enough to scroll on a phone");

  const searchSource = readFileSync(
    new URL("../src/screens/Search.tsx", import.meta.url),
    "utf8",
  );
  assert.match(searchSource, /<ErrorState[\s\S]*?onRetry=\{\(\) => void find\(\)\}/);

  for (const state of states) {
    assert.deepEqual(
      Object.keys(state.replies).sort(),
      [...EXPECTED_REPLIES[state.state]].sort(),
      state.state,
    );
  }

  const pictures = states.map((state) => JSON.stringify({
    query: queries[state.state],
    replies: Object.entries(state.replies)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, reply]) => [key, "status" in reply ? [reply.status, reply.body] : reply]),
    recent: state.state === "Recent searches" ? recentSearches : [],
    kept: state.state === "Last search kept" ? keptSearch : null,
    filter: filterTargets[state.state] ?? null,
  }));
  assert.equal(new Set(pictures).size, states.length);
});

test("every made-up date is an ISO string near the 20th of December 2026 and the words are plain British English", () => {
  const from = Date.parse("2026-12-14T00:00:00.000Z");
  const to = Date.parse("2026-12-27T00:00:00.000Z");
  const iso = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

  function checkHit(hit: Hit, label: string): void {
    assert.match(hit.item.importedAt, iso, label);
    const time = Date.parse(hit.item.importedAt);
    assert.equal(Number.isFinite(time), true, label);
    assert.ok(time >= from && time <= to, label);
    assert.doesNotMatch(hit.item.text, /!/, label);
    assert.doesNotMatch(hit.item.source.title, /!/, label);
  }

  for (const hit of keptSearch.hits) checkHit(hit, "Last search kept");
  for (const state of states) {
    const reply = state.replies[SEARCH_KEY];
    if (!reply || "wait" in reply || "fail" in reply || reply.status >= 400) continue;
    const hits = (reply.body as { hits: Hit[] }).hits;
    for (const hit of hits) checkHit(hit, state.state);
  }
});
