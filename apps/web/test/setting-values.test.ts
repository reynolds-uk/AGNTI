import test from "node:test";
import assert from "node:assert/strict";
import {
  settingDefaultWords,
  settingDiffersFromDefault,
  settingRangeWords,
  settingValueInForce,
  settingValueWords,
} from "../src/system-model.ts";
import type { Setting } from "../src/system-model.ts";
import {
  SETTING_DEFAULT_NOTE,
  settingRowLines,
} from "../src/system-settings-model.ts";

function setting(overrides: Partial<Setting> = {}): Setting {
  return {
    name: "AGNTI_CONTEXT_WORDS",
    group: "chat",
    what: "How many words of the record go with a chat question.",
    type: "number",
    choices: null,
    min: 100,
    max: 3000,
    unit: "words",
    default: "600",
    value: "900",
    isSet: true,
    secret: false,
    livesIn: "app",
    editable: true,
    needsRestart: false,
    ...overrides,
  };
}

test("a number at its default shows the default value with its grouped digits and unit", () => {
  const atDefault = setting({
    name: "AGNTI_MODEL_TIMEOUT_MS",
    min: 1000,
    max: 300000,
    unit: "ms",
    default: "60000",
    value: null,
    isSet: false,
  });
  assert.equal(settingValueInForce(atDefault), "60000");
  assert.equal(settingValueWords(atDefault), "60,000 milliseconds");
  assert.equal(settingDefaultWords(atDefault), "60,000 milliseconds, 1 minute");
  assert.equal(settingDiffersFromDefault(atDefault), false);
  assert.deepEqual(settingRowLines(atDefault), {
    note: SETTING_DEFAULT_NOTE,
    changedFromDefault: false,
  });
  assert.equal(settingRowLines(atDefault).note, "The default.");
});

test("a changed number shows its value and names the default it differs from", () => {
  const changed = setting();
  assert.equal(settingValueWords(changed), "900 words");
  assert.equal(settingDiffersFromDefault(changed), true);
  assert.deepEqual(settingRowLines(changed), {
    note: "Changed from the default (600 words).",
    changedFromDefault: true,
  });

  const seconds = setting({
    name: "AGNTI_JOB_TIME_LIMIT_S",
    min: 60,
    max: 7200,
    unit: "seconds",
    default: "1800",
    value: "600",
  });
  assert.equal(settingValueWords(seconds), "600 seconds");
  assert.equal(settingRowLines(seconds).note, "Changed from the default (1,800 seconds, 30 minutes).");
});

test("a number without a unit is grouped and a unit the registry does not send is shown as it is", () => {
  const port = setting({
    name: "AGNTI_PORT",
    min: 1,
    max: 65535,
    unit: null,
    default: "4317",
    value: "4317",
  });
  assert.equal(settingValueWords(port), "4,317");
  assert.equal(settingRowLines(port).note, SETTING_DEFAULT_NOTE);

  const tokens = setting({
    name: "AGNTI_MODEL_MAX_TOKENS",
    min: 16,
    max: 4000,
    unit: "tokens",
    default: "800",
    value: "1200",
  });
  assert.equal(settingValueWords(tokens), "1,200 tokens");

  const jobs = setting({
    name: "AGNTI_HELPER_MAX_RUNNING",
    min: 1,
    max: 4,
    unit: "jobs",
    default: "1",
    value: "2",
  });
  assert.equal(settingValueWords(jobs), "2 jobs");

  const unknown = setting({
    name: "AGNTI_CUSTOM_SIZE",
    unit: "widgets",
    default: "1000",
    value: "1250",
  });
  assert.equal(settingValueWords(unknown), "1,250 widgets");
  assert.equal(settingRangeWords(unknown), "From 100 to 3,000 widgets");
});

test("a switch reads On or Off and a choice reads as its words", () => {
  const off = setting({
    name: "AGNTI_NOTICE_JOB_FINISHED",
    type: "boolean",
    min: null,
    max: null,
    unit: null,
    default: "true",
    value: null,
    isSet: false,
  });
  assert.equal(settingValueWords(off), "On");
  assert.equal(settingRowLines(off).note, "The default.");

  const on = setting({
    name: "AGNTI_SECURE",
    type: "boolean",
    min: null,
    max: null,
    unit: null,
    default: "false",
    value: "true",
  });
  assert.equal(settingValueWords(on), "On");
  assert.equal(settingRowLines(on).note, "Changed from the default (Off).");

  const switchedOff = setting({
    name: "AGNTI_NOTICE_APPROVAL",
    type: "boolean",
    min: null,
    max: null,
    unit: null,
    default: "true",
    value: "off",
  });
  assert.equal(settingValueWords(switchedOff), "Off");

  const choice = setting({
    name: "AGNTI_NOTICE_QUIET_HOURS",
    type: "choice",
    choices: ["none", "22:00-07:00", "20:00-08:00"],
    min: null,
    max: null,
    unit: null,
    default: "none",
    value: "22:00-07:00",
  });
  assert.equal(settingValueWords(choice), "22:00-07:00");
  assert.equal(settingRowLines(choice).note, "Changed from the default (none).");

  const defaultChoice = setting({
    name: "AGNTI_NOTICE_QUIET_HOURS",
    type: "choice",
    choices: ["none", "22:00-07:00", "20:00-08:00"],
    min: null,
    max: null,
    unit: null,
    default: "none",
    value: null,
    isSet: false,
  });
  assert.equal(settingValueWords(defaultChoice), "none");
  assert.equal(settingRowLines(defaultChoice).note, "The default.");
});

test("a text reads as it is, and an empty text reads Empty", () => {
  const text = setting({
    name: "AGNTI_RELEASE",
    type: "text",
    min: null,
    max: null,
    unit: null,
    default: null,
    value: "2026.12.26",
  });
  assert.equal(settingValueWords(text), "2026.12.26");
  assert.equal(settingRowLines(text).note, "Changed from the default (Empty).");

  const empty = setting({
    name: "AGNTI_RP_ID",
    type: "text",
    min: null,
    max: null,
    unit: null,
    default: null,
    value: "",
  });
  assert.equal(settingValueWords(empty), "Empty");
  assert.equal(settingRowLines(empty).note, "The default.");

  const unsetEmpty = setting({
    name: "AGNTI_RELEASE",
    type: "text",
    min: null,
    max: null,
    unit: null,
    default: null,
    value: null,
    isSet: false,
  });
  assert.equal(settingValueWords(unsetEmpty), "Empty");
  assert.equal(settingRowLines(unsetEmpty).note, "The default.");
});

test("a secret reads kept secret and never shows its value", () => {
  const set = setting({
    name: "AGNTI_MODEL_KEY_PATH",
    type: "path",
    min: null,
    max: null,
    unit: null,
    default: null,
    value: null,
    isSet: true,
    secret: true,
  });
  assert.equal(settingValueWords(set), "kept secret: set");
  assert.doesNotMatch(settingValueWords(set), /not set/);
  assert.equal(settingRowLines(set).note, "Changed from the default (Empty).");

  const unset = setting({
    name: "AGNTI_MODEL_KEY_PATH",
    type: "path",
    min: null,
    max: null,
    unit: null,
    default: null,
    value: null,
    isSet: false,
    secret: true,
  });
  assert.equal(settingValueWords(unset), "kept secret: not set");
  assert.equal(settingRowLines(unset).note, "The default.");
});

test("the number field hint names the unit and the range", () => {
  const timeout = setting({
    name: "AGNTI_MODEL_TIMEOUT_MS",
    min: 1000,
    max: 300000,
    unit: "ms",
    default: "60000",
  });
  assert.equal(
    settingRangeWords(timeout),
    "From 1,000 to 300,000 milliseconds (1 second to 5 minutes)",
  );
  const noUnit = setting({
    min: null,
    max: null,
    unit: null,
  });
  assert.equal(settingRangeWords(noUnit), null);
  assert.equal(
    settingRangeWords(setting({ unit: null })),
    "A whole number from 100 to 3,000",
  );
});
