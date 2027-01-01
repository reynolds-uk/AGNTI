// T46-05: the web model for the System screen's "How this is put together" section.
import test from "node:test";
import assert from "node:assert/strict";
import {
  SYSTEM_PARTS_TITLE,
  SYSTEM_PART_STATE_WORDS,
  partStateTone,
  partStateWords,
  partsView,
  idleTitle,
  partsInUse,
} from "../src/system-parts-model.ts";
import {
  isSystemPart,
  isSystemReply,
  systemView,
} from "../src/system-model.ts";
import type {
  PartState,
  Setting,
  SystemPart,
  SystemReply,
  SystemStatus,
} from "../src/system-model.ts";
import { getSystem } from "../src/system-api.ts";
import type { FetchLike } from "../src/system-api.ts";

function part(overrides: Partial<SystemPart> = {}): SystemPart {
  return {
    role: "Record",
    does: "Keeps the record and serves the app.",
    builtOn: "Node.js and SQLite.",
    adds: "The record's own rules.",
    state: "on",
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
    workshop: { configured: true, reachable: true, running: 0 },
    notices: { configured: true, devices: 1 },
    lastBackup: null,
    factory: { configured: false },
    workers: [],
    startedAt: "2026-12-24T08:00:00.000Z",
    ...overrides,
  };
}

function setting(overrides: Partial<Setting> = {}): Setting {
  return {
    name: "AGNTI_HOST",
    group: "record",
    what: "The network address the server listens on.",
    type: "address",
    choices: null,
    min: null,
    max: null,
    unit: null,
    default: "127.0.0.1",
    value: null,
    isSet: false,
    secret: false,
    livesIn: "file",
    editable: false,
    needsRestart: true,
    ...overrides,
  };
}

function replyOf(overrides: Partial<SystemReply> = {}): SystemReply {
  return { status: status(), settings: [setting()], parts: [part()], ...overrides };
}

test("partsView turns each part state into a tone and plain words", () => {
  assert.equal(SYSTEM_PARTS_TITLE, "How this is put together");
  const states: PartState[] = ["on", "off", "not set up", "not known"];
  assert.deepEqual(
    states.map((state) => [state, partStateWords(state), partStateTone(state)]),
    [
      ["on", "On", "good"],
      ["off", "Off", "off"],
      ["not set up", "Not set up", "off"],
      ["not known", "Not known", "unknown"],
    ],
  );
  assert.equal(SYSTEM_PART_STATE_WORDS["not set up"], "Not set up");

  const parts = states.map((state, index) => part({
    role: `Part ${index}`,
    does: `One line ${index}.`,
    builtOn: `Built on ${index}.`,
    adds: `Adds ${index}.`,
    state,
  }));
  const rows = partsView(parts);
  assert.deepEqual(
    rows.map((row) => [row.role, row.stateWords, row.tone, row.line]),
    [
      ["Part 0", "On", "good", "One line 0."],
      ["Part 1", "Off", "off", "One line 1."],
      ["Part 2", "Not set up", "off", "One line 2."],
      ["Part 3", "Not known", "unknown", "One line 3."],
    ],
  );
  assert.equal(rows[0].builtOn, "Built on 0.");
  assert.equal(rows[0].adds, "Adds 0.");
  assert.equal(new Set(rows.map((row) => row.key)).size, rows.length);
});

test("a reply with well-formed parts is accepted and malformed parts are refused", () => {
  assert.equal(isSystemPart(part()), true);
  assert.equal(isSystemReply(replyOf()), true);
  assert.equal(isSystemReply(replyOf({ parts: [] })), true);
  assert.equal(isSystemReply(replyOf({
    parts: [part({ state: "broken" as never })],
  })), false);
  assert.equal(isSystemReply(replyOf({
    parts: [part({ role: "   " })],
  })), false);
  assert.equal(isSystemReply(replyOf({
    parts: [part({ does: "" })],
  })), false);
  assert.equal(isSystemReply(replyOf({
    parts: [part({ builtOn: 7 as never })],
  })), false);
  assert.equal(isSystemReply(replyOf({
    parts: [part({ adds: null as never })],
  })), false);
  for (const parts of [undefined, null, "none", [null], [{}]]) {
    assert.equal(isSystemReply({ status: status(), settings: [setting()], parts }), false, JSON.stringify(parts));
  }
  const hostile = {};
  Object.defineProperty(hostile, "role", {
    enumerable: true,
    get() { throw new Error("boom"); },
  });
  assert.equal(isSystemPart(hostile), false);
});

test("getSystem keeps the parts and drops extra part fields", async () => {
  const calls: string[] = [];
  const fetchFn: FetchLike = async (url) => {
    calls.push(url);
    return new Response(JSON.stringify({
      status: status(),
      settings: [setting()],
      parts: [{ ...part(), extra: "ignored" }],
      extra: "ignored",
    }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  };
  const reply = await getSystem(fetchFn);
  assert.deepEqual(calls, ["/api/system"]);
  assert.deepEqual(Object.keys(reply).sort(), ["parts", "settings", "status"]);
  assert.deepEqual(Object.keys(reply.parts[0]).sort(), ["adds", "builtOn", "does", "role", "state"]);
  assert.deepEqual(reply.parts, [part()]);
});

test("the System view carries the part rows for the screen section", () => {
  const reply = replyOf({
    parts: [
      part({ state: "on" }),
      part({ role: "Workshop", state: "not set up", does: "Runs jobs.", builtOn: "Sandbox.", adds: "Leases." }),
    ],
  });
  const view = systemView(reply, new Date("2026-12-24T10:00:00.000Z"));
  assert.deepEqual(
    view.parts.map((row) => [row.role, row.stateWords, row.tone, row.line]),
    [
      ["The app and your notes", "On", "good", "Keeps the record and serves the app."],
      ["Job runner", "Not set up", "off", "Runs jobs."],
    ],
  );
});

test("the parts nobody uses here stand apart, and nothing is lost between the two", () => {
  const row = (role: string, state: "on" | "off" | "not set up" | "not known") => partsView([{ role, state, does: "It works.", builtOn: "Node", adds: "Order." }])[0]!;
  const all = [row("Record", "on"), row("Gateway", "off"), row("Link", "not set up"), row("Backups", "not known")];
  const { here, idle } = partsInUse(all);
  assert.deepEqual([here.map((p) => p.role), idle.map((p) => p.role)], [["The app and your notes", "Backups"], ["Gateway", "Link"]]);
  assert.deepEqual([idleTitle(1), idleTitle(2)], ["One part you don't use", "2 parts you don't use"]);
});
