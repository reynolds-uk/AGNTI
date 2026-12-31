import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { states } from "../src/gallery/palette-data.ts";
import { fetchFromGallery } from "../src/gallery/fake-fetch.ts";
import { getFactories, getFactory } from "../src/factory-api.ts";
import { factoriesView } from "../src/factories-model.ts";
import { factoryEntryLine } from "../src/factory-model.ts";
import {
  PALETTE_COMMANDS,
  PALETTE_SEARCH_DETAIL,
  PALETTE_SEARCH_ROW_ID,
  filterPalette,
  paletteProjectsLoader,
  paletteRows,
  paletteSearchLabel,
} from "../src/palette-model.ts";

type GalleryState = (typeof states)[number];

const STATE_NAMES = [
  "Just opened",
  "A word that finds several commands",
  "A word that finds one command",
  "A word that finds nothing",
  "Factory set up",
  "Two factories set up",
  "A job needs you",
  "A project found by name",
  "A very long word",
];

function stateNamed(name: string): GalleryState {
  const found = states.find((state) => state.state === name);
  if (!found) throw new Error(`missing palette gallery state: ${name}`);
  return found;
}

test("the palette gallery lists its nine named states with one lead", () => {
  assert.equal(states.every((state) => state.surface === "The command palette"), true);
  assert.deepEqual(states.map((state) => state.state), STATE_NAMES);
  assert.equal(new Set(states.map((state) => state.state)).size, states.length);

  const leads = states.filter((state) => state.lead === true);
  assert.equal(leads.length, 1);
  assert.equal(leads[0]?.state, "Just opened");

  for (const state of states) {
    assert.equal(typeof state.note, "string", state.state);
    assert.match(state.note ?? "", /^[A-Z].*\.$/, state.state);
    assert.doesNotMatch(state.note ?? "", /!/, state.state);
    assert.equal(typeof state.query, "string", state.state);
    assert.equal(typeof state.replies, "object", state.state);
  }

  const pictures = states.map((state) => JSON.stringify({
    query: state.query,
    replies: Object.entries(state.replies)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, reply]) => [key, "status" in reply ? [reply.status, reply.body] : reply]),
  }));
  assert.equal(new Set(pictures).size, states.length);
});

test("each state's query and replies are what its name says", async () => {
  const justOpened = stateNamed("Just opened");
  assert.equal(justOpened.query, "");
  assert.deepEqual(justOpened.replies, {});
  assert.equal(paletteRows(justOpened.query).length, PALETTE_COMMANDS.length);

  const several = stateNamed("A word that finds several commands");
  assert.equal(several.query, "settings");
  const severalRows = paletteRows(several.query);
  assert.equal(filterPalette(several.query).length, 3);
  assert.deepEqual(severalRows.map((row) => row.label), ["Settings", "Account", "System", "Search your record for 'settings'", "Ask 'settings'"]);

  const one = stateNamed("A word that finds one command");
  assert.equal(one.query, "shortcuts");
  assert.equal(filterPalette(one.query).length, 1);
  assert.deepEqual(paletteRows(one.query).map((row) => row.label), ["Shortcuts", "Search your record for 'shortcuts'", "Ask 'shortcuts'"]);

  const nothing = stateNamed("A word that finds nothing");
  assert.equal(nothing.query, "scaffold");
  assert.deepEqual(filterPalette(nothing.query), []);
  assert.deepEqual(paletteRows(nothing.query).slice(0, 1), [{
    id: PALETTE_SEARCH_ROW_ID,
    label: paletteSearchLabel(nothing.query),
    detail: PALETTE_SEARCH_DETAIL,
    action: { type: "search", query: "scaffold" },
  }]);
  assert.equal(paletteSearchLabel(nothing.query), "Search your record for 'scaffold'");

  const long = stateNamed("A very long word");
  assert.ok(long.query.length >= 100, "the long word must be long");
  assert.equal(/\s/.test(long.query), false);
  assert.deepEqual(filterPalette(long.query), []);
  const longRows = paletteRows(long.query);
  assert.equal(longRows.length, 2);
  assert.equal(longRows[0]?.id, PALETTE_SEARCH_ROW_ID);
  assert.equal(longRows[0]?.label, paletteSearchLabel(long.query));
  assert.ok(longRows[0]?.label.includes(long.query));
  assert.deepEqual(longRows[0]?.action, { type: "search", query: long.query });

  for (const state of states) {
    const reply = await getFactory((url, init) => fetchFromGallery(state.replies, url, init));
    const isFactory = state.state === "Factory set up" || state.state === "Two factories set up";
    assert.equal(factoryEntryLine(reply) !== null, isFactory, state.state);
    assert.equal(
      paletteRows(state.query, { factory: factoryEntryLine(reply) !== null })
        .some((row) => row.id === "factory"),
      isFactory,
      state.state,
    );
  }

  const factory = stateNamed("Factory set up");
  assert.equal(factory.query, "");
  assert.deepEqual(Object.keys(factory.replies), ["GET /api/factory"]);
  const factoryRow = paletteRows(factory.query, { factory: true })
    .find((row) => row.id === "factory");
  assert.equal(factoryRow?.label, "Open the factory");
  assert.deepEqual(factoryRow?.action, { type: "factory" });

  const two = stateNamed("Two factories set up");
  assert.equal(two.query, "");
  assert.deepEqual(Object.keys(two.replies), ["GET /api/factory", "GET /api/factories"]);
  const list = await getFactories((url, init) => fetchFromGallery(two.replies, url, init));
  const view = factoriesView(list);
  assert.equal(view.picker, true);
  const options = { factory: true, factories: view.factories };
  const namedRows = paletteRows(two.query, options).filter((row) => row.id.startsWith("factory-"));
  assert.deepEqual(namedRows.map((row) => row.label), [
    "Factory: cloud-runner",
    "Factory: desk-two",
  ]);
  assert.deepEqual(namedRows.map((row) => row.detail), ["Working: 2 running", "Idle"]);
  assert.deepEqual(namedRows[1]?.action, { type: "factory", name: "desk-two" });
  assert.equal(paletteRows("desk", options)[0]?.label, "Factory: desk-two");

  const projectState = stateNamed("A project found by name");
  assert.equal(projectState.query, "kitchen");
  assert.deepEqual(Object.keys(projectState.replies), ["GET /api/projects"]);
  const projectReply = projectState.replies["GET /api/projects"];
  assert.ok(projectReply && "status" in projectReply);
  const projectLoader = paletteProjectsLoader(async () => projectReply.body);
  const projectOptions = { projects: await projectLoader.load() };
  const projectRows = paletteRows(projectState.query, projectOptions);
  assert.equal(projectRows[0]?.label, "Project: Kitchen");
  assert.equal(projectRows[0]?.detail, "Work");
  assert.deepEqual(projectRows[0]?.action, { type: "project", id: 3 });
});

test("the entries draw the real palette from the data", () => {
  const entries = readFileSync(
    fileURLToPath(new URL("../src/gallery/palette-entries.tsx", import.meta.url)),
    "utf8",
  );
  assert.match(entries, /export const entries/);
  assert.match(entries, /from "\.\/palette-data\.ts"/);
  assert.match(entries, /from "\.\.\/palette\.tsx"/);
  assert.match(entries, /<Palette\b/);
  assert.match(entries, /\bopen\b/);
  assert.match(entries, /onClose=\{/);
  assert.match(entries, /onRun=\{/);
  assert.match(entries, /initialQuery=\{state\.query\}/);
});

test("the palette takes an optional opening word used only by the gallery", () => {
  const palette = readFileSync(
    fileURLToPath(new URL("../src/palette.tsx", import.meta.url)),
    "utf8",
  );
  assert.match(palette, /initialQuery\?: string;/);
  assert.match(palette, /if \(initialQuery === undefined\) return initialPaletteState\(\);/);
  assert.match(palette, /changePaletteQuery\(initialPaletteState\(\), initialQuery\)/);
  const app = readFileSync(
    fileURLToPath(new URL("../src/App.tsx", import.meta.url)),
    "utf8",
  );
  assert.doesNotMatch(app, /initialQuery/);
});
