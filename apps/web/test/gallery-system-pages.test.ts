// Every System gallery state opens the part of the screen it is named for.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { states } from "../src/gallery/system-data.ts";
import type { SystemSection } from "../src/system-hub-model.ts";

type GalleryState = (typeof states)[number];

const EDIT_SETTING = "AGNTI_CONTEXT_WORDS";

const EDIT_STATES = [
  "Editing a number",
  "Value out of range",
  "Saving",
  "Saved",
  "Refused by the server",
] as const;

const PAGE_STATES: Record<string, SystemSection> = {
  "Editing a number": "settings",
  "Value out of range": "settings",
  Saving: "settings",
  Saved: "settings",
  "Refused by the server": "settings",
  "No workers connected": "workers",
  "One worker": "workers",
  "Many workers": "workers",
  "Long names": "workers",
  Workers: "workers",
  "Large numbers": "health",
  Status: "health",
  "Set-up checklist": "setup",
  Settings: "settings",
  "Nothing found": "settings",
  "How this is put together": "parts",
};

const OVERVIEW_STATES = [
  "Loading",
  "All well",
  "Two problems",
  "Checklist half done",
  "Workshop not set up",
  "Chat model unreachable",
  "No chat model",
  "Not checked yet",
  "Record problem",
  "Overview, needs a look",
  "Many things to look at",
  "Error",
  "Offline",
];

function stateNamed(name: string): GalleryState {
  const found = states.find((state) => state.state === name);
  if (!found) throw new Error(`missing System gallery state: ${name}`);
  return found;
}

function settingsIn(state: GalleryState): Array<{
  name: string;
  livesIn: string;
  editable: boolean;
  type: string;
}> {
  const get = state.replies["GET /api/system"];
  if (!get || "wait" in get || "fail" in get || get.status >= 400) {
    throw new Error(`${state.state}: expected a good GET reply`);
  }
  return (get.body as { settings: Array<{
    name: string;
    livesIn: string;
    editable: boolean;
    type: string;
  }> }).settings;
}

test("each System state opens the page it is named for and overview states stay on the overview", () => {
  const expected = new Set<string>([
    ...Object.keys(PAGE_STATES),
    ...OVERVIEW_STATES,
  ]);
  assert.deepEqual(
    states.map((state) => state.state).sort(),
    [...expected].sort(),
    "every System state must say which page it opens",
  );
  for (const [name, section] of Object.entries(PAGE_STATES)) {
    assert.equal(stateNamed(name).section, section, name);
  }
  for (const name of OVERVIEW_STATES) {
    assert.equal(stateNamed(name).section, undefined, name);
  }
});

test("the five edit states open Settings on the setting they edit", () => {
  for (const name of EDIT_STATES) {
    const state = stateNamed(name);
    assert.equal(state.section, "settings", name);
    assert.equal(state.settingName, EDIT_SETTING, name);
    const setting = settingsIn(state).find((item) => item.name === state.settingName);
    assert.ok(setting, `${name}: setting is in the reply`);
    assert.equal(setting.editable, true, name);
    assert.equal(setting.type, "number", name);
    assert.equal(setting.livesIn, "app", name);
  }
});

test("the Settings state opens the configuration-file row it shows how to change", () => {
  const state = stateNamed("Settings");
  assert.equal(state.section, "settings");
  assert.equal(typeof state.settingName, "string");
  const setting = settingsIn(state).find((item) => item.name === state.settingName);
  assert.ok(setting, "named setting is in the reply");
  assert.equal(setting.livesIn, "file");
});

test("the System gallery passes the state's page and named setting to SystemPage", () => {
  const source = readFileSync(
    new URL("../src/gallery/system-entries.tsx", import.meta.url),
    "utf8",
  );
  assert.match(source, /<SystemPage\b[\s\S]*?section=\{state\.section\}/);
  assert.match(source, /<SystemPage\b[\s\S]*?settingName=\{state\.settingName\}/);
  assert.match(source, /state\.settingName === undefined[\s\S]*?body\.settings\.find\(\(setting\) => setting\.name === state\.settingName\)/);
});
