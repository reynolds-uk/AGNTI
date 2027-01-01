// T94-24: a second reader of System and its settings: row words, edit states, checks and status.
import test from "node:test";
import assert from "node:assert/strict";
import {
  SETTING_DEFAULT_SAVING_WORDS,
  SETTING_SAVE_REFUSED_REASON,
  canSaveSettingEdit,
  changeSettingEdit,
  checkSettingValue,
  isEditState,
  isSetting,
  refusedSettingEdit,
  restingSettingEdit,
  savedSettingEdit,
  settingDiffersFromDefault,
  settingEditAnnouncement,
  settingEditInitialValue,
  settingEditReason,
  settingEditReducer,
  settingRangePhrase,
  settingResetStart,
  settingSaveStart,
  settingUnitWords,
  startSettingEdit,
} from "../src/setting-edit-model.ts";
import {
  SETTING_FILE_NOTE,
  SYSTEM_ERROR_REASON,
  SYSTEM_ERROR_TITLE,
  systemAnnouncement,
  systemSurface,
  systemSummary,
  systemView,
} from "../src/system-model.ts";
import {
  SETTING_FILE_RESTART_NOTE,
  filterSystemGroups,
  findSettingView,
  initialSettingChoice,
  settingCanChangeHere,
  settingChoiceForName,
  settingCheckReason,
  settingDraftTimeWords,
  settingFileHelp,
  settingGroupsToShow,
  settingRangeWords,
  settingRowHeading,
  settingRowLines,
  settingTitle,
  settingValueWords,
  settingValueWordsWithTime,
} from "../src/system-settings-model.ts";
import type { Setting, SystemReply, SystemStatus } from "../src/system-model.ts";
import { deleteSetting, putSetting } from "../src/system-api.ts";
import type { FetchLike } from "../src/system-api.ts";

const NOW = new Date(2026, 11, 28, 12, 0);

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
    livesIn: "app",
    editable: true,
    needsRestart: false,
    ...overrides,
  };
}

function status(overrides: Partial<SystemStatus> = {}): SystemStatus {
  return {
    version: "2026.12.24",
    schema: 9,
    record: "ok",
    recordReason: null,
    chatModel: { name: "local-model", reachable: true },
    workshop: { configured: true, reachable: true, running: 1 },
    notices: { configured: true, devices: 2 },
    lastBackup: new Date(2026, 11, 27, 4, 15).toISOString(),
    factory: { configured: true },
    workers: [],
    startedAt: new Date(2026, 11, 28, 8, 0).toISOString(),
    ...overrides,
  };
}

function replyOf(settings: Setting[] = [], overrides: Partial<SystemReply> = {}): SystemReply {
  return { status: status(), settings, parts: [], ...overrides };
}

// Flagged: settingUnitWords uses a plain object lookup, so units named like Object properties (constructor, toString) return inherited functions and settingRangeWords throws on them.
test("a unit word that matches an object property is shown as text and never breaks a range", {
  skip: "Flagged: settingUnitWords uses a plain object lookup, so units named like Object properties (constructor, toString) return inherited functions and settingRangeWords throws on them",
}, () => {
  for (const unit of ["constructor", "toString", "__proto__", "hasOwnProperty"]) {
    assert.equal(settingUnitWords(unit), unit);
  }
  const odd = setting({ unit: "constructor", min: 100, max: 3000 });
  assert.equal(settingRangeWords(odd), "From 100 to 3,000 constructor");
  assert.equal(settingValueWords(odd), "900 constructor");
});

test("a secret setting never shows its value in row words, file help or an edit field", () => {
  const hidden = "agk_" + "x".repeat(32);
  const secretSet = setting({
    name: "AGNTI_MODEL_KEY_PATH",
    label: "Chat model key file",
    type: "path",
    unit: null,
    min: null,
    max: null,
    default: null,
    value: null,
    isSet: true,
    secret: true,
    livesIn: "file",
    editable: false,
    needsRestart: true,
  });
  assert.equal(settingValueWords(secretSet), "kept secret: set");
  assert.equal(settingValueWordsWithTime(secretSet), "kept secret: set");
  assert.equal(settingEditInitialValue(secretSet), "");
  const help = settingFileHelp(secretSet);
  assert.equal(help.line, "AGNTI_MODEL_KEY_PATH=");
  assert.equal(help.line.includes(hidden), false);
  const view = systemView(replyOf([secretSet]), NOW);
  assert.equal(JSON.stringify(view).includes(hidden), false);
  assert.equal(view.groups[0].settings[0].value, "kept secret: set");

  const secretUnset = setting({
    ...secretSet,
    isSet: false,
  });
  assert.equal(settingValueWords(secretUnset), "kept secret: not set");
  assert.equal(settingEditInitialValue(secretUnset), "");
  assert.equal(settingFileHelp(secretUnset).line, "AGNTI_MODEL_KEY_PATH=");
});

// Flagged: settingEditInitialValue reads setting.value before checking setting.secret, so a secret setting carrying a non-null value puts it in the edit field.
test("a secret setting that carries a value still starts the edit field empty", {
  skip: "Flagged: settingEditInitialValue reads setting.value before checking setting.secret, so a secret setting carrying a non-null value puts it in the edit field",
}, () => {
  const hidden = "agk_" + "x".repeat(32);
  const leaked = setting({
    name: "AGNTI_MODEL_KEY_PATH",
    label: "Chat model key file",
    type: "path",
    unit: null,
    min: null,
    max: null,
    default: null,
    value: hidden,
    isSet: true,
    secret: true,
    livesIn: "file",
    editable: false,
    needsRestart: true,
  });
  assert.equal(settingEditInitialValue(leaked), "");
  assert.equal(settingEditInitialValue(leaked).includes(hidden), false);
});

test("a setting marked secret with a value is refused, while a hidden value is accepted", () => {
  assert.equal(isSetting(setting({ secret: true, value: "shown" })), false);
  assert.equal(isSetting(setting({ secret: true, value: null, isSet: true })), true);
  assert.equal(isSetting(setting({ secret: true, value: null, isSet: false })), true);
});

// Flagged: checkSettingValue accepts a null character in text, so it can be sent to the record's settings table where some database builds cut the text there.
test("a null character is refused or taken out of a text setting value", {
  skip: "Flagged: checkSettingValue accepts a null character in text, so it can be sent to the record's settings table where some database builds cut the text there",
}, () => {
  const item = setting({
    type: "text",
    min: null,
    max: null,
    unit: null,
    default: null,
    value: "plain",
  });
  const checked = checkSettingValue(item, "left\u0000right");
  assert.equal(checked.ok, false);
  if (checked.ok) assert.equal(checked.value.includes("\u0000"), false);
});

test("text with control marks, an override or markup stays plain words and the size limit holds", () => {
  const item = setting({
    type: "text",
    min: null,
    max: null,
    unit: null,
    default: null,
    value: null,
    isSet: false,
  });
  const awkward = "  \u0007\u202e<img src=x onerror=\"alert(1)\"><script>alert(1)</script>  ";
  const checked = checkSettingValue(item, awkward);
  assert.equal(checked.ok, true);
  if (checked.ok) {
    assert.equal(
      checked.value,
      "\u0007\u202e<img src=x onerror=\"alert(1)\"><script>alert(1)</script>",
    );
  }
  assert.equal(checkSettingValue(item, "a".repeat(4000)).ok, true);
  assert.equal(checkSettingValue(item, "a".repeat(4001)).ok, false);
  assert.equal(checkSettingValue(item, "a".repeat(10_000)).ok, false);
  assert.equal(checkSettingValue(item, "   ").ok, false);
  for (const bad of [null, undefined, 7, {}, [], true]) {
    assert.equal(checkSettingValue(item, bad).ok, false, String(bad));
  }
  const longTitle = "\u202e<b>Label</b> " + "x".repeat(10_000);
  assert.equal(settingTitle(setting({ name: "AGNTI_ODD", label: longTitle })), longTitle);
});

test("each kind refuses the wrong type and holds its limits on both sides", () => {
  const bool = setting({
    type: "boolean",
    min: null,
    max: null,
    unit: null,
    default: "false",
    value: "true",
  });
  assert.deepEqual(checkSettingValue(bool, " ON "), { ok: true, value: "true" });
  assert.deepEqual(checkSettingValue(bool, "OFF"), { ok: true, value: "false" });
  for (const bad of ["", "  ", "yes", "2", "maybe"]) {
    assert.equal(checkSettingValue(bool, bad).ok, false, bad);
  }

  const choice = setting({
    type: "choice",
    choices: ["none", "22:00-07:00"],
    min: null,
    max: null,
    unit: null,
    default: "none",
    value: "none",
  });
  assert.deepEqual(checkSettingValue(choice, " 22:00-07:00 "), {
    ok: true,
    value: "22:00-07:00",
  });
  assert.equal(checkSettingValue(choice, "other").ok, false);
  assert.equal(checkSettingValue(choice, "").ok, false);
  assert.equal(
    checkSettingValue(setting({
      type: "choice",
      choices: null,
      min: null,
      max: null,
      unit: null,
    }), "x").ok,
    false,
  );

  const words = setting();
  assert.deepEqual(checkSettingValue(words, "0100"), { ok: true, value: "100" });
  assert.equal(checkSettingValue(words, "3000").ok, true);
  assert.equal(checkSettingValue(words, "99").ok, false);
  assert.equal(checkSettingValue(words, "3001").ok, false);
  assert.equal(checkSettingValue(setting({ min: 100, max: null }), "100").ok, true);
  assert.equal(checkSettingValue(setting({ min: null, max: 3000 }), "3000").ok, true);
  assert.equal(checkSettingValue(words, "9".repeat(16)).ok, false);
  const badNumber = checkSettingValue(words, "99");
  if (!badNumber.ok) assert.equal(badNumber.reason, settingCheckReason(words, "99"));
  assert.equal(settingCheckReason(words, "1200"), null);
});

test("a setting reply must have every field of the right type and never hide a secret value", () => {
  assert.equal(isSetting(setting()), true);
  const required = [
    "name", "group", "what", "type", "choices", "min", "max", "unit",
    "default", "value", "isSet", "secret", "livesIn", "editable", "needsRestart",
  ];
  for (const key of required) {
    const copy = { ...setting() } as Record<string, unknown>;
    delete copy[key];
    assert.equal(isSetting(copy), false, key);
  }
  for (const bad of [
    setting({ group: "nope" as never }),
    setting({ type: "money" as never }),
    setting({ livesIn: "cloud" as never }),
    setting({ choices: ["a", 2] as unknown as string[] }),
    setting({ min: Infinity }),
    setting({ min: NaN }),
    setting({ min: "100" as never }),
    setting({ isSet: "yes" as never }),
    setting({ editable: 1 as never }),
    setting({ needsRestart: null as never }),
    setting({ label: 7 as never }),
  ]) {
    assert.equal(isSetting(bad), false, JSON.stringify(bad));
  }
  assert.equal(isSetting(null), false);
  assert.equal(isSetting([]), false);
  const hostile = Object.defineProperty({}, "name", {
    enumerable: true,
    get() { throw new Error("boom"); },
  });
  assert.equal(isSetting(hostile), false);
});

// Flagged: checkSetting accepts a setting with an empty or whitespace-only name or description, so a malformed server reply passes isSetting with no usable title or sentence.
test("a setting name and description must hold words", {
  skip: "Flagged: checkSetting accepts a setting with an empty or whitespace-only name or description, so a malformed server reply passes isSetting with no usable title or sentence",
}, () => {
  for (const bad of ["", "   ", "\t\n"]) {
    assert.equal(isSetting(setting({ name: bad })), false, JSON.stringify(bad));
    assert.equal(isSetting(setting({ what: bad })), false, JSON.stringify(bad));
  }
});

// Flagged: isEditState only checks that kind is a string and setting is an object, so malformed edit states with an unknown kind or a non-setting pass as valid.
test("only a known edit state with a real setting is an edit state", {
  skip: "Flagged: isEditState only checks that kind is a string and setting is an object, so malformed edit states with an unknown kind or a non-setting pass as valid",
}, () => {
  assert.equal(isEditState(restingSettingEdit(setting())), true);
  for (const bad of [
    null,
    undefined,
    7,
    "resting",
    {},
    { kind: "resting" },
    { kind: "nonsense", setting: setting() },
    { kind: "resting", setting: {} },
    { kind: "saved", setting: null },
  ]) {
    assert.equal(isEditState(bad), false, JSON.stringify(bad));
  }
});

test("a refused save keeps the old setting and shows the server's words, never widened", () => {
  const source = setting();
  const saving = settingSaveStart(changeSettingEdit(startSettingEdit(source), " 1200 "));
  if (!saving || saving.kind !== "saving") throw new Error("expected saving");
  const reason = "  /srv/record/settings.db holds marker_7  ";
  const refused = refusedSettingEdit(saving, reason);
  assert.equal(refused.kind, "refused");
  if (refused.kind !== "refused") throw new Error("expected refused");
  assert.equal(refused.reason, "/srv/record/settings.db holds marker_7");
  assert.equal(refused.reason.includes("could not be saved"), false);
  assert.equal(refused.setting.value, "900");
  assert.equal(refused.value, "1200");
  assert.equal(settingEditReason(refused), refused.reason);
  assert.equal(settingEditAnnouncement(refused), "");
  const blank = refusedSettingEdit(saving, "   ");
  if (blank.kind !== "refused") throw new Error("expected refused");
  assert.equal(blank.reason, SETTING_SAVE_REFUSED_REASON);
  const nonstring = refusedSettingEdit(saving, 7 as never);
  if (nonstring.kind !== "refused") throw new Error("expected refused");
  assert.equal(nonstring.reason, SETTING_SAVE_REFUSED_REASON);
});

test("back to default is not offered when already at default, whatever the spelling", () => {
  assert.equal(settingResetStart(restingSettingEdit(setting({ value: "600" }))), null);
  assert.equal(
    settingResetStart(restingSettingEdit(setting({ value: " 600 ", default: "600" }))),
    null,
  );
  const bool = setting({
    type: "boolean",
    min: null,
    max: null,
    unit: null,
    default: "true",
    value: " TRUE ",
    isSet: true,
  });
  assert.equal(settingDiffersFromDefault(bool), false);
  assert.equal(settingResetStart(restingSettingEdit(bool)), null);
  assert.equal(
    settingResetStart(restingSettingEdit(setting({ value: null, isSet: false }))),
    null,
  );
  assert.equal(
    settingResetStart(restingSettingEdit(setting({ value: "900", editable: false }))),
    null,
  );
  const reset = settingResetStart(restingSettingEdit(setting()));
  if (!reset || reset.kind !== "saving") throw new Error("expected saving reset");
  assert.equal(reset.mode, "default");
  assert.equal(reset.value, "600");
  assert.equal(settingEditAnnouncement(reset), SETTING_DEFAULT_SAVING_WORDS);
  const atDefault = restingSettingEdit(setting({ value: "600" }));
  assert.equal(settingEditReducer(atDefault, { type: "reset" }), atDefault);
});

// Flagged: canSaveSettingEdit and settingResetStart check only setting.editable, so a file setting marked editable true can be saved or reset even though settingCanChangeHere says it cannot be changed in the app.
test("a file setting is never saved or reset from the app model", {
  skip: "Flagged: canSaveSettingEdit and settingResetStart check only setting.editable, so a file setting marked editable true can be saved or reset even though settingCanChangeHere says it cannot be changed in the app",
}, () => {
  const fileEditable = setting({
    livesIn: "file",
    editable: true,
    needsRestart: true,
  });
  assert.equal(settingCanChangeHere(fileEditable), false);
  const edit = changeSettingEdit(startSettingEdit(fileEditable), "1200");
  assert.equal(canSaveSettingEdit(edit), false);
  assert.equal(settingSaveStart(edit), null);
  assert.equal(settingResetStart(restingSettingEdit(fileEditable)), null);
});

test("a setting name the server no longer lists is not found and opens a usable list", () => {
  const host = setting({
    name: "AGNTI_HOST",
    label: "Listening address",
    group: "record",
    type: "address",
    min: null,
    max: null,
    unit: null,
    default: "127.0.0.1",
    value: null,
    isSet: false,
    livesIn: "file",
    editable: false,
    needsRestart: true,
  });
  const groups = systemView(replyOf([setting(), host]), NOW).groups;
  assert.equal(findSettingView(groups, "AGNTI_GONE"), null);
  assert.equal(findSettingView(groups, "AGNTI_GONE/../x"), null);
  assert.equal(findSettingView(groups, null), null);
  assert.equal(settingChoiceForName(groups, "AGNTI_GONE"), null);
  const initial = initialSettingChoice(groups);
  assert.equal(initial, "change");
  assert.deepEqual(
    settingGroupsToShow(groups, initial, "").flatMap((group) => group.settings.map((view) => view.name)),
    ["AGNTI_CONTEXT_WORDS"],
  );
  assert.equal(settingRowLines(host).note, SETTING_FILE_RESTART_NOTE);
  assert.equal(settingRowLines(setting({ ...host, needsRestart: false })).note, SETTING_FILE_NOTE);
  assert.equal(settingRowHeading(host).variableName, "AGNTI_HOST");
});

test("search ignores blank queries, treats regex characters as plain text and works inside the chosen choice", () => {
  const timeout = setting({
    name: "AGNTI_MODEL_TIMEOUT_MS",
    label: "Answer time limit",
    group: "chat",
    what: "How long a chat answer may take (ms) before it is stopped.",
    unit: "ms",
    min: 1000,
    max: 300000,
    default: "60000",
    value: "60000",
    isSet: true,
  });
  const host = setting({
    name: "AGNTI_HOST",
    label: "Listening address",
    group: "record",
    type: "address",
    min: null,
    max: null,
    unit: null,
    default: "127.0.0.1",
    value: null,
    isSet: false,
    livesIn: "file",
    editable: false,
    needsRestart: true,
    what: "The network address the server listens on.",
  });
  const groups = systemView(replyOf([timeout, host]), NOW).groups;
  assert.equal(filterSystemGroups(groups, ""), groups);
  assert.equal(filterSystemGroups(groups, " \t\n "), groups);
  assert.deepEqual(settingGroupsToShow(groups, "all", ".*"), []);
  assert.deepEqual(
    settingGroupsToShow(groups, "all", "answer (ms)").flatMap((group) =>
      group.settings.map((view) => view.name)
    ),
    ["AGNTI_MODEL_TIMEOUT_MS"],
  );
  assert.deepEqual(settingGroupsToShow(groups, "change", "listens"), []);
  assert.deepEqual(
    settingGroupsToShow(groups, "all", "listens").flatMap((group) =>
      group.settings.map((view) => view.name)
    ),
    ["AGNTI_HOST"],
  );
  assert.deepEqual(settingGroupsToShow(groups, "all", "x".repeat(10_000)), []);
  assert.equal(settingDraftTimeWords(timeout, "90000"), "90,000 milliseconds (1 minute 30 seconds)");
  assert.equal(settingDraftTimeWords(timeout, "soon"), "");
});

test("dates show calendar days through midnight, a clock-change night and a far future day", () => {
  const at = (iso: string | null, now: Date = NOW) => {
    const view = systemView(replyOf([], { status: status({ lastBackup: iso }) }), now);
    return view.rows.find((row) => row.key === "last-backup");
  };
  const springNoon = new Date(2026, 2, 29, 12, 0);
  assert.equal(
    at(new Date(2026, 2, 29, 12, 0).toISOString(), springNoon)?.value,
    "today at 12:00",
  );
  assert.equal(
    at(new Date(2026, 2, 28, 23, 59).toISOString(), springNoon)?.value,
    "yesterday at 23:59",
  );
  assert.equal(
    at(new Date(2026, 11, 28, 0, 0).toISOString())?.value,
    "today at 00:00",
  );
  assert.equal(
    at(new Date(2026, 11, 27, 23, 59, 59, 999).toISOString())?.value,
    "yesterday at 23:59",
  );
  assert.equal(
    at(new Date(2099, 0, 5, 9, 0).toISOString())?.value,
    "5th January 2099 at 09:00",
  );
  for (const bad of ["not a date", "", "   ", "99999-01-01T00:00:00.000Z"]) {
    const row = at(bad);
    assert.equal(row?.value, "not known", bad);
    assert.equal(row?.tone, "unknown", bad);
  }
  const none = at(null);
  assert.equal(none?.value, "none yet");
  assert.equal(none?.tone, "attention");
  const unknownNow = at(
    new Date(2026, 9, 25, 8, 0).toISOString(),
    new Date(NaN),
  );
  assert.equal(unknownNow?.value, "25th October 2026 at 08:00");
});

test("status counts read plainly for zero and one, and a 1,500-row summary stays quick", () => {
  const zero = systemView(replyOf([], {
    status: status({
      notices: { configured: true, devices: 0 },
      workshop: { configured: true, reachable: true, running: 0 },
    }),
  }), NOW);
  const zeroRows = new Map(zero.rows.map((row) => [row.key, row.value]));
  assert.equal(zeroRows.get("notices"), "on", "sent through another app, AGNTI does not know to how many");
  assert.equal(zeroRows.get("workshop"), "on, nothing running");

  const one = systemView(replyOf([], {
    status: status({
      notices: { configured: true, devices: 1 },
      workshop: { configured: true, reachable: true, running: 1 },
    }),
  }), NOW);
  const oneRows = new Map(one.rows.map((row) => [row.key, row.value]));
  assert.equal(oneRows.get("notices"), "1 device");
  assert.equal(oneRows.get("workshop"), "on, 1 running");

  const rows = Array.from({ length: 1500 }, () => ({
    key: "record",
    label: "Record",
    value: "has a problem",
    tone: "attention" as const,
  }));
  const summary = systemSummary(rows);
  assert.equal(summary.needsLook, 1500);
  assert.equal(summary.items.length, 1500);
  assert.match(summary.sentence, /^1500 things need a look: /);
  assert.match(summary.sentence, /and 1497 more\.$/);
  assert.equal(systemSummary([]).sentence, "Everything is working.");
  assert.equal(
    systemSummary([{
      key: "record",
      label: "Record",
      value: "has a problem",
      tone: "attention",
    }]).sentence,
    "One thing needs a look: your notes have a problem.",
  );
});

// Flagged: systemView passes a negative workshop running count straight into the row as "on, -2 running" instead of treating it as no running jobs, unlike the phone device count.
test("a negative workshop count never reaches the screen as a negative number", {
  skip: "Flagged: systemView passes a negative workshop running count straight into the row as \"on, -2 running\" instead of treating it as no running jobs, unlike the phone device count",
}, () => {
  const view = systemView(replyOf([], {
    status: status({
      workshop: { configured: true, reachable: true, running: -2 },
    }),
  }), NOW);
  const row = view.rows.find((entry) => entry.key === "workshop");
  assert.doesNotMatch(row?.value ?? "", /-\d/);
});

test("worker rows trim names and kinds, hide unreadable checks and keep odd text plain", () => {
  const markup = "\u202e<b>Worker</b>";
  const view = systemView(replyOf([], {
    status: status({
      workers: [
        {
          name: "   ",
          kinds: [" research ", "", "  "],
          reachable: true,
          checkedAt: "not a date",
        },
        {
          name: markup,
          kinds: [],
          reachable: false,
          checkedAt: null,
        },
        {
          name: "  desk  ",
          kinds: ["build"],
          reachable: null,
          checkedAt: new Date(2026, 11, 28, 8, 30).toISOString(),
        },
      ],
    }),
  }), NOW);
  assert.equal(view.workers[0].name, "Unnamed worker");
  assert.deepEqual(view.workers[0].kinds, ["research"]);
  assert.equal(view.workers[0].detail, "Kinds: research");
  assert.equal(view.workers[1].name, markup);
  assert.equal(view.workers[1].value, "not reachable");
  assert.equal(view.workers[1].tone, "attention");
  assert.equal(view.workers[1].detail, "Kinds: no kinds set");
  assert.equal(view.workers[2].name, "desk");
  assert.equal(view.workers[2].value, "not checked");
  assert.equal(view.workers[2].detail, "Kinds: build. Checked today at 08:30");
  assert.equal(new Set(view.workers.map((worker) => worker.key)).size, 3);
});

test("a record problem keeps the server's reason exactly as sent", () => {
  const reason = "  /srv/record/record.sqlite is busy [marker_9]  ";
  const view = systemView(replyOf([], {
    status: status({ record: "problem", recordReason: reason }),
  }), NOW);
  const row = view.rows.find((entry) => entry.key === "record");
  assert.equal(row?.value, "has a problem");
  assert.equal(row?.tone, "attention");
  assert.equal(row?.detail, reason);
  assert.equal(view.summary.items.includes("your notes have a problem"), true);
  const ok = systemView(replyOf([], {
    status: status({ record: "ok", recordReason: reason }),
  }), NOW);
  assert.equal(ok.rows.find((entry) => entry.key === "record")?.detail, undefined);
});

test("the System surface prefers offline, falls back to plain error words and refuses malformed replies", () => {
  const base = {
    online: true,
    loading: false,
    error: null as string | null,
    reply: replyOf(),
    now: NOW,
  };
  assert.equal(systemSurface({ ...base, online: false, loading: true, error: "no" }).kind, "offline");
  const blank = systemSurface({ ...base, error: "   " });
  assert.equal(blank.kind, "error");
  if (blank.kind === "error") assert.equal(blank.reason, SYSTEM_ERROR_REASON);
  const withPath = systemSurface({ ...base, error: "  /srv/record is locked  " });
  assert.equal(withPath.kind, "error");
  if (withPath.kind === "error") assert.equal(withPath.reason, "  /srv/record is locked  ");
  const bad = systemSurface({
    ...base,
    reply: { status: {}, settings: [], parts: [] } as never,
  });
  assert.equal(bad.kind, "error");
  if (bad.kind === "error") assert.equal(bad.reason, SYSTEM_ERROR_REASON);
  assert.equal(systemSurface({ ...base, loading: true, reply: null }).kind, "loading");
  const ready = systemSurface(base);
  assert.equal(ready.kind, "ready");
  if (ready.kind === "ready") assert.equal(ready.view.rows.length, 8);
  assert.equal(
    systemAnnouncement({
      kind: "error",
      title: SYSTEM_ERROR_TITLE,
      reason: SYSTEM_ERROR_REASON,
    }),
    "",
  );
});

test("the edit reducer ignores impossible saves and resets and keeps the old setting on a bad reply", () => {
  const source = setting();
  const atDefault = restingSettingEdit(setting({ value: "600" }));
  assert.equal(settingEditReducer(atDefault, { type: "save" }), atDefault);
  assert.equal(settingEditReducer(atDefault, { type: "reset" }), atDefault);
  const invalid = changeSettingEdit(startSettingEdit(source), "99999");
  assert.equal(invalid.kind, "checking");
  assert.equal(settingEditReducer(invalid, { type: "save" }), invalid);
  assert.equal(canSaveSettingEdit(invalid), false);
  const saving = settingSaveStart(changeSettingEdit(startSettingEdit(source), "1200"));
  if (!saving || saving.kind !== "saving") throw new Error("expected saving");
  const saved = savedSettingEdit(saving, {} as never);
  assert.equal(saved.kind, "saved");
  if (saved.kind === "saved") {
    assert.equal(saved.setting.value, "900");
    assert.equal(saved.value, "900");
  }
  for (const pair of [
    [setting({ value: "600" }), false],
    [setting({ value: "900" }), true],
    [setting({ value: "900", default: null }), true],
  ] as const) {
    assert.equal(settingDiffersFromDefault(pair[0]), pair[1]);
  }
  assert.equal(settingValueWords(setting({ type: "boolean", min: null, max: null, unit: null, default: "true", value: "TRUE" })), "On");
});

test("a setting address encodes slash and percent and refuses dot-dot before sending", async () => {
  const calls: { url: string; init: RequestInit }[] = [];
  const body = setting({ name: "A B/C%2F..", value: "1200" });
  const fetchFn: FetchLike = async (url, init) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  };
  const changed = await putSetting("A B/C%2F..", "1200", fetchFn);
  assert.equal(changed.value, "1200");
  assert.equal(calls[0].url, "/api/system/settings/A%20B%2FC%252F..");
  const reset = await deleteSetting("A/B", fetchFn);
  assert.equal(reset.value, "1200");
  assert.equal(calls[1].url, "/api/system/settings/A%2FB");
  assert.equal(calls[1].init.method, "DELETE");
  let sent = 0;
  const never: FetchLike = async () => {
    sent += 1;
    return new Response("{}", { status: 200 });
  };
  await assert.rejects(putSetting("..", "1200", never), /not allowed/);
  await assert.rejects(deleteSetting(".", never), /not allowed/);
  assert.equal(sent, 0);
});
