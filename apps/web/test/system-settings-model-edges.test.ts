import test from "node:test";
import assert from "node:assert/strict";
import {
  SETTING_DEFAULT_NOTE,
  checkSettingValue,
  filterSystemGroups,
  findSettingView,
  initialSettingChoice,
  settingCanChangeHere,
  settingChoiceCounts,
  settingChoiceForName,
  settingChoiceOptions,
  settingDefaultWords,
  settingDiffersFromDefault,
  settingFileHelp,
  settingGroupsForChoice,
  settingGroupsToShow,
  settingRangeWords,
  settingRowHeading,
  settingRowLines,
  settingTitle,
  settingValueWords,
} from "../src/system-settings-model.ts";
import { SYSTEM_EMPTY_SEARCH, systemView } from "../src/system-model.ts";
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

function fileSetting(overrides: Partial<Setting> = {}): Setting {
  return setting({
    livesIn: "file",
    editable: false,
    needsRestart: true,
    value: null,
    isSet: false,
    ...overrides,
  });
}

test("no settings at all gives no groups and zero counts on both choices", () => {
  const groups = groupsOf([]);
  assert.deepEqual(groups, []);
  assert.deepEqual(settingChoiceCounts(groups), { change: 0, all: 0 });
  assert.deepEqual(settingChoiceOptions(groups), [
    { value: "change", label: "Change here (0)" },
    { value: "all", label: "All (0)" },
  ]);
  assert.equal(initialSettingChoice(groups), "all");
  assert.deepEqual(settingGroupsForChoice(groups, "change"), []);
  assert.deepEqual(settingGroupsForChoice(groups, "all"), []);
  assert.deepEqual(settingGroupsToShow(groups, "all", "anything"), []);
  assert.deepEqual(filterSystemGroups(groups, ""), []);
  assert.equal(findSettingView(groups, "AGNTI_HOST"), null);
  assert.equal(settingChoiceForName(groups, "AGNTI_HOST"), null);
  assert.equal(SYSTEM_EMPTY_SEARCH, "No settings match that search.");
});

test("every setting in the configuration file and none in the app starts on All", () => {
  const groups = groupsOf([
    fileSetting({ name: "AGNTI_HOST", group: "record", label: "Listening address" }),
    fileSetting({ name: "AGNTI_PORT", group: "record", label: "Port" }),
    fileSetting({ name: "AGNTI_MODEL_URL", group: "chat", label: "Chat model address", editable: true }),
  ]);
  assert.equal(settingCanChangeHere(groups[0].settings[0].setting), false);
  assert.equal(settingCanChangeHere(groups[1].settings[0].setting), false);
  assert.deepEqual(settingChoiceCounts(groups), { change: 0, all: 3 });
  assert.deepEqual(settingChoiceOptions(groups), [
    { value: "change", label: "Change here (0)" },
    { value: "all", label: "All (3)" },
  ]);
  assert.equal(initialSettingChoice(groups), "all");
  assert.deepEqual(settingGroupsForChoice(groups, "change"), []);
  assert.deepEqual(settingGroupsForChoice(groups, "all").map((group) => group.group), ["record", "chat"]);
});

test("one group with one setting shows one group, one setting and matching counts", () => {
  const groups = groupsOf([
    setting({ name: "AGNTI_MODEL_TIMEOUT_MS", label: "Answer time limit", group: "chat" }),
  ]);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].group, "chat");
  assert.equal(groups[0].title, "Chat");
  assert.deepEqual(groups[0].settings.map((view) => view.name), ["AGNTI_MODEL_TIMEOUT_MS"]);
  assert.deepEqual(settingChoiceCounts(groups), { change: 1, all: 1 });
  assert.deepEqual(settingChoiceOptions(groups), [
    { value: "change", label: "Change here (1)" },
    { value: "all", label: "All (1)" },
  ]);
  assert.equal(initialSettingChoice(groups), "change");
  assert.deepEqual(settingGroupsForChoice(groups, "change"), groups);
  assert.deepEqual(settingGroupsForChoice(groups, "all"), groups);
});

test("a setting with no plain name uses its variable name once as the title", () => {
  for (const label of [undefined, null, "", "   "]) {
    const plain = setting({ name: "AGNTI_HOST", label });
    assert.equal(settingTitle(plain), "AGNTI_HOST");
    const heading = settingRowHeading(plain);
    assert.deepEqual(heading, { title: "AGNTI_HOST", variableName: null });
    assert.equal(
      Object.values(heading).filter((value) => value === "AGNTI_HOST").length,
      1,
    );
  }
  const named = settingRowHeading(setting({ name: "AGNTI_PORT", label: "  Port  " }));
  assert.deepEqual(named, { title: "Port", variableName: "AGNTI_PORT" });
  const repeated = settingRowHeading(setting({ name: "AGNTI_PORT", label: "AGNTI_PORT" }));
  assert.deepEqual(repeated, { title: "AGNTI_PORT", variableName: null });
});

test("a secret that is set says it is kept and never shows a value", () => {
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
  const lines = settingRowLines(set);
  assert.deepEqual(lines, {
    note: "Changed from the default (Empty).",
    changedFromDefault: true,
  });
  const help = settingFileHelp(set);
  assert.equal(help.line, "AGNTI_MODEL_KEY_PATH=");
  assert.match(help.sentence, /Type the value yourself/);
});

test("a secret that is not set says it is not set and stays on the default line", () => {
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
  assert.doesNotMatch(settingValueWords(unset), /: set$/);
  assert.deepEqual(settingRowLines(unset), {
    note: SETTING_DEFAULT_NOTE,
    changedFromDefault: false,
  });
});

test("a value equal to its default is unchanged and says so", () => {
  const same = setting({ value: "600", default: "600", isSet: true });
  assert.equal(settingDiffersFromDefault(same), false);
  assert.deepEqual(settingRowLines(same), {
    note: SETTING_DEFAULT_NOTE,
    changedFromDefault: false,
  });
  const unset = setting({ value: null, default: "600", isSet: false });
  assert.equal(settingDiffersFromDefault(unset), false);
  assert.equal(settingRowLines(unset).note, SETTING_DEFAULT_NOTE);
});

test("a number and a switch ignore spaces and letter case against their default", () => {
  const paddedNumber = setting({ value: " 600 ", default: "600", isSet: true });
  assert.equal(settingDiffersFromDefault(paddedNumber), false);
  assert.equal(settingRowLines(paddedNumber).note, SETTING_DEFAULT_NOTE);

  const casedSwitch = setting({
    type: "boolean",
    min: null,
    max: null,
    unit: null,
    default: "true",
    value: "TRUE",
    isSet: true,
  });
  assert.equal(settingDiffersFromDefault(casedSwitch), false);
  assert.equal(settingRowLines(casedSwitch).note, SETTING_DEFAULT_NOTE);

  const spacedSwitch = setting({
    type: "boolean",
    min: null,
    max: null,
    unit: null,
    default: "true",
    value: "  On  ",
    isSet: true,
  });
  assert.equal(settingDiffersFromDefault(spacedSwitch), false);
  assert.equal(settingRowLines(spacedSwitch).note, SETTING_DEFAULT_NOTE);
});

test("a text that differs from its default only by spaces or letter case is changed", () => {
  const cased = setting({
    type: "text",
    min: null,
    max: null,
    unit: null,
    default: "Alpha",
    value: "alpha",
    isSet: true,
  });
  assert.equal(settingDiffersFromDefault(cased), true);
  assert.deepEqual(settingRowLines(cased), {
    note: "Changed from the default (Alpha).",
    changedFromDefault: true,
  });

  const padded = setting({
    type: "text",
    min: null,
    max: null,
    unit: null,
    default: "Alpha",
    value: " Alpha ",
    isSet: true,
  });
  assert.equal(settingDiffersFromDefault(padded), true);
  assert.equal(settingRowLines(padded).note, "Changed from the default (Alpha).");
  assert.equal(settingDefaultWords(padded), "Alpha");
});

test("a number at each end of its range is accepted and just outside is refused", () => {
  const item = setting({ min: 100, max: 3000, unit: "words" });
  assert.deepEqual(checkSettingValue(item, "100"), { ok: true, value: "100" });
  assert.deepEqual(checkSettingValue(item, "3000"), { ok: true, value: "3000" });
  assert.deepEqual(checkSettingValue(item, " 3000 "), { ok: true, value: "3000" });
  const low = checkSettingValue(item, "99");
  assert.equal(low.ok, false);
  if (!low.ok) assert.match(low.reason, /100.*3000/);
  const high = checkSettingValue(item, "3001");
  assert.equal(high.ok, false);
  if (!high.ok) assert.match(high.reason, /100.*3000/);
  assert.equal(settingRangeWords(item), "A number from 100 to 3,000, in words");
});

test("the two-part control counts only editable app settings under Change here", () => {
  const groups = groupsOf([
    fileSetting({ name: "AGNTI_HOST", group: "record" }),
    setting({ name: "AGNTI_CONTEXT_WORDS", group: "chat" }),
    setting({ name: "AGNTI_LOCKED_APP", group: "sign-in", editable: false }),
    fileSetting({ name: "AGNTI_FILE_EDITABLE", group: "jobs", editable: true }),
    setting({ name: "AGNTI_RELEASE", group: "other", type: "text", min: null, max: null, unit: null }),
  ]);
  assert.deepEqual(settingChoiceCounts(groups), { change: 2, all: 5 });
  assert.deepEqual(settingChoiceOptions(groups), [
    { value: "change", label: "Change here (2)" },
    { value: "all", label: "All (5)" },
  ]);
  assert.equal(initialSettingChoice(groups), "change");
  assert.equal(initialSettingChoice(groupsOf([setting({ editable: false })])), "all");
  assert.deepEqual(
    settingGroupsForChoice(groups, "change").map((group) => group.group),
    ["chat", "other"],
  );
  assert.deepEqual(
    settingGroupsForChoice(groups, "all").map((group) => group.group),
    ["record", "chat", "jobs", "sign-in", "other"],
  );
});

test("search matches a setting's plain name", () => {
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
  const found = settingGroupsToShow(groups, "all", "answer time");
  assert.deepEqual(found.map((group) => group.group), ["chat"]);
  assert.deepEqual(found[0].settings.map((view) => view.name), ["AGNTI_MODEL_TIMEOUT_MS"]);
});

test("search matches a setting's variable name and respects the chosen choice", () => {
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
  const byName = settingGroupsToShow(groups, "all", "AGNTI_PORT");
  assert.deepEqual(byName.map((group) => group.group), ["record"]);
  assert.deepEqual(byName[0].settings.map((view) => view.name), ["AGNTI_PORT"]);
  assert.deepEqual(settingGroupsToShow(groups, "change", "AGNTI_PORT"), []);
  assert.equal(findSettingView(groups, "AGNTI_PORT")?.name, "AGNTI_PORT");
});

test("search matches part of a word and gives nothing when nothing matches", () => {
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
  const partialLabel = settingGroupsToShow(groups, "all", "nswer");
  assert.deepEqual(partialLabel[0].settings.map((view) => view.name), ["AGNTI_MODEL_TIMEOUT_MS"]);
  const partialWhat = settingGroupsToShow(groups, "all", "oppe");
  assert.deepEqual(partialWhat[0].settings.map((view) => view.name), ["AGNTI_MODEL_TIMEOUT_MS"]);
  assert.deepEqual(settingGroupsToShow(groups, "all", "zzzznothing"), []);
  assert.deepEqual(filterSystemGroups(groups, "no such setting"), []);
});

test("search ignores spaces around the words and the case of the letters", () => {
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
  const padded = settingGroupsToShow(groups, "all", "   ANSWER TIME   ");
  assert.deepEqual(padded.map((group) => group.group), ["chat"]);
  assert.deepEqual(padded[0].settings.map((view) => view.name), ["AGNTI_MODEL_TIMEOUT_MS"]);

  const shoutedName = settingGroupsToShow(groups, "all", "  agnti_port  ");
  assert.deepEqual(shoutedName.map((group) => group.group), ["record"]);
  assert.deepEqual(shoutedName[0].settings.map((view) => view.name), ["AGNTI_PORT"]);

  const twoTerms = settingGroupsToShow(groups, "all", "  PORT   listens  ");
  assert.deepEqual(twoTerms.map((group) => group.group), ["record"]);
  assert.deepEqual(twoTerms[0].settings.map((view) => view.name), ["AGNTI_PORT"]);
});
