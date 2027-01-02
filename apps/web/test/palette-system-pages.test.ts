// The command palette has one command for each page of System, named and addressed as its door is.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  PALETTE_COMMANDS,
  filterPalette,
  paletteKey,
  paletteRows,
} from "../src/palette-model.ts";
import {
  SYSTEM_SECTION_TITLES,
  SYSTEM_PAGES,
  systemSectionHref,
} from "../src/system-hub-model.ts";
import type { SystemDoorKey } from "../src/system-hub-model.ts";

const source = (name: string) =>
  readFileSync(fileURLToPath(new URL(`../src/${name}`, import.meta.url)), "utf8");

const SECTIONS = SYSTEM_PAGES;

function pageCommands() {
  return PALETTE_COMMANDS.filter((command) => command.action.type === "system" && command.action.section !== undefined);
}

test("each System page has one command, named and addressed as the page is", () => {
  const commands = pageCommands();
  assert.equal(commands.length, SECTIONS.length);
  assert.equal(new Set(commands.map((command) => command.id)).size, commands.length);
  assert.deepEqual(
    commands.map((command) => command.action.type === "system" ? command.action.section : null).sort(),
    [...SECTIONS].sort(),
  );
  for (const key of SECTIONS) {
    const [command, ...more] = commands.filter((c) => c.action.type === "system" && c.action.section === key);
    assert.deepEqual([command?.label, command?.detail, more.length], [SYSTEM_SECTION_TITLES[key], "System", 0]);
    assert.equal(systemSectionHref(key), `/system?show=${key}`);
  }
});

test("the key words a person types find the matching System page", () => {
  const bySection = (section: SystemDoorKey) =>
    pageCommands().find((command) => command.action.type === "system" && command.action.section === section)!;
  const settings = bySection("settings");
  for (const word of [
    "settings", "setting", "config", "configuration", "configure",
    "variables", "options", "preferences", "change",
  ]) {
    assert.ok(
      filterPalette(word).some((command) => command.id === settings.id),
      `settings not found by '${word}'`,
    );
  }
  for (const word of ["status", "health", "diagnostics", "is it working"]) assert.equal(filterPalette(word)[0]?.id, "system", word);
  for (const word of ["backup", "export", "another disk", "mcp"]) assert.equal(filterPalette(word)[0]?.id, bySection("notes").id, word);
  for (const command of pageCommands()) {
    for (const word of command.keywords) {
      assert.ok(
        filterPalette(word).some((match) => match.id === command.id),
        `${command.id} not found by '${word}'`,
      );
    }
  }
});

test("typing system puts System first and the System pages after it", () => {
  const ids = filterPalette("system").map((command) => command.id);
  const pages = pageCommands().map((command) => command.id);
  assert.deepEqual(ids, ["system", ...pages]);
  const all = PALETTE_COMMANDS.map((command) => command.id);
  assert.ok(all.indexOf("system") < all.indexOf(pages[0]!));
  for (const id of pages) assert.ok(all.indexOf(id) > all.indexOf("system"), id);
  assert.deepEqual(
    pageCommands().map((command) => command.action.type === "system" ? command.action.section : null),
    SECTIONS,
  );
});

test("choosing a System page command runs its action and App opens that page and closes the palette", () => {
  const command = pageCommands().find((candidate) => candidate.action.type === "system" && candidate.action.section === "settings")!;
  const rows = paletteRows(command.label);
  const at = rows.findIndex((row) => row.id === command.id);
  assert.ok(at >= 0);
  const press = paletteKey({ query: command.label, active: at }, "Enter");
  assert.equal(press.kind, "run");
  if (press.kind !== "run") throw new Error("expected run");
  assert.deepEqual(press.action, command.action);

  const app = source("App.tsx");
  assert.match(app, /import \{ settingHref, systemSectionHref \} from "\.\/system-hub-model\.ts";/);
  assert.match(app, /setting === undefined\s*\? systemSectionHref\(section\)\s*: settingHref\(setting\)/);
  assert.match(app, /if \(action\.type === "system"\) \{ openSystem\(action\.section\); return; \}/);
  assert.match(app, /if \(action\.type === "setting"\) \{ openSystem\("settings", action\.name\); return; \}/);
  const runPalette = app.slice(app.indexOf("const runPalette"), app.indexOf("const startNewJob"));
  assert.ok(runPalette.indexOf("setPalette(false)") >= 0);
  assert.ok(runPalette.indexOf("setPalette(false)") < runPalette.indexOf('action.type === "system"'));
});
