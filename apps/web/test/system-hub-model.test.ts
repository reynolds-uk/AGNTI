import test from "node:test";
import assert from "node:assert/strict";
import {
  SYSTEM_NEEDS_LIMIT,
  systemHub,
  systemMoreNeedsWords,
  systemSection,
  systemSectionHref,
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

const step = (key: SetupKey, title: string, state: SetupState): SetupItem => ({
  key, title, state, stateWords: "", nextStep: "", done: state === "done", docsHref: "/", docsLabel: "",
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
  assert.deepEqual(hub.doors.map((door) => door.key), ["settings", "health", "workers", "parts", "setup"]);
  const byKey = Object.fromEntries(hub.doors.map((door) => [door.key, door]));
  assert.equal(byKey.health.line, "All good.");
  assert.equal(byKey.health.attention, false);
  assert.equal(byKey.setup.line, "All 2 steps done.");
  assert.equal(byKey.workers.line, "None connected.");
  assert.equal(byKey.setup.href, "/system?show=setup");
});

test("a step that was never set up is listed once, under set-up, and set-up leads", () => {
  const hub = systemHub(view({
    rows: [row("last-backup", "Last backup", "none yet", "attention")],
    checklist: [step("record", "Start the record", "done"), step("backup", "Make a backup", "todo")],
  }));
  assert.deepEqual(hub.needs, []);
  assert.equal(hub.sentence, "Working. Set-up is not finished.");
  assert.equal(hub.doors[0].key, "setup");
  assert.equal(hub.doors[0].line, "1 of 2 done. Next: Make a backup.");
  assert.equal(hub.doors[0].attention, false);
  assert.equal(hub.doors.find((door) => door.key === "health")?.line, "All good.");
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

test("the settings and parts doors count what is there", () => {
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
  assert.equal(hub.doors.find((door) => door.key === "parts")?.line, "2 of 3 switched on.");
});

test("an address names one part of System, and anything else is the overview", () => {
  const sections: SystemSection[] = ["setup", "settings", "health", "workers", "parts"];
  for (const section of sections) {
    assert.equal(systemSectionHref(section), `/system?show=${section}`);
    assert.equal(systemSection(`?show=${section}`), section);
  }
  assert.equal(systemSectionHref("overview"), "/system");
  assert.equal(systemSection(""), "overview");
  assert.equal(systemSection("?show="), "overview");
  assert.equal(systemSection("?show=nonsense"), "overview");
  assert.equal(systemSection("?item=12&show=health"), "health");
  assert.equal(systemSection(undefined as unknown as string), "overview");
});
