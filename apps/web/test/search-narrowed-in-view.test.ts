// What narrows a search leads the filter row and names the count, on phone and desk alike.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { filterTargets, projects, states } from "../src/gallery/search-data.ts";
import {
  NO_FILTERS,
  filterRow,
  narrowingWords,
} from "../src/search-filters-model.ts";
import type { SearchFilterSelection } from "../src/search-filters-model.ts";
import type { Hit } from "../src/api.ts";

const SEARCH_KEY = "GET /api/search";

function galleryState(name: string) {
  const found = states.find((state) => state.state === name);
  if (!found) throw new Error(`missing search gallery state: ${name}`);
  return found;
}

function galleryHits(name: string): Hit[] {
  const reply = galleryState(name).replies[SEARCH_KEY];
  if (!reply || "wait" in reply || "fail" in reply || reply.status !== 200) {
    throw new Error(`missing search gallery hits: ${name}`);
  }
  return (reply.body as { hits: Hit[] }).hits;
}

function gallerySelection(name: string): SearchFilterSelection {
  const target = filterTargets[name];
  if (!target) throw new Error(`missing filter target: ${name}`);
  const ids = target.selection.projects.map((projectName) => {
    const project = projects.find((item) => item.name === projectName);
    if (!project) throw new Error(`missing search gallery project: ${projectName}`);
    return project.id;
  });
  return { kinds: [...target.selection.kinds], projects: ids };
}

function source(name: string): string {
  return readFileSync(fileURLToPath(new URL(`../src/${name}`, import.meta.url)), "utf8");
}

test("the filter row keeps today's order with nothing chosen and moves chosen filters to the front", () => {
  const hits = galleryHits("Twenty results");
  const none = filterRow(hits, projects, NO_FILTERS);
  assert.deepEqual(none.kinds.map((chip) => chip.kind), ["note", "decision", "commitment", "fact"]);
  assert.equal(none.project.selected, false);

  const byProject = filterRow(hits, projects, gallerySelection("Narrowed to a project"));
  assert.equal(byProject.project.selected, true);
  assert.equal(byProject.project.label, "Kitchen refit");
  assert.deepEqual(byProject.kinds.map((chip) => chip.kind), ["note", "decision", "commitment", "fact"]);

  const byKind = filterRow(hits, projects, gallerySelection("Narrowed to decisions"));
  assert.equal(byKind.project.selected, false);
  assert.deepEqual(byKind.kinds.map((chip) => chip.kind), ["decision", "note", "commitment", "fact"]);

  const both = filterRow(hits, projects, { kinds: ["fact", "decision"], projects: gallerySelection("Narrowed to a project").projects });
  assert.equal(both.project.selected, true);
  assert.deepEqual(both.kinds.map((chip) => chip.kind), ["decision", "fact", "note", "commitment"]);
});

test("the order follows the choice, not each draw or the order of results", () => {
  const hits = galleryHits("Narrowed to decisions");
  const selection = gallerySelection("Narrowed to decisions");
  const first = filterRow(hits, projects, selection).kinds.map((chip) => chip.kind);
  const reversed = filterRow([...hits].reverse(), projects, selection).kinds.map((chip) => chip.kind);
  assert.deepEqual(reversed, first);
  assert.deepEqual(filterRow(hits, projects, selection).kinds.map((chip) => chip.kind), first);
  assert.deepEqual(first, ["decision", "note", "commitment", "fact"]);
});

test("the gallery's narrowed states keep their made-up data and name what narrows the count", () => {
  const projectState = galleryState("Narrowed to a project");
  assert.equal(filterTargets[projectState.state]?.chip, "Kitchen refit");
  const projectHits = galleryHits(projectState.state);
  const projectRow = filterRow(projectHits, projects, gallerySelection(projectState.state));
  assert.equal(projectRow.project.selected, true);
  assert.equal(projectRow.project.label, "Kitchen refit");
  assert.equal(projectRow.count, "2 of 20 results in Kitchen refit");

  const kindState = galleryState("Narrowed to decisions");
  assert.equal(filterTargets[kindState.state]?.chip, "Decisions");
  const kindHits = galleryHits(kindState.state);
  const kindRow = filterRow(kindHits, projects, gallerySelection(kindState.state));
  assert.equal(kindRow.project.selected, false);
  assert.equal(kindRow.kinds[0]?.kind, "decision");
  assert.equal(kindRow.kinds[0]?.selected, true);
  assert.equal(kindRow.count, "5 of 20 results in decisions");
});

test("simplified count words put the project before the kind and stay empty with no choice", () => {
  const selection = { kinds: ["decision" as const], projects: [projects[0]!.id] };
  assert.equal(narrowingWords(NO_FILTERS, projects), "");
  assert.equal(narrowingWords({ kinds: [], projects: [projects[0]!.id] }, projects), projects[0]!.name);
  assert.equal(narrowingWords({ kinds: ["decision"], projects: [] }, projects), "decisions");
  assert.equal(narrowingWords(selection, projects), `${projects[0]!.name}, decisions`);
});

test("a desk row is the same DOM order as a phone row so Tab reaches the chosen project first", () => {
  const search = source("screens/Search.tsx");
  assert.match(search, /const filterControls = \[/);
  assert.match(search, /\.\.\.\(projectFilter && row\.project\.selected \? \[projectFilter\] : \[\]\)/);
  assert.match(search, /\.\.\.row\.kinds\.map\(\(chip\) =>/);
  assert.match(search, /\.\.\.\(projectFilter && !row\.project\.selected \? \[projectFilter\] : \[\]\)/);
  const chosenAt = search.indexOf("...(projectFilter && row.project.selected");
  const kindsAt = search.indexOf("...row.kinds.map");
  const unchosenAt = search.indexOf("...(projectFilter && !row.project.selected");
  assert.ok(chosenAt >= 0 && kindsAt > chosenAt && unchosenAt > kindsAt);
  assert.equal((search.match(/\{filterControls\}/g) ?? []).length, 1);
  assert.match(search, /className="search-filter-row[^"]*flex-nowrap[^"]*overflow-x-auto/);
  assert.doesNotMatch(search, /\border-(?:first|last|none)\b/);
});

test("the count line wraps instead of widening the sheet", () => {
  const search = source("screens/Search.tsx");
  const count = /<p className="([^"]*)">\{part \? partCount\([^}]*\) : row\.count\}<\/p>/.exec(search);
  assert.ok(count, "expected the count line to show row.count");
  const tokens = count[1]!.split(/\s+/);
  assert.ok(tokens.includes("break-words") && !tokens.includes("truncate"), "count line must be read whole");
  assert.ok(tokens.includes("min-w-0") || tokens.includes("max-w-full"), "count line must not push the sheet wider");
});
