import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { timeWords } from "../src/dates.ts";
import {
  checkSettingValue,
  settingDefaultWords,
  settingDraftTimeWords,
  settingRangeWords,
  settingRowLines,
  settingValueWordsWithTime,
} from "../src/system-settings-model.ts";
import type { Setting } from "../src/system-model.ts";

function setting(overrides: Partial<Setting> = {}): Setting {
  return {
    name: "AGNTI_MODEL_TIMEOUT_MS",
    group: "chat",
    what: "How long, in milliseconds, a chat answer may take before it is stopped.",
    type: "number",
    choices: null,
    min: 1000,
    max: 300000,
    unit: "ms",
    default: "60000",
    value: null,
    isSet: false,
    secret: false,
    livesIn: "app",
    editable: true,
    needsRestart: false,
    ...overrides,
  };
}

test("a time in plain words covers whole minutes, part of a minute, hours and zero", () => {
  assert.equal(timeWords(60_000), "1 minute");
  assert.equal(timeWords(15 * 60_000), "15 minutes");
  assert.equal(timeWords(90_000), "1 minute 30 seconds");
  assert.equal(timeWords(3_600_000), "1 hour");
  assert.equal(timeWords(5_400_000), "1 hour 30 minutes");
  assert.equal(timeWords(3_661_000), "1 hour 1 minute 1 second");
  assert.equal(timeWords(0), "");
  assert.equal(timeWords(999), "");
  assert.equal(timeWords(1000), "1 second");
});

test("a time that is not a number or is under one second says nothing", () => {
  for (const bad of [
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
    -60_000,
    "60000" as unknown as number,
    null as unknown as number,
    undefined as unknown as number,
  ]) {
    assert.equal(timeWords(bad), "", String(bad));
  }
});

test("a value in milliseconds or seconds of a second or more also says the time plainly", () => {
  assert.equal(
    settingValueWordsWithTime(setting()),
    "60,000 milliseconds (1 minute)",
  );
  assert.equal(
    settingValueWordsWithTime(setting({
      name: "AGNTI_JOB_TIME_LIMIT_S",
      group: "jobs",
      min: 60,
      max: 7200,
      unit: "seconds",
      default: "900",
    })),
    "900 seconds (15 minutes)",
  );
  assert.equal(
    settingValueWordsWithTime(setting({ value: "90000", isSet: true })),
    "90,000 milliseconds (1 minute 30 seconds)",
  );
  assert.equal(
    settingValueWordsWithTime(setting({
      min: 1000,
      max: 7_200_000,
      value: "7200000",
      isSet: true,
    })),
    "7,200,000 milliseconds (2 hours)",
  );
});

test("a value under one second, zero or not a number is left as it is", () => {
  assert.equal(
    settingValueWordsWithTime(setting({ min: 0, value: "500", isSet: true })),
    "500 milliseconds",
  );
  assert.equal(
    settingValueWordsWithTime(setting({ min: 0, value: "0", isSet: true })),
    "0 milliseconds",
  );
  assert.equal(
    settingValueWordsWithTime(setting({ value: "not a number", isSet: true })),
    "not a number milliseconds",
  );
  assert.equal(
    settingValueWordsWithTime(setting({
      name: "AGNTI_CONTEXT_WORDS",
      unit: "words",
      min: 100,
      max: 3000,
      default: "600",
      value: "900",
      isSet: true,
    })),
    "900 words",
  );
  assert.equal(
    settingValueWordsWithTime(setting({ secret: true, value: null, isSet: true })),
    "kept secret: set",
  );
});

test("the default line also says the time in plain words", () => {
  const changed = setting({ default: "30000", value: "60000", isSet: true });
  assert.equal(
    settingDefaultWords(changed),
    "30,000 milliseconds, 30 seconds",
  );
  assert.deepEqual(settingRowLines(changed), {
    note: "Changed from the default (30,000 milliseconds, 30 seconds).",
    changedFromDefault: true,
  });

  const seconds = setting({
    name: "AGNTI_JOB_TIME_LIMIT_S",
    group: "jobs",
    min: 60,
    max: 7200,
    unit: "seconds",
    default: "1800",
    value: "600",
    isSet: true,
  });
  assert.equal(
    settingRowLines(seconds).note,
    "Changed from the default (1,800 seconds, 30 minutes).",
  );

  const short = setting({ min: 0, default: "500", value: "0", isSet: true });
  assert.equal(settingRowLines(short).note, "Changed from the default (500 milliseconds).");
});

test("the field hint says what a typed time means while it is being typed", () => {
  const timeout = setting();
  assert.equal(
    settingDraftTimeWords(timeout, "90000"),
    "90,000 milliseconds (1 minute 30 seconds)",
  );
  assert.equal(
    settingDraftTimeWords(timeout, "60000"),
    "60,000 milliseconds (1 minute)",
  );
  assert.equal(settingDraftTimeWords(timeout, "0"), "");
  assert.equal(settingDraftTimeWords(timeout, "500"), "");
  assert.equal(settingDraftTimeWords(timeout, ""), "");
  assert.equal(settingDraftTimeWords(timeout, "soon"), "");
  assert.equal(
    settingDraftTimeWords(setting({
      name: "AGNTI_JOB_TIME_LIMIT_S",
      group: "jobs",
      min: 60,
      max: 7200,
      unit: "seconds",
      default: "900",
    }), "900"),
    "900 seconds (15 minutes)",
  );
  assert.equal(
    settingDraftTimeWords(setting({ unit: "words", min: 100, max: 3000 }), "900"),
    "",
  );
});

test("the number that is saved and the range check do not change", () => {
  const timeout = setting();
  assert.deepEqual(checkSettingValue(timeout, " 90000 "), { ok: true, value: "90000" });
  assert.deepEqual(checkSettingValue(timeout, "1000"), { ok: true, value: "1000" });
  assert.equal(checkSettingValue(timeout, "999").ok, false);
  assert.equal(checkSettingValue(timeout, "300001").ok, false);
  assert.equal(
    settingRangeWords(timeout),
    "From 1,000 to 300,000 milliseconds (1 second to 5 minutes)",
  );
});

test("the Settings page draws the value and the typed time hint with the plain time helpers", () => {
  const source = readFileSync(
    new URL("../src/system-settings.tsx", import.meta.url),
    "utf8",
  );
  assert.match(source, /settingValueWordsWithTime\(current\)/);
  assert.match(source, /settingDraftTimeWords\(current, editValue\)/);
  assert.match(source, /hint=\{current\.type === "number" && fieldHint !== "" \? fieldHint : undefined\}/);
});
