import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  SEARCH_EMPTY_BODY,
  SEARCH_EMPTY_TITLE,
  SEARCH_PROJECTS_MAX,
  SEARCH_PROJECTS_TITLE,
  matchingProjects,
  searchReducer,
  searchSurface,
  searchView,
  initialSearchState,
} from "../src/search-model.ts";
import type { Hit, Item } from "../src/api.ts";

const NOW = new Date("2026-12-26T12:00:00.000Z");

function item(overrides: Partial<Item> = {}): Item {
  return {
    id: 1,
    kind: "note",
    text: "The kitchen quote arrived today.",
    origin: "said",
    passage: null,
    importedAt: "2026-12-25T10:00:00.000Z",
    retractedAt: null,
    source: { title: "Kitchen refit", locator: null, kind: "conversation" },
    ...overrides,
  };
}

function hit(overrides: Partial<Item> = {}): Hit {
  return { item: item(overrides), match: "exact" };
}

const PROJECTS = [
  { id: 1, name: "Kitchen refit", life: "work" },
  { id: 2, name: "Kitchen garden", life: "personal" },
  { id: 3, name: "Garden room", life: "work" },
  { id: 4, name: "Roof repair", life: "personal" },
];

function foundState(query: string, hits: Hit[]) {
  let state = searchReducer(initialSearchState(), { type: "query", value: query });
  state = searchReducer(state, { type: "start" });
  return searchReducer(state, { type: "found", hits });
}

test("a project matches the whole query by name without regard to capitals and keeps its life word", () => {
  const lower = matchingProjects("kitchen", PROJECTS);
  assert.deepEqual(lower.map((project) => [project.id, project.name, project.lifeWords]), [
    [1, "Kitchen refit", "Work"],
    [2, "Kitchen garden", "Personal"],
  ]);
  assert.equal(lower[0]?.label, "Project, Kitchen refit, Work");

  assert.deepEqual(matchingProjects("KITCHEN REFIT", PROJECTS).map((project) => project.id), [1]);
  assert.equal(matchingProjects("kitchen garden", PROJECTS).length, 1);
  assert.equal(matchingProjects("kitchen room", PROJECTS).length, 0);
  assert.equal(matchingProjects("k", PROJECTS).length, 0);
  assert.equal(matchingProjects("  k  ", PROJECTS).length, 0);
  assert.equal(matchingProjects("", PROJECTS).length, 0);

  const noLife = matchingProjects("garden", [{ id: 9, name: "Garden room" }]);
  assert.equal(noLife[0]?.lifeWords, "");
  assert.equal(noLife[0]?.label, "Project, Garden room");
});

test("a matching project is offered above the results and the count still counts items only", () => {
  const state = foundState("kitchen", [hit({ id: 1 }), hit({ id: 2, text: "Fit the new kitchen sink." })]);
  const view = searchView(state, NOW, undefined, PROJECTS);
  assert.equal(view.kind, "found");
  if (view.kind !== "found") return;
  assert.equal(view.projects.length, 2);
  assert.equal(view.projects[0]?.name, "Kitchen refit");
  assert.equal(view.results.length, 2);
  assert.equal(view.count, "2 results");

  const surface = searchSurface({ online: true, state, now: NOW, projects: PROJECTS });
  assert.equal(surface.kind, "many");
  if (surface.kind !== "many") return;
  assert.equal(surface.projects[0]?.name, "Kitchen refit");
  assert.equal(surface.count, "2 results");
});

test("with no projects list nothing is shown and an empty search stays nothing found", () => {
  const state = foundState("kitchen", []);
  const view = searchView(state, NOW, undefined, []);
  assert.deepEqual(view, {
    kind: "empty",
    title: SEARCH_EMPTY_TITLE,
    body: SEARCH_EMPTY_BODY,
  });
  const surface = searchSurface({ online: true, state, now: NOW, projects: [] });
  assert.equal(surface.kind, "empty");

  const source = readFileSync(new URL("../src/screens/Search.tsx", import.meta.url), "utf8");
  assert.match(source, /projects: knownProjects/);
  assert.match(source, /chosenProjects: filters\.projects/);
  assert.equal((source.match(/api\.projects\(\)/g) ?? []).length, 1);
});

test("at most three projects show and a found project replaces nothing found even with no items", () => {
  const many = [
    ...PROJECTS,
    { id: 5, name: "Kitchen table", life: "work" },
  ];
  assert.equal(SEARCH_PROJECTS_MAX, 3);
  assert.equal(matchingProjects("kitchen", many).length, 3);

  const state = foundState("kitchen", []);
  const view = searchView(state, NOW, undefined, PROJECTS);
  assert.equal(view.kind, "found");
  if (view.kind !== "found") return;
  assert.equal(view.results.length, 0);
  assert.equal(view.groups.length, 0);
  assert.equal(view.projects.length, 2);
  assert.equal(view.count, "0 results");

  const surface = searchSurface({ online: true, state, now: NOW, projects: PROJECTS });
  assert.equal(surface.kind, "many");
  if (surface.kind !== "many") return;
  assert.equal(surface.projects.length, 2);
  assert.equal(surface.results.length, 0);

  const none = searchView(foundState("underfloor", []), NOW, undefined, PROJECTS);
  assert.deepEqual(none, {
    kind: "empty",
    title: SEARCH_EMPTY_TITLE,
    body: SEARCH_EMPTY_BODY,
  });
});

test("a project chosen as a filter chip is not offered again as a result", () => {
  assert.deepEqual(matchingProjects("kitchen", PROJECTS, [1]).map((project) => project.id), [2]);
  assert.deepEqual(matchingProjects("kitchen", PROJECTS, [1, 2]), []);

  const state = foundState("kitchen", [hit()]);
  const surface = searchSurface({
    online: true,
    state,
    now: NOW,
    projects: PROJECTS,
    chosenProjects: [1],
  });
  assert.equal(surface.kind, "one");
  if (surface.kind !== "one") return;
  assert.deepEqual(surface.projects.map((project) => project.id), [2]);
  assert.equal(surface.count, "1 result");
});

test("project rows are real tall buttons in reading order named Project with the project name", () => {
  const source = readFileSync(new URL("../src/screens/Search.tsx", import.meta.url), "utf8");
  assert.equal(SEARCH_PROJECTS_TITLE, "Projects");
  assert.match(source, /<SectionHeader title=\{SEARCH_PROJECTS_TITLE\} \/>/);
  assert.match(source, /surface\.projects\.map\(\(project\) => \(/);
  assert.match(source, /surface\.projects\.length > 0[\s\S]*?surface\.groups\.map/);
  assert.match(source, /<button type="button" aria-label=\{project\.label\}[\s\S]*?min-h-tap/);
  assert.match(source, /const openProjectResult = \(id: number\) => \{[\s\S]*?onClose\(\);[\s\S]*?onOpenProject\(id\)/);
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  assert.match(app, /<SearchPanel[\s\S]*?onOpenProject=\{openProject\}/);
});
