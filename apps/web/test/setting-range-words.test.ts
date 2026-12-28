import test from "node:test";
import assert from "node:assert/strict";
import {
  changeSettingEdit,
  settingEditReason,
  startSettingEdit,
} from "../src/setting-edit-model.ts";
import {
  checkSettingValue,
  settingRangeWords,
} from "../src/system-settings-model.ts";
import { states } from "../src/gallery/system-data.ts";
import { isSystemReply } from "../src/system-model.ts";
import type { Setting, SystemReply } from "../src/system-model.ts";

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

test("a range names the unit as the thing counted", () => {
  assert.equal(settingRangeWords(setting()), "From 100 to 3,000 words");
  assert.equal(
    settingRangeWords(setting({ unit: "tokens", min: 16, max: 4000 })),
    "From 16 to 4,000 tokens",
  );
  assert.equal(
    settingRangeWords(setting({ unit: "widgets", min: 100, max: 3000 })),
    "From 100 to 3,000 widgets",
  );
});

test("a time range adds the plain time", () => {
  assert.equal(
    settingRangeWords(setting({
      name: "AGNTI_JOB_TIME_LIMIT_S",
      group: "jobs",
      min: 60,
      max: 7200,
      unit: "seconds",
      default: "1800",
    })),
    "From 60 to 7,200 seconds (1 minute to 2 hours)",
  );
  assert.equal(
    settingRangeWords(setting({
      min: 5000,
      max: 600000,
      unit: "ms",
      default: "60000",
    })),
    "From 5,000 to 600,000 milliseconds (5 seconds to 10 minutes)",
  );
  assert.equal(
    settingRangeWords(setting({ min: 0, max: 500, unit: "ms" })),
    "From 0 to 500 milliseconds",
  );
});

test("a setting without a unit says it is a whole number", () => {
  assert.equal(
    settingRangeWords(setting({ min: 1, max: 10, unit: null })),
    "A whole number from 1 to 10",
  );
});

test("one-sided limits say at least or at most", () => {
  assert.equal(
    settingRangeWords(setting({ max: null, unit: "words" })),
    "At least 100 words",
  );
  assert.equal(
    settingRangeWords(setting({ min: null, max: 3000, unit: "words" })),
    "At most 3,000 words",
  );
  assert.equal(
    settingRangeWords(setting({ max: null, unit: null })),
    "At least 100",
  );
  assert.equal(
    settingRangeWords(setting({ min: null, max: 3000, unit: null })),
    "At most 3,000",
  );
  assert.equal(
    settingRangeWords(setting({ min: null, max: null, unit: "words" })),
    "A whole number, in words",
  );
  assert.equal(settingRangeWords(setting({ min: null, max: null, unit: null })), null);
  assert.equal(settingRangeWords(setting({ type: "text", min: null, max: null, unit: null })), null);
});

test("an out-of-range value uses the same range words", () => {
  const words = setting();
  const range = settingRangeWords(words);
  assert.ok(range !== null);
  const low = checkSettingValue(words, "99");
  assert.equal(low.ok, false);
  if (!low.ok) {
    assert.equal(low.reason, "Enter a whole number from 100 to 3,000 words.");
    assert.match(low.reason, new RegExp(range.replace("From ", "from ")));
  }
  const high = checkSettingValue(words, "3001");
  assert.equal(high.ok, false);
  if (!high.ok) assert.match(high.reason, /from 100 to 3,000 words/);

  const noUnit = setting({ min: 1, max: 10, unit: null });
  const badNumber = checkSettingValue(noUnit, "many");
  assert.equal(badNumber.ok, false);
  if (!badNumber.ok) {
    assert.equal(badNumber.reason, "Enter a whole number from 1 to 10.");
  }

  const atLeast = checkSettingValue(setting({ max: null }), "99");
  assert.equal(atLeast.ok, false);
  if (!atLeast.ok) {
    assert.equal(atLeast.reason, "Enter a whole number of at least 100 words.");
  }
  const atMost = checkSettingValue(setting({ min: null, max: 3000 }), "3001");
  assert.equal(atMost.ok, false);
  if (!atMost.ok) {
    assert.equal(atMost.reason, "Enter a whole number of at most 3,000 words.");
  }

  const time = setting({
    name: "AGNTI_JOB_TIME_LIMIT_S",
    group: "jobs",
    min: 60,
    max: 7200,
    unit: "seconds",
    default: "1800",
  });
  const tooShort = checkSettingValue(time, "59");
  assert.equal(tooShort.ok, false);
  if (!tooShort.ok) {
    assert.equal(
      tooShort.reason,
      "Enter a whole number from 60 to 7,200 seconds (1 minute to 2 hours).",
    );
  }
});

test("the gallery's value out of range state still draws with the range words", () => {
  const state = states.find((entry) => entry.state === "Value out of range");
  assert.ok(state);
  assert.equal(state.section, "settings");
  assert.equal(state.settingName, "AGNTI_CONTEXT_WORDS");
  const reply = state.replies["GET /api/system"];
  assert.ok(reply && !("wait" in reply) && !("fail" in reply) && reply.status < 400);
  assert.equal(isSystemReply(reply.body), true);
  const body = reply.body as SystemReply;
  const source = body.settings.find((entry) => entry.name === "AGNTI_CONTEXT_WORDS");
  assert.ok(source);
  const out = String((source.max ?? 3000) + 1);
  const preview = changeSettingEdit(startSettingEdit(source), out);
  assert.equal(preview.kind, "checking");
  assert.equal(settingEditReason(preview), "Enter a whole number from 100 to 3,000 words.");
  assert.equal(settingRangeWords(source), "From 100 to 3,000 words");
});
