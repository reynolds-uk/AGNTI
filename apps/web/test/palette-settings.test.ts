// The command palette finds a setting by its plain or variable name and opens Settings on it.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  PALETTE_SETTING_DETAIL,
  PALETTE_SETTING_MAX,
  filterPaletteSettings,
  paletteKey,
  paletteNeedsSettings,
  paletteRows,
} from "../src/palette-model.ts";
import { paletteSettingsLoader } from "../src/palette-settings-model.ts";
import { settingFromAddress, settingHref } from "../src/system-hub-model.ts";
import type { Setting } from "../src/system-model.ts";

const source = (name: string) =>
  readFileSync(fileURLToPath(new URL(`../src/${name}`, import.meta.url)), "utf8");

function setting(patch: Partial<Setting> & { name: string }): Setting {
  return {
    group: "notices",
    what: "How it behaves.",
    type: "text",
    choices: null,
    min: null,
    max: null,
    unit: null,
    default: null,
    value: null,
    isSet: false,
    secret: false,
    livesIn: "app",
    editable: true,
    needsRestart: false,
    ...patch,
  };
}

const QUIET = setting({ name: "AGNTI_NOTICE_QUIET_HOURS", label: "Quiet hours", value: "22" });
const QUIET_FILE = setting({
  name: "AGNTI_QUIET_START",
  label: "Quiet start",
  livesIn: "file",
  editable: false,
});
const QUIET_LOCKED = setting({
  name: "AGNTI_QUIET_END",
  label: "Quiet end",
  editable: false,
});
const NO_PLAIN = setting({ name: "AGNTI_BACKUP_INTERVAL" });
const MODEL = setting({ name: "AGNTI_MODEL", label: "Chat model", group: "chat" });

test("the setting filter matches plain and variable names in any case, from three letters", () => {
  const settings = [QUIET, QUIET_FILE, QUIET_LOCKED, NO_PLAIN, MODEL];
  assert.deepEqual(filterPaletteSettings(settings, "quiet").map((one) => one.name), [
    "AGNTI_NOTICE_QUIET_HOURS",
    "AGNTI_QUIET_START",
    "AGNTI_QUIET_END",
  ]);
  assert.deepEqual(filterPaletteSettings(settings, "HOURS").map((one) => one.name), [
    "AGNTI_NOTICE_QUIET_HOURS",
  ]);
  assert.deepEqual(filterPaletteSettings(settings, "AGNTI_MODEL").map((one) => one.name), ["AGNTI_MODEL"]);
  assert.deepEqual(filterPaletteSettings(settings, "mOdEl").map((one) => one.name), ["AGNTI_MODEL"]);
  assert.deepEqual(filterPaletteSettings(settings, "qu"), []);
  assert.deepEqual(filterPaletteSettings(settings, "  qu  "), []);
  assert.deepEqual(filterPaletteSettings(settings, ""), []);
  assert.deepEqual(filterPaletteSettings(settings, "   "), []);
  assert.equal(paletteNeedsSettings("qu"), false);
  assert.equal(paletteNeedsSettings("qui"), true);
  assert.deepEqual(filterPaletteSettings(null, "quiet"), []);
  assert.deepEqual(filterPaletteSettings(undefined, "quiet"), []);
});

test("the setting filter puts settings changeable in the app first and stops at five", () => {
  const settings = [
    setting({ name: "AGNTI_ONLY_FILE", label: "Alpha file", livesIn: "file", editable: false }),
    setting({ name: "AGNTI_ONLY_READ", label: "Alpha read", editable: false }),
    setting({ name: "AGNTI_CHANGE_ONE", label: "Alpha one" }),
    setting({ name: "AGNTI_ONLY_FILE_TWO", label: "Alpha file two", livesIn: "file", editable: true }),
    setting({ name: "AGNTI_CHANGE_TWO", label: "Alpha two" }),
    setting({ name: "AGNTI_CHANGE_THREE", label: "Alpha three" }),
    setting({ name: "AGNTI_CHANGE_FOUR", label: "Alpha four" }),
  ];
  const found = filterPaletteSettings(settings, "alpha");
  assert.equal(found.length, PALETTE_SETTING_MAX);
  assert.deepEqual(found.map((one) => one.name), [
    "AGNTI_CHANGE_ONE",
    "AGNTI_CHANGE_TWO",
    "AGNTI_CHANGE_THREE",
    "AGNTI_CHANGE_FOUR",
    "AGNTI_ONLY_FILE",
  ]);
});

test("a setting with no plain name is matched and offered by its variable name", () => {
  assert.deepEqual(filterPaletteSettings([NO_PLAIN], "BACKUP").map((one) => one.name), ["AGNTI_BACKUP_INTERVAL"]);
  const rows = paletteRows("backup", { settings: [NO_PLAIN] });
  assert.equal(rows.filter((row) => row.action.type === "setting").length, 1);
  const row = rows.find((r) => r.action.type === "setting");
  assert.equal(row?.label, "AGNTI_BACKUP_INTERVAL");
  assert.equal(row?.detail, PALETTE_SETTING_DETAIL);
  assert.deepEqual(row?.action, { type: "setting", name: "AGNTI_BACKUP_INTERVAL" });
});

test("setting rows come after ordinary commands, say Setting, and carry no value", () => {
  const extra = setting({ name: "AGNTI_SETTINGS_EXTRA", label: "Settings extra", value: "8787" });
  const rows = paletteRows("settings", { settings: [extra] });
  assert.deepEqual(rows.slice(0, 2).map((row) => row.label), ["Settings", "Account"]);
  const last = rows.filter((row) => row.action.type === "setting").at(-1);
  assert.equal(last?.label, "Settings extra");
  assert.equal(last?.detail, "Setting");
  assert.deepEqual(last?.action, { type: "setting", name: "AGNTI_SETTINGS_EXTRA" });
  assert.equal(JSON.stringify(rows).includes("8787"), false);

  const quietRows = paletteRows("quiet", { settings: [QUIET, QUIET_FILE] }).filter((row) => row.action.type === "setting");
  assert.deepEqual(quietRows.map((row) => row.label), ["Quiet hours", "Quiet start"]);
  for (const row of quietRows) assert.equal(row.detail, "Setting");
  assert.equal(JSON.stringify(quietRows).includes("22"), false);
});

test("fewer than three letters offers no settings and choosing one runs its setting action", () => {
  const shortRows = paletteRows("qu", { settings: [QUIET] });
  assert.equal(shortRows.some((row) => row.action.type === "setting"), false);

  const query = "quiet";
  const options = { settings: [QUIET, QUIET_FILE] };
  const rows = paletteRows(query, options);
  const at = rows.findIndex((row) => row.action.type === "setting" && row.action.name === QUIET.name);
  assert.ok(at >= 0);
  const press = paletteKey({ query, active: at }, "Enter", options);
  assert.equal(press.kind, "run");
  if (press.kind !== "run") throw new Error("expected run");
  assert.deepEqual(press.action, { type: "setting", name: "AGNTI_NOTICE_QUIET_HOURS" });
});

test("choosing a setting opens the Settings page on it and closes the palette", () => {
  const href = settingHref("AGNTI_NOTICE_QUIET_HOURS");
  assert.equal(href, "/system?show=settings&setting=AGNTI_NOTICE_QUIET_HOURS");
  assert.equal(settingFromAddress(href.slice(href.indexOf("?"))), "AGNTI_NOTICE_QUIET_HOURS");

  const app = source("App.tsx");
  assert.match(app, /if \(action\.type === "setting"\) \{ openSystem\("settings", action\.name\); return; \}/);
  assert.match(app, /setting === undefined\s*\? systemSectionHref\(section\)\s*: settingHref\(setting\)/);
  const runPalette = app.slice(app.indexOf("const runPalette"), app.indexOf("const startNewJob"));
  assert.ok(runPalette.indexOf("setPalette(false)") >= 0);
  assert.ok(runPalette.indexOf("setPalette(false)") < runPalette.indexOf('action.type === "setting"'));

  const palette = source("palette.tsx");
  assert.match(palette, /usePaletteSettings\(open && paletteNeedsSettings\(state\.query\)\)/);
});

test("the palette settings are shared by two that ask at the same moment, and never carry a value", async () => {
  let calls = 0;
  const loader = paletteSettingsLoader(async () => {
    calls += 1;
    return { settings: [QUIET, NO_PLAIN] };
  });
  const [first, together] = await Promise.all([loader.load(), loader.load()]);
  assert.equal(calls, 1);
  const again = await loader.load();
  assert.equal(calls, 2, "read again each time the box opens");
  assert.deepEqual(first, [
    { name: "AGNTI_NOTICE_QUIET_HOURS", label: "Quiet hours", livesIn: "app", editable: true },
    { name: "AGNTI_BACKUP_INTERVAL", label: null, livesIn: "app", editable: true },
  ]);
  assert.deepEqual(together, first);
  assert.deepEqual(again, first);
  assert.equal("value" in first[0]!, false);

  const hidden = "agk_" + "x".repeat(32);
  const codeLoader = paletteSettingsLoader(async () => ({
    settings: [{
      ...setting({ name: "AGNTI_SECRET", label: "Secret code", secret: true, isSet: true }),
      value: hidden,
    }],
  }));
  const codeSettings = await codeLoader.load();
  assert.equal(JSON.stringify(codeSettings).includes(hidden), false);
  const codeRows = paletteRows("secret", { settings: codeSettings });
  assert.equal(JSON.stringify(codeRows).includes(hidden), false);
  assert.equal(codeRows[0]?.label, "Secret code");
});

test("failed or odd palette settings give an empty list, with no error", async () => {
  let calls = 0;
  const offline = paletteSettingsLoader(async () => {
    calls += 1;
    throw new Error("offline");
  });
  assert.deepEqual(await offline.load(), []);
  assert.deepEqual(await offline.load(), []);
  assert.equal(calls, 2, "and asked again");

  const odd = paletteSettingsLoader(async () => ({ settings: "not a list" }));
  assert.deepEqual(await odd.load(), []);
  const nothing = paletteSettingsLoader(async () => null);
  assert.deepEqual(await nothing.load(), []);
  const mixed = paletteSettingsLoader(async () => ({
    settings: [null, { name: 7 }, { name: "AGNTI_OK", livesIn: "app", editable: true, value: "hidden" }],
  }));
  assert.deepEqual(await mixed.load(), [
    { name: "AGNTI_OK", label: null, livesIn: "app", editable: true },
  ]);
});
