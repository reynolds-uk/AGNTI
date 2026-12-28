import test from "node:test";
import assert from "node:assert/strict";
import {
  SETTING_ALL_LABEL,
  SETTING_CHANGE_LABEL,
  SETTING_CHANGED_NOTE,
  SETTING_CHOICE_ALL,
  SETTING_CHOICE_CHANGE,
  SETTING_DEFAULT_NOTE,
  SETTING_FILE_RESTART_NOTE,
  findSettingView,
  settingCanChangeHere,
  settingChoiceCounts,
  settingChoiceFor,
  settingChoiceForName,
  settingChoiceOptions,
  settingGroupsForChoice,
  settingGroupsToShow,
  settingRowHeading,
  settingRowLines,
  initialSettingChoice,
} from "../src/system-settings-model.ts";
import { SETTING_FILE_NOTE, systemView } from "../src/system-model.ts";
import type { Setting, SystemReply, SystemStatus } from "../src/system-model.ts";

const NOW = new Date("2026-12-20T10:00:00.000Z");

function status(overrides: Partial<SystemStatus> = {}): SystemStatus {
  return {
    version: "2026.12.24",
    schema: 9,
    record: "ok",
    recordReason: null,
    chatModel: { name: "local-model", reachable: true },
    workshop: { configured: true, reachable: true, running: 1 },
    notices: { configured: true, devices: 2 },
    lastBackup: null,
    factory: { configured: true },
    workers: [],
    startedAt: "2026-12-20T08:00:00.000Z",
    ...overrides,
  };
}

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

function groupsOf(settings: Setting[]) {
  const reply: SystemReply = { status: status(), settings, parts: [] };
  return systemView(reply, NOW).groups;
}

test("a setting title uses its label and falls back to its variable name without one", () => {
  const labelled = setting({ name: "AGNTI_MODEL_TIMEOUT_MS", label: "Answer time limit" });
  assert.deepEqual(settingRowHeading(labelled), {
    title: "Answer time limit",
    variableName: "AGNTI_MODEL_TIMEOUT_MS",
  });

  for (const label of [undefined, null, "", "   "]) {
    const plain = setting({ name: "AGNTI_HOST", label });
    assert.deepEqual(settingRowHeading(plain), {
      title: "AGNTI_HOST",
      variableName: null,
    });
  }

  const same = setting({ name: "AGNTI_PORT", label: "AGNTI_PORT" });
  assert.deepEqual(settingRowHeading(same), {
    title: "AGNTI_PORT",
    variableName: null,
  });
});

test("a file setting has one quiet line with the restart words only when needed", () => {
  const restarting = setting({
    name: "AGNTI_HOST",
    livesIn: "file",
    editable: false,
    needsRestart: true,
  });
  assert.deepEqual(settingRowLines(restarting), {
    note: "Set in the configuration file. Restart to apply.",
    changedFromDefault: false,
  });
  assert.equal(settingRowLines(restarting).note, SETTING_FILE_RESTART_NOTE);

  const immediate = setting({
    name: "AGNTI_HOST",
    livesIn: "file",
    editable: false,
    needsRestart: false,
  });
  assert.deepEqual(settingRowLines(immediate), {
    note: SETTING_FILE_NOTE,
    changedFromDefault: false,
  });
  assert.equal(settingRowLines(immediate).note, "Set in the configuration file.");
  assert.doesNotMatch(String(settingRowLines(immediate).note), /restart/i);
});

test("an app setting says it is the default or names the default it differs from", () => {
  const changed = setting({ value: "900", default: "600", isSet: true });
  assert.deepEqual(settingRowLines(changed), {
    note: "Changed from the default (600 words).",
    changedFromDefault: true,
  });
  assert.equal(
    settingRowLines(changed).note,
    `${SETTING_CHANGED_NOTE} (600 words).`,
  );

  const same = setting({ value: "600", default: "600", isSet: true });
  assert.deepEqual(settingRowLines(same), {
    note: SETTING_DEFAULT_NOTE,
    changedFromDefault: false,
  });
  assert.equal(settingRowLines(same).note, "The default.");

  const unset = setting({ value: null, default: "600", isSet: false });
  assert.deepEqual(settingRowLines(unset), {
    note: SETTING_DEFAULT_NOTE,
    changedFromDefault: false,
  });

  const secret = setting({
    name: "AGNTI_MODEL_KEY_FILE",
    secret: true,
    value: null,
    default: "600",
    isSet: true,
  });
  assert.deepEqual(settingRowLines(secret), {
    note: "Changed from the default (600 words).",
    changedFromDefault: true,
  });

  for (const lines of [settingRowLines(changed), settingRowLines(same), settingRowLines(unset)]) {
    assert.doesNotMatch(String(lines.note ?? ""), /changed\s+here/i);
    assert.ok(lines.note !== null && lines.note.trim().length > 0);
  }
});

test("only an editable app setting can be changed here", () => {
  assert.equal(settingCanChangeHere(setting()), true);
  assert.equal(settingCanChangeHere(setting({ editable: false })), false);
  assert.equal(settingCanChangeHere(setting({ livesIn: "file", editable: false })), false);
  assert.equal(settingCanChangeHere(setting({ livesIn: "file", editable: true })), false);
});

test("the change-here choice starts on when anything can be changed and all otherwise", () => {
  const mixed = groupsOf([
    setting({ name: "AGNTI_CONTEXT_WORDS", group: "chat" }),
    setting({ name: "AGNTI_HOST", group: "record", livesIn: "file", editable: false }),
  ]);
  assert.equal(initialSettingChoice(mixed), SETTING_CHOICE_CHANGE);
  assert.equal(initialSettingChoice(mixed), "change");

  const none = groupsOf([
    setting({ name: "AGNTI_HOST", group: "record", livesIn: "file", editable: false }),
    setting({ name: "AGNTI_PORT", group: "record", livesIn: "file", editable: false }),
  ]);
  assert.equal(initialSettingChoice(none), SETTING_CHOICE_ALL);
  assert.equal(initialSettingChoice(none), "all");

  const locked = groupsOf([setting({ editable: false })]);
  assert.equal(initialSettingChoice(locked), "all");
});

test("each choice shows its count and the control labels carry them", () => {
  const groups = groupsOf([
    setting({ name: "AGNTI_CONTEXT_WORDS", group: "chat" }),
    setting({ name: "AGNTI_JOB_TIME_LIMIT_S", group: "jobs" }),
    setting({ name: "AGNTI_HOST", group: "record", livesIn: "file", editable: false }),
    setting({ name: "AGNTI_PORT", group: "record", livesIn: "file", editable: false }),
  ]);
  assert.deepEqual(settingChoiceCounts(groups), { change: 2, all: 4 });
  assert.deepEqual(settingChoiceOptions(groups), [
    { value: "change", label: "Change here (2)" },
    { value: "all", label: "All (4)" },
  ]);
  assert.match(settingChoiceOptions(groups)[0].label, new RegExp(SETTING_CHANGE_LABEL));
  assert.match(settingChoiceOptions(groups)[1].label, new RegExp(SETTING_ALL_LABEL));
});

test("change here shows only editable app settings and leaves out groups with none", () => {
  const groups = groupsOf([
    setting({ name: "AGNTI_HOST", group: "record", livesIn: "file", editable: false }),
    setting({ name: "AGNTI_PORT", group: "record", livesIn: "file", editable: false }),
    setting({ name: "AGNTI_CONTEXT_WORDS", group: "chat" }),
    setting({ name: "AGNTI_MODEL_MAX_TOKENS", group: "chat", value: "800", default: "800" }),
    setting({ name: "AGNTI_JOB_TIME_LIMIT_S", group: "jobs" }),
  ]);

  const change = settingGroupsForChoice(groups, "change");
  assert.deepEqual(change.map((group) => group.group), ["chat", "jobs"]);
  assert.deepEqual(change[0].settings.map((view) => view.name), [
    "AGNTI_CONTEXT_WORDS",
    "AGNTI_MODEL_MAX_TOKENS",
  ]);
  assert.deepEqual(change[1].settings.map((view) => view.name), ["AGNTI_JOB_TIME_LIMIT_S"]);

  const all = settingGroupsForChoice(groups, "all");
  assert.deepEqual(all.map((group) => group.group), ["record", "chat", "jobs"]);
  assert.equal(all[0].settings.length, 2);
  assert.equal(all[1].settings.length, 2);
});

test("a named setting needs Change here when it can be changed in the app and All otherwise", () => {
  const groups = groupsOf([
    setting({ name: "AGNTI_CONTEXT_WORDS", group: "chat" }),
    setting({ name: "AGNTI_HOST", group: "record", livesIn: "file", editable: false }),
    setting({ name: "AGNTI_LOCKED", group: "other", editable: false }),
  ]);
  assert.equal(settingChoiceForName(groups, "AGNTI_CONTEXT_WORDS"), "change");
  assert.equal(settingChoiceForName(groups, "AGNTI_HOST"), "all");
  assert.equal(settingChoiceForName(groups, "AGNTI_LOCKED"), "all");
  assert.equal(settingChoiceFor(groups, "AGNTI_HOST"), "all");
  assert.equal(settingChoiceForName(groups, "AGNTI_MISSING"), null);
  assert.equal(settingChoiceForName(groups, null), null);
  assert.equal(settingChoiceForName(groups, ""), null);
  assert.equal(findSettingView(groups, "AGNTI_HOST")?.name, "AGNTI_HOST");
  assert.equal(findSettingView(groups, "AGNTI_MISSING"), null);

  for (const name of ["AGNTI_CONTEXT_WORDS", "AGNTI_HOST", "AGNTI_LOCKED"]) {
    const choice = settingChoiceForName(groups, name);
    assert.ok(choice !== null);
    const shown = settingGroupsForChoice(groups, choice);
    const names = shown.flatMap((group) => group.settings.map((view) => view.name));
    assert.ok(names.includes(name), `${choice} holds ${name}`);
  }
});

test("search works inside the chosen choice and matches labels, names and descriptions", () => {
  const groups = groupsOf([
    setting({
      name: "AGNTI_MODEL_TIMEOUT_MS",
      label: "Answer time limit",
      group: "chat",
      what: "How long a chat answer may take before it is stopped.",
    }),
    setting({
      name: "AGNTI_PORT",
      label: "Port",
      group: "record",
      livesIn: "file",
      editable: false,
      what: "The network port number the server listens on.",
    }),
  ]);

  assert.deepEqual(settingGroupsToShow(groups, "change", "port"), []);
  const portInAll = settingGroupsToShow(groups, "all", "port");
  assert.deepEqual(portInAll.map((group) => group.group), ["record"]);
  assert.deepEqual(portInAll[0].settings.map((view) => view.name), ["AGNTI_PORT"]);

  const byLabel = settingGroupsToShow(groups, "change", "answer time");
  assert.deepEqual(byLabel.map((group) => group.group), ["chat"]);
  assert.deepEqual(byLabel[0].settings.map((view) => view.name), ["AGNTI_MODEL_TIMEOUT_MS"]);

  const byName = settingGroupsToShow(groups, "change", "AGNTI_MODEL_TIMEOUT_MS");
  assert.deepEqual(byName[0].settings.map((view) => view.name), ["AGNTI_MODEL_TIMEOUT_MS"]);

  assert.deepEqual(settingGroupsToShow(groups, "all", "nothing matches here"), []);
});
