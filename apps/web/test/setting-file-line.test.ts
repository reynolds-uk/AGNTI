import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  SETTING_FILE_RESTART_SENTENCE,
  SETTING_FILE_SECRET_NOTE,
  SETTING_FILE_WHERE_NOTE,
  SETTING_HOW_LABEL,
  settingFileHelp,
  settingFileLine,
  settingFileSentence,
} from "../src/system-settings-model.ts";
import type { Setting } from "../src/system-model.ts";

function setting(overrides: Partial<Setting> = {}): Setting {
  return {
    name: "AGNTI_CONTEXT_WORDS",
    label: "Record words sent with a question",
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
    livesIn: "file",
    editable: false,
    needsRestart: true,
    ...overrides,
  };
}

test("the control label and where-the-file sentence use plain words", () => {
  assert.equal(SETTING_HOW_LABEL, "How to change it");
  assert.match(SETTING_FILE_WHERE_NOTE, /the service's environment file/);
  assert.equal(SETTING_FILE_RESTART_SENTENCE, "Restart AGNTI after changing it.");
  assert.equal(
    SETTING_FILE_SECRET_NOTE,
    "Type the value yourself. AGNTI never shows a secret.",
  );
});

test("a value in force is shown in the configuration-file line", () => {
  const lines = settingFileHelp(setting({ value: "1200", default: "600", isSet: true }));
  assert.equal(lines.line, "AGNTI_CONTEXT_WORDS=1200");
  assert.equal(
    lines.sentence,
    "Set it in the service's environment file. Restart AGNTI after changing it.",
  );
});

test("only a default gives NAME=default, from the environment setting", () => {
  const host = setting({ name: "AGNTI_HOST", value: null, isSet: false, default: "127.0.0.1" });
  assert.equal(settingFileLine(host), "AGNTI_HOST=127.0.0.1");

  const port = setting({
    name: "AGNTI_PORT",
    type: "number",
    value: null,
    isSet: false,
    default: "4317",
  });
  assert.equal(settingFileLine(port), "AGNTI_PORT=4317");
});

test("a setting with neither a value nor a default leaves nothing after the equals sign", () => {
  const empty = setting({
    name: "AGNTI_DATA_DIR",
    type: "path",
    value: null,
    isSet: false,
    default: null,
  });
  assert.equal(settingFileLine(empty), "AGNTI_DATA_DIR=");
});

test("the restart sentence appears only when the setting needs a restart", () => {
  const restarting = setting({ needsRestart: true });
  assert.equal(
    settingFileSentence(restarting),
    "Set it in the service's environment file. Restart AGNTI after changing it.",
  );
  assert.match(settingFileSentence(restarting), /Restart AGNTI after changing it\./);

  const immediate = setting({ needsRestart: false });
  assert.equal(settingFileSentence(immediate), "Set it in the service's environment file.");
  assert.doesNotMatch(settingFileSentence(immediate), /restart/i);
});

test("a secret setting shows NAME= with nothing after it and never shows the secret", () => {
  const secret = setting({
    name: "AGNTI_HELPER_TOKEN_PATH",
    type: "path",
    secret: true,
    value: null,
    isSet: true,
  });
  assert.equal(settingFileLine(secret), "AGNTI_HELPER_TOKEN_PATH=");
  assert.equal(
    settingFileSentence(secret),
    "Set it in the service's environment file. Restart AGNTI after changing it. " +
      "Type the value yourself. AGNTI never shows a secret.",
  );
  assert.match(settingFileSentence(secret), /Type the value yourself\. AGNTI never shows a secret\./);

  const unsetSecret = setting({ name: "AGNTI_MODEL_KEY_PATH", secret: true, isSet: false });
  assert.equal(settingFileLine(unsetSecret), "AGNTI_MODEL_KEY_PATH=");
  assert.match(settingFileSentence(unsetSecret), /never shows a secret/);
});

test("a value with a space or a # is written in double quotes", () => {
  const spaces = setting({
    name: "AGNTI_DATA_DIR",
    type: "path",
    value: "/srv/the record",
    isSet: true,
  });
  assert.equal(settingFileLine(spaces), 'AGNTI_DATA_DIR="/srv/the record"');

  const hash = setting({
    name: "AGNTI_MODEL_HEADERS",
    type: "list",
    value: "X-Example: one#two",
    isSet: true,
  });
  assert.equal(settingFileLine(hash), 'AGNTI_MODEL_HEADERS="X-Example: one#two"');

  const defaultWithSpace = setting({
    name: "AGNTI_ORIGINS",
    type: "list",
    value: null,
    isSet: false,
    default: "https://a.test https://b.test",
  });
  assert.equal(settingFileLine(defaultWithSpace), 'AGNTI_ORIGINS="https://a.test https://b.test"');

  const plain = setting({
    name: "AGNTI_RELEASE",
    type: "text",
    value: "2026.12.24",
    isSet: true,
  });
  assert.equal(settingFileLine(plain), "AGNTI_RELEASE=2026.12.24");

  const empty = setting({
    name: "AGNTI_RELEASE",
    type: "text",
    value: "",
    isSet: true,
  });
  assert.equal(settingFileLine(empty), "AGNTI_RELEASE=");
});

test("the helper is pure and never changes the setting", () => {
  const source = setting();
  const snapshot = { ...source, choices: source.choices };
  settingFileHelp(source);
  settingFileLine(source);
  settingFileSentence(source);
  assert.deepEqual(source, snapshot);
});

test("the Settings page draws a keyboard button with the mono line and the answer Copy helper", () => {
  const source = readFileSync(
    new URL("../src/system-settings.tsx", import.meta.url),
    "utf8",
  );
  assert.match(source, /from "\.\/copy-model\.ts"/);
  assert.match(source, /copyLabel\(/);
  assert.match(source, /copyStateAfter\(/);
  assert.match(source, /copyAnnouncement\(/);
  assert.match(source, /navigator\.clipboard\.writeText/);
  assert.match(source, /aria-expanded=\{howOpen\}/);
  assert.match(source, /min-h-tap/);
  assert.match(source, /font-mono/);
});
