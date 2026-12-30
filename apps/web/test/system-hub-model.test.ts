import test from "node:test";
import assert from "node:assert/strict";
import {
  SYSTEM_BACK_LABEL,
  SYSTEM_NEEDS_LIMIT,
  SYSTEM_SECTION_TITLES,
  systemHub,
  systemMoreNeedsWords,
  systemSection,
  systemSectionHref,
  systemSectionTitle,
  systemSettingsLine,
  systemWorkersLine,
} from "../src/system-hub-model.ts";
import type { SystemSection } from "../src/system-hub-model.ts";
import type {
  SetupItem,
  SetupKey,
  SetupState,
  StatusTone,
  SystemStatusRow,
  SystemView,
  SystemWorkerView,
} from "../src/system-model.ts";

type SettingRow = SystemView["groups"][number]["settings"][number];
type PartRow = SystemView["parts"][number];

const row = (key: string, label: string, value: string, tone: StatusTone, detail?: string): SystemStatusRow =>
  detail === undefined ? { key, label, value, tone } : { key, label, value, tone, detail };

const step = (key: SetupKey, title: string, state: SetupState, nextStep = ""): SetupItem => ({
  key, title, state, stateWords: "", nextStep, done: state === "done", docsHref: "/", docsLabel: "",
});

const worker = (key: string, name: string, tone: StatusTone): SystemWorkerView => ({
  key,
  name,
  kinds: [],
  kindsWords: "",
  value: tone === "attention" ? "not reachable" : "reachable",
  tone,
  checkedAt: null,
});

const view = (part: Partial<SystemView>): SystemView => ({
  rows: [],
  workers: [],
  groups: [],
  summary: { needsLook: 0, items: [], sentence: "" },
  checklist: [],
  parts: [],
  ...part,
});

test("with nothing wrong and set-up finished, the hub says so and set-up goes last", () => {
  const hub = systemHub(view({
    rows: [row("record", "Record", "sound", "good"), row("notices", "Phone notices", "off", "off")],
    checklist: [step("record", "Start the record", "done"), step("backup", "Make a backup", "done")],
  }));
  assert.equal(hub.sentence, "Everything is working.");
  assert.deepEqual(hub.needs, []);
  assert.equal(hub.moreNeeds, 0);
  assert.deepEqual(hub.doors.map((door) => door.key), ["ais", "calendars", "mail", "settings", "health", "parts", "setup", "apps"], "no door to workers that are not there");
  const byKey = Object.fromEntries(hub.doors.map((door) => [door.key, door]));
  assert.equal(byKey.health.line, "All good.");
  assert.equal(byKey.health.attention, false);
  assert.equal(byKey.setup.line, "All 2 steps done.");
  assert.equal(byKey.setup.href, "/system?show=setup");
  assert.equal(byKey.apps.title, "Other AI apps");
  assert.equal(byKey.apps.line, "Cannot be read");
  assert.equal(byKey.apps.attention, false);
  assert.equal(byKey.apps.href, "/system?show=apps");
});

test("a step that was never set up is listed once, under set-up, and set-up leads", () => {
  const hub = systemHub(view({
    rows: [row("last-backup", "Last backup", "none yet", "attention")],
    checklist: [step("record", "Start the record", "done"), step("backup", "Make a backup", "todo")],
  }));
  assert.deepEqual(hub.needs, []);
  assert.equal(hub.sentence, "Working. 1 set-up step left.");
  assert.equal(hub.doors[0].key, "setup");
  assert.equal(hub.doors[0].line, "1 of 2 done. Next: Make a backup.");
  assert.equal(hub.doors[0].attention, false);
  assert.equal(hub.doors.find((door) => door.key === "health")?.line, "All good.");
});

test("the set-up door uses the step's own next-step words, without doubling the full stop", () => {
  const hub = systemHub(view({
    checklist: [
      step("record", "The record is sound", "done"),
      step("passkey", "A passkey is added", "unknown", "Add a passkey in the account sheet."),
    ],
  }));
  assert.equal(hub.doors[0].key, "setup");
  assert.equal(hub.doors[0].line, "1 of 2 done. Next: Add a passkey in the account sheet.");
});

test("a step with no next-step words falls back to its title", () => {
  const hub = systemHub(view({
    checklist: [
      step("record", "The record is sound", "done"),
      step("backup", "A backup has been made", "todo"),
    ],
  }));
  assert.equal(hub.doors[0].line, "1 of 2 done. Next: A backup has been made.");
});

test("with only set-up left, the sentence counts the steps not done", () => {
  const one = systemHub(view({
    checklist: [
      step("record", "The record is sound", "done"),
      step("backup", "A backup has been made", "todo"),
    ],
  }));
  assert.equal(one.sentence, "Working. 1 set-up step left.");
  const two = systemHub(view({
    checklist: [
      step("record", "The record is sound", "done"),
      step("chat", "A chat model answers", "done"),
      step("backup", "A backup has been made", "todo"),
      step("passkey", "A passkey is added", "unknown"),
    ],
  }));
  assert.equal(two.sentence, "Working. 2 set-up steps left.");
});

test("a fault is listed even when its set-up step is not done: record, chat model and workshop", () => {
  const hub = systemHub(view({
    rows: [
      row("record", "Record", "a problem", "attention", "The record could not be read."),
      row("chat-model", "Chat model", "not reachable", "attention"),
      row("workshop", "Workshop", "not reachable", "attention"),
      row("last-backup", "Last backup", "none yet", "attention"),
    ],
    checklist: [
      step("record", "The record is sound", "todo"),
      step("chat", "A chat model answers", "todo"),
      step("worker", "A worker is connected", "todo"),
      step("backup", "A backup has been made", "todo"),
    ],
  }));
  assert.deepEqual(hub.needs.map((need) => need.key), ["record", "chat-model", "workshop"]);
  assert.equal(hub.needs[0].line, "The record could not be read.");
});

test("something that was working and is not is a need, with its own words and its door", () => {
  const hub = systemHub(view({
    rows: [row("chat-model", "Chat model", "not answering", "attention", "The last question had no reply.")],
    checklist: [step("chat", "Choose a chat model", "done")],
  }));
  assert.deepEqual(hub.needs, [
    { key: "chat-model", title: "Chat model", line: "The last question had no reply.", door: "health" },
  ]);
  assert.equal(hub.sentence, "1 thing needs a look.");
  const health = hub.doors.find((door) => door.key === "health");
  assert.equal(health?.line, "1 thing needs a look.");
  assert.equal(health?.attention, true);
});

test("a worker that cannot be reached is named once, not also as the workshop row", () => {
  const hub = systemHub(view({
    rows: [row("workshop", "Workshop", "not reachable", "attention")],
    workers: [worker("a", "Desk machine", "good"), worker("b", "Spare machine", "attention")],
    checklist: [step("worker", "Connect a worker", "done")],
  }));
  assert.deepEqual(hub.needs, [
    { key: "worker:b", title: "Spare machine", line: "not reachable", door: "workers" },
  ]);
  const workers = hub.doors.find((door) => door.key === "workers");
  assert.equal(workers?.line, "2 connected, 1 not reachable.");
  assert.equal(workers?.attention, true);
  assert.equal(hub.doors.find((door) => door.key === "health")?.attention, false);
});

test("a long list of needs is cut short and says how many more there are", () => {
  const rows = Array.from({ length: 6 }, (_, index) => row(`check-${index}`, `Check ${index}`, "failing", "attention"));
  const hub = systemHub(view({ rows }));
  assert.equal(hub.needs.length, SYSTEM_NEEDS_LIMIT);
  assert.equal(hub.moreNeeds, 6 - SYSTEM_NEEDS_LIMIT);
  assert.equal(hub.sentence, "6 things need a look.");
  assert.equal(systemMoreNeedsWords(1), "And 1 more, under Status.");
  assert.equal(systemMoreNeedsWords(2), "And 2 more, under Status.");
});

test("the settings door counts what is there, and the parts door says what is behind it", () => {
  const setting = (editable: boolean) => ({ editable }) as SettingRow;
  const part = (state: PartRow["state"]) => ({ state }) as PartRow;
  const hub = systemHub(view({
    groups: [
      { group: "record", title: "Record", settings: [setting(true), setting(false)] },
      { group: "chat", title: "Chat", settings: [setting(true)] },
    ] as SystemView["groups"],
    parts: [part("on"), part("on"), part("not set up")],
  }));
  assert.equal(hub.doors.find((door) => door.key === "settings")?.line, "3 settings, 2 you can change here.");
  assert.equal(hub.doors.find((door) => door.key === "parts")?.line, "What runs, and where.");
});

test("each part of System has its own page title, the overview stays System and Back says System", () => {
  assert.deepEqual({ ...SYSTEM_SECTION_TITLES }, {
    overview: "System",
    ais: "Your AIs",
    calendars: "Your calendars",
    mail: "Your mail",
    setup: "Set-up checklist",
    settings: "Settings",
    health: "Status",
    workers: "Workers",
    parts: "How this is put together",
  });
  assert.equal(SYSTEM_SECTION_TITLES.apps, "Other AI apps");
  assert.equal(SYSTEM_BACK_LABEL, "System");
  const sections: SystemSection[] = ["overview", "setup", "settings", "health", "workers", "parts", "apps"];
  for (const section of sections) {
    assert.equal(systemSectionTitle(section), SYSTEM_SECTION_TITLES[section], section);
  }
});

test("the Settings and Workers pages keep their counts in plain words on their first line", () => {
  const setting = (editable: boolean) => ({ editable }) as SettingRow;
  const viewWith = view({
    groups: [
      { group: "record", title: "Record", settings: [setting(true), setting(false)] },
      { group: "chat", title: "Chat", settings: [setting(true)] },
    ] as SystemView["groups"],
  });
  assert.equal(systemSettingsLine(viewWith), "3 settings, 2 you can change here.");
  assert.equal(systemSettingsLine(viewWith), systemHub(viewWith).doors.find((door) => door.key === "settings")?.line);

  const good = worker("a", "Worker", "good");
  const bad = worker("b", "Worker", "attention");
  assert.equal(systemWorkersLine([]), "None connected.");
  assert.equal(systemWorkersLine([good]), "1 connected.");
  assert.equal(systemWorkersLine([good, bad]), "2 connected, 1 not reachable.");
  assert.equal(
    systemWorkersLine([good, bad]),
    systemHub(view({ workers: [good, bad] })).doors.find((door) => door.key === "workers")?.line,
  );
});

test("an address names one part of System, and anything else is the overview", () => {
  const sections: SystemSection[] = ["setup", "settings", "health", "workers", "parts", "apps"];
  for (const section of sections) {
    assert.equal(systemSectionHref(section), `/system?show=${section}`);
    assert.equal(systemSection(`?show=${section}`), section);
  }
  assert.equal(systemSection("?section=apps"), "apps");
  assert.equal(systemSectionHref("overview"), "/system");
  assert.equal(systemSection(""), "overview");
  assert.equal(systemSection("?show="), "overview");
  assert.equal(systemSection("?show=nonsense"), "overview");
  assert.equal(systemSection("?item=12&show=health"), "health");
  assert.equal(systemSection(undefined as unknown as string), "overview");
});

test("the apps door shows the live state and only asks for a look when it is off for a problem", () => {
  const base = {
    on: true,
    reason: null,
    offers: "work",
    path: "/mcp",
    readsToday: 3,
    lastReadAt: null,
  };
  const on = systemHub(view({}), base).doors.find((door) => door.key === "apps");
  assert.equal(on?.line, "On · Work projects · 3 reads today");
  assert.equal(on?.attention, false);

  const switchedOff = systemHub(view({}), { ...base, on: false, reason: "switched off", readsToday: 0 });
  assert.equal(switchedOff.doors.find((door) => door.key === "apps")?.line, "Off");
  assert.equal(switchedOff.doors.find((door) => door.key === "apps")?.attention, false);

  const broken = systemHub(view({}), { ...base, on: false, reason: "no key file is set" });
  assert.equal(broken.doors.find((door) => door.key === "apps")?.line, "Off: no key file is set");
  assert.equal(broken.doors.find((door) => door.key === "apps")?.attention, true);
});
