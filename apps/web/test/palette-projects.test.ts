// The command palette finds a project by name and opens its page.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  PALETTE_PROJECT_MAX,
  PALETTE_SEARCH_ROW_ID,
  filterPalette,
  filterPaletteProjects,
  paletteCommands,
  paletteKey,
  paletteProjectCommands,
  paletteProjectsLoader,
  paletteRows,
} from "../src/palette-model.ts";
import type { PaletteOptions, PaletteProject } from "../src/palette-model.ts";
import { projectPageAddress } from "../src/project-page-model.ts";

const source = (name: string) =>
  readFileSync(fileURLToPath(new URL(`../src/${name}`, import.meta.url)), "utf8");

const PROJECTS: PaletteProject[] = [
  { id: 3, name: "Kitchen", life: "work" },
  { id: 7, name: "Half-term week", life: "personal" },
];

function optionsWith(projects: readonly PaletteProject[]): PaletteOptions {
  return { projects };
}

test("each project has one command with its name, Work or Personal and its page action", () => {
  const commands = paletteProjectCommands(PROJECTS);
  assert.deepEqual(commands.map((command) => command.label), [
    "Project: Kitchen",
    "Project: Half-term week",
  ]);
  assert.deepEqual(commands.map((command) => command.detail), ["Work", "Personal"]);
  assert.equal(commands[0]?.id, "project-3");
  assert.deepEqual(commands[0]?.action, { type: "project", id: 3 });
  assert.equal(projectPageAddress(3), "/projects/3");

  const options = optionsWith(PROJECTS);
  assert.equal(filterPalette("kitch", options)[0]?.id, "project-3");
  assert.equal(filterPalette("KITCHEN", options)[0]?.id, "project-3");
  assert.equal(paletteRows("half-term", options)[0]?.label, "Project: Half-term week");
  assert.equal(paletteRows("half-term", options)[0]?.detail, "Personal");

  const rows = paletteRows("kitchen", options);
  assert.equal(rows[0]?.label, "Project: Kitchen");
  const press = paletteKey({ query: "kitchen", active: 0 }, "Enter", options);
  assert.equal(press.kind, "run");
  if (press.kind !== "run") throw new Error("expected run");
  assert.deepEqual(press.action, { type: "project", id: 3 });

  const app = source("App.tsx");
  assert.match(app, /const openProject = \(id: number\) => \{/);
  assert.match(app, /<Projects[^>]*onOpenProject=\{openProject\}/);
  assert.match(app, /if \(action\.type === "project"\) \{ openProject\(action\.id\); return; \}/);
});

test("with nothing typed projects are not listed and only a matching name offers one", () => {
  const options = optionsWith(PROJECTS);
  assert.deepEqual(paletteRows("", options), paletteRows(""));
  assert.deepEqual(
    filterPalette("", options).map((command) => command.id),
    paletteCommands().map((command) => command.id),
  );
  assert.equal(paletteRows("   ", options).some((row) => row.action.type === "project"), false);
  assert.equal(paletteRows("project", options).some((row) => row.action.type === "project"), false);
  assert.equal(paletteRows("zzzz", options)[0]?.id, PALETTE_SEARCH_ROW_ID);
  assert.equal(paletteRows("scaffold", optionsWith([]))[0]?.id, PALETTE_SEARCH_ROW_ID);
  assert.deepEqual(paletteRows("scaffold", optionsWith([])), paletteRows("scaffold"));
});

test("at most eight projects are offered, names are as written and a long name stays on one line", () => {
  const many: PaletteProject[] = Array.from({ length: 10 }, (_, index) => ({
    id: index + 1,
    name: `Kitchen ${index + 1}`,
    life: index % 2 === 0 ? "work" : "personal",
  }));
  assert.equal(PALETTE_PROJECT_MAX, 8);
  const offered = filterPaletteProjects(many, "kitchen");
  assert.equal(offered.length, 8);
  assert.deepEqual(offered.map((project) => project.name), [
    "Kitchen 1", "Kitchen 2", "Kitchen 3", "Kitchen 4",
    "Kitchen 5", "Kitchen 6", "Kitchen 7", "Kitchen 8",
  ]);
  const rows = paletteRows("kitchen", optionsWith(many));
  assert.equal(rows.filter((row) => row.action.type === "project").length, 8);
  assert.equal(rows.some((row) => row.label === "Project: Kitchen 9"), false);

  const written: PaletteProject = { id: 11, name: "Kitchen Refit", life: "work" };
  assert.equal(paletteRows("kitchen", optionsWith([written]))[0]?.label, "Project: Kitchen Refit");

  const longName = "Kitchen and hallway and stairs and landing and sitting room";
  const longRows = paletteRows("kitchen", optionsWith([{ id: 12, name: longName, life: "personal" }]));
  assert.equal(longRows[0]?.label, `Project: ${longName}`);
  assert.equal(longRows[0]?.singleLine, true);
  assert.equal(paletteRows("")[0]?.singleLine, undefined);
  const palette = source("palette.tsx");
  assert.match(palette, /row\.singleLine === true\s*\?\s*"truncate"/);
});

test("a project name is matched without regard to capitals and empty or non-text names are left out", () => {
  const odd: unknown[] = [
    { id: 1, name: "Kitchen", life: "work" },
    { id: 2, name: "The Kitchen Table", life: "personal" },
    { id: 3, name: "", life: "work" },
    { id: 4, name: 42, life: "work" },
    null,
    { id: 5, name: "   ", life: "work" },
  ];
  const projects = odd as unknown as PaletteProject[];
  assert.deepEqual(
    filterPaletteProjects(projects, "kItChEn").map((project) => project.id),
    [1, 2],
  );
  const rows = paletteRows("KITCHEN TABLE", optionsWith(projects)).filter((row) => row.action.type === "project");
  assert.deepEqual(rows.map((row) => row.label), ["Project: The Kitchen Table"]);
  assert.deepEqual(rows[0]?.action, { type: "project", id: 2 });
  const none = paletteRows("kitchen", optionsWith([
    { id: 3, name: "", life: "work" },
    { id: 4, name: 42, life: "work" },
    { id: 5, name: "   ", life: "work" },
  ] as unknown as PaletteProject[]));
  assert.equal(none.some((row) => row.action.type === "project"), false);
});

test("the project list loader asks once, keeps the list and never reports an error", async () => {
  let calls = 0;
  const reply = {
    projects: [
      { id: 3, name: "Kitchen", life: "work" },
      { id: 7, name: "Half-term week", life: "personal" },
    ],
  };
  const loader = paletteProjectsLoader(async () => {
    calls += 1;
    return reply;
  });
  const [first, together] = await Promise.all([loader.load(), loader.load()]);
  assert.equal(calls, 1);
  const again = await loader.load();
  assert.equal(calls, 1);
  assert.deepEqual(first, PROJECTS);
  assert.deepEqual(together, first);
  assert.deepEqual(again, first);

  const mixed = paletteProjectsLoader(async () => ({
    projects: [
      null,
      { id: 1, name: "", life: "work" },
      { id: 2, name: 42, life: "work" },
      { id: 3, name: "Kitchen", life: "personal" },
    ],
  }));
  assert.deepEqual(await mixed.load(), [{ id: 3, name: "Kitchen", life: "personal" }]);
});

test("a project list that cannot be read or has no projects leaves the palette as it is today", async () => {
  let calls = 0;
  const offline = paletteProjectsLoader(async () => {
    calls += 1;
    throw new Error("offline");
  });
  assert.deepEqual(await offline.load(), []);
  assert.deepEqual(await offline.load(), []);
  assert.equal(calls, 1);

  const odd = paletteProjectsLoader(async () => ({ projects: "not a list" }));
  assert.deepEqual(await odd.load(), []);
  const nothing = paletteProjectsLoader(async () => null);
  assert.deepEqual(await nothing.load(), []);
  const empty = paletteProjectsLoader(async () => ({ projects: [] }));
  assert.deepEqual(await empty.load(), []);

  const palette = source("palette.tsx");
  assert.match(palette, /paletteProjectsLoader\(\)/);
  assert.match(palette, /usePaletteProjects\(open\)/);
  assert.match(palette, /paletteProjects\.load\(\)/);
  assert.match(palette, /\.\.\.baseOptions, projects/);
  assert.doesNotMatch(palette, /setInterval|setTimeout/);
});
