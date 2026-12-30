import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { systemChecklist } from "../src/system-model.ts";
import { modelServerAddress } from "../src/system-checklist-model.ts";
import type { Setting, SystemStatus } from "../src/system-model.ts";

const DONE_FACTS = { hasAddedNotes: true, hasPasskey: true };
const BACKUP_TIME = "2026-12-24T04:15:00.000Z";

function status(overrides: Partial<SystemStatus> = {}): SystemStatus {
  return {
    version: "2026.12.24",
    schema: 9,
    record: "ok",
    recordReason: null,
    chatModel: { name: "local-model", reachable: true },
    workshop: { configured: true, reachable: true, running: 2 },
    notices: { configured: true, devices: 2 },
    lastBackup: BACKUP_TIME,
    factory: { configured: true },
    workers: [],
    startedAt: "2026-12-24T08:00:00.000Z",
    ...overrides,
  };
}

test("a done step has no second line, keeps its docs link and says done once", () => {
  const items = systemChecklist(status(), DONE_FACTS);
  for (const item of items) {
    assert.equal(item.done, true, item.key);
    assert.equal(item.state, "done", item.key);
    assert.equal(item.stateWords, "Done", item.key);
    assert.equal(item.nextStep, "", item.key);
    assert.match(item.docsHref, /^https:\/\/agnti\.ai\/docs\/[a-z-]+$/, item.key);
    assert.ok(item.docsLabel.trim().length > 0, item.key);
    const doneWords = `${item.title} ${item.stateWords} ${item.nextStep}`.match(/\bdone\b/gi) ?? [];
    assert.equal(doneWords.length, 1, item.key);
  }

  const source = readFileSync(new URL("../src/system.tsx", import.meta.url), "utf8");
  assert.match(source, /\{!item\.done && \([\s\S]*?\{item\.nextStep\}[\s\S]*?\)\}/);
});

test("with one step open it comes first and the done steps keep today's order", () => {
  const items = systemChecklist(status({
    notices: { configured: false, devices: 0 },
  }), DONE_FACTS);
  assert.deepEqual(items.map((item) => item.key), [
    "notices", "record", "chat", "backup", "passkey", "worker",
  ]);
  assert.equal(items[0].state, "todo");
  assert.equal(items[0].nextStep, "On your phone, open System, then Status, and press Turn on notices.");
  assert.deepEqual(items.slice(1).map((item) => item.state), ["done", "done", "done", "done", "done"]);
});

test("with two steps open they come first in today's order and done steps follow", () => {
  const items = systemChecklist(status({
    chatModel: { name: "local-model", reachable: false },
    lastBackup: null,
  }), DONE_FACTS);
  assert.deepEqual(items.map((item) => item.key), [
    "chat", "backup", "record", "notices", "passkey", "worker",
  ]);
  assert.deepEqual(items.slice(0, 2).map((item) => item.state), ["todo", "todo"]);
  assert.equal(items[0].nextStep, "Start the model server on this machine and check that it answers. AGNTI looks for it at the Chat model address in Settings.");
  assert.equal(items[1].nextStep, "Keep a backup on another disk.");
  assert.deepEqual(items.slice(2).map((item) => item.state), ["done", "done", "done", "done"]);
});

test("with an unknown step it counts as not done and keeps its line", () => {
  const items = systemChecklist(status({
    notices: { configured: false, devices: 0 },
  }), { hasAddedNotes: true });
  assert.deepEqual(items.map((item) => item.key), [
    "notices", "passkey", "record", "chat", "backup", "worker",
  ]);
  assert.equal(items[1].state, "unknown");
  assert.equal(items[1].nextStep, "Set it up in Account, under This device.");
});

test("with every step done the order is today's", () => {
  const items = systemChecklist(status(), DONE_FACTS);
  assert.deepEqual(items.map((item) => item.key), [
    "record", "chat", "backup", "notices", "passkey", "worker",
  ]);
  assert.deepEqual(items.map((item) => item.title), [
    "Your notes are in order",
    "An AI answers in Chat",
    "A backup of your own",
    "Your phone can get notices",
    "Face ID or Touch ID signs you in",
    "Jobs can run on another computer",
  ]);
});

function address(overrides: Partial<Setting> = {}): Setting {
  return {
    name: "AGNTI_MODEL_URL",
    group: "chat",
    what: "The web address of the chat model on this machine.",
    type: "address",
    choices: null,
    min: null,
    max: null,
    unit: null,
    default: "http://127.0.0.1:11434",
    value: null,
    isSet: false,
    secret: false,
    livesIn: "file",
    editable: false,
    needsRestart: true,
    ...overrides,
  };
}

test("with no model named the chat step asks who answers, and with one that is silent it says where AGNTI looks", () => {
  const step = (settings?: Setting[]) => systemChecklist(status({
    chatModel: { name: "local-model", reachable: false },
  }), DONE_FACTS, settings)[0];
  assert.equal(systemChecklist(status({ chatModel: { name: null, reachable: null } }), DONE_FACTS, [address()])[0].nextStep, "Choose who answers, under Your AIs.");
  const need = "Start the model server on this machine and check that it answers.";
  assert.equal(step([address()]).key, "chat");
  assert.equal(step([address()]).nextStep, `${need} AGNTI looks for it at http://127.0.0.1:11434.`);
  assert.equal(
    step([address({ isSet: true, value: "http://localhost:8080/" })]).nextStep,
    `${need} AGNTI looks for it at http://localhost:8080.`,
  );
  assert.equal(step().nextStep, `${need} AGNTI looks for it at the Chat model address in Settings.`);
});

test("a model address that names a user or a password is never shown in the chat step", () => {
  const who = ["person", "made-up-word"].join(":");
  for (const value of [
    `http://${who}@127.0.0.1:11434`,
    `http://${who}/x@127.0.0.1:11434`,
    "http://person@127.0.0.1:11434",
    "not an address",
    "https://127.0.0.1:11434",
  ]) {
    assert.equal(modelServerAddress([address({ isSet: true, value })]), null, value);
  }
  assert.equal(modelServerAddress([address({ secret: true })]), null);
  assert.equal(modelServerAddress([]), null);
  assert.equal(modelServerAddress(null), null);
});
