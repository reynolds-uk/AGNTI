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
  systemHub,
  systemSectionHref,
} from "../src/system-hub-model.ts";
import type { SystemDoorKey, SystemSection } from "../src/system-hub-model.ts";
import type { SystemView } from "../src/system-model.ts";

const source = (name: string) =>
  readFileSync(fileURLToPath(new URL(`../src/${name}`, import.meta.url)), "utf8");

const EMPTY_VIEW: SystemView = {
  rows: [],
  workers: [{ key: "a", name: "Desk machine", kinds: [], kindsWords: "", value: "reachable", tone: "good", checkedAt: null }],
  groups: [],
  summary: { needsLook: 0, items: [], sentence: "" },
  checklist: [],
  parts: [],
};

// Other AI apps has no palette command yet, so only the older System pages are listed there.
const DOORS = systemHub(EMPTY_VIEW).doors.filter((door) => door.key !== "apps");
const SECTIONS = (Object.keys(SYSTEM_SECTION_TITLES) as SystemSection[])
  .filter((section): section is SystemDoorKey => section !== "overview");

function pageCommands() {
  return PALETTE_COMMANDS.filter((command) => command.action.type === "system" && command.action.section !== undefined);
}

test("each System page has one command, named and addressed like its door on the overview", () => {
  const commands = pageCommands();
  assert.equal(commands.length, DOORS.length);
  assert.equal(commands.length, SECTIONS.length);
  assert.equal(new Set(commands.map((command) => command.id)).size, commands.length);
  assert.deepEqual(
    commands.map((command) => command.action.type === "system" ? command.action.section : null).sort(),
    [...SECTIONS].sort(),
  );
  for (const door of DOORS) {
    const matches = commands.filter((command) => command.action.type === "system" && command.action.section === door.key);
    assert.equal(matches.length, 1, door.key);
    const command = matches[0]!;
    assert.equal(command.label, door.title, door.key);
    assert.equal(command.label, SYSTEM_SECTION_TITLES[door.key], door.key);
    assert.equal(command.detail, "System", door.key);
    assert.deepEqual(command.action, { type: "system", section: door.key });
    assert.equal(systemSectionHref(door.key), door.href, door.key);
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
  const health = bySection("health");
  for (const word of ["status", "health", "diagnostics", "is it working"]) {
    assert.ok(
      filterPalette(word).some((command) => command.id === health.id),
      `status not found by '${word}'`,
    );
  }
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
