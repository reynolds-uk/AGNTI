import test from "node:test";
import assert from "node:assert/strict";
import {
  SYSTEM_ERROR_REASON,
  SYSTEM_ERROR_TITLE,
  SYSTEM_GROUPS,
  SYSTEM_LOADING_LABEL,
  SYSTEM_NO_WORKERS,
  SYSTEM_OFFLINE_BODY,
  SYSTEM_OFFLINE_TITLE,
  SYSTEM_OFFLINE_WHY,
  SYSTEM_REFRESH_LABEL,
  SYSTEM_WORKERS_DOCS_HREF,
  filterSystemGroups,
  isSystemReply,
  settingTitle,
  systemAnnouncement,
  systemChecklist,
  systemNeedsLook,
  systemSurface,
  systemSummary,
  systemView,
} from "../src/system-model.ts";
import type {
  Setting,
  SystemReply,
  SystemStatus,
} from "../src/system-model.ts";
import { getSystem } from "../src/system-api.ts";
import type { FetchLike } from "../src/system-api.ts";
import { onSignedOut } from "../src/signed-out.ts";

const UNREADABLE = "The answer from AGNTI could not be read. Try again.";

type Call = { url: string; init: RequestInit };

function status(overrides: Partial<SystemStatus> = {}): SystemStatus {
  return {
    version: "2026.12.24",
    schema: 9,
    record: "ok",
    recordReason: null,
    chatModel: { name: "local-model", reachable: true },
    workshop: { configured: true, reachable: true, running: 2 },
    notices: { configured: true, devices: 2 },
    lastBackup: null,
    factory: { configured: true },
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
  return { status: status(), settings: [setting()], parts: [], ...overrides };
}

function replyFetch(body: unknown, code = 200): { fetchFn: FetchLike; calls: Call[] } {
  const calls: Call[] = [];
  const fetchFn: FetchLike = async (url, init) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(body), {
      status: code,
      headers: { "Content-Type": "application/json" },
    });
  };
  return { fetchFn, calls };
}

function rowNamed(view: ReturnType<typeof systemView>, key: string) {
  const row = view.rows.find((item) => item.key === key);
  if (!row) throw new Error(`missing row: ${key}`);
  return row;
}

async function outcome(promise: Promise<unknown>): Promise<string> {
  return Promise.race([
    promise.then(() => "settled", () => "rejected"),
    Promise.resolve("pending"),
  ]);
}

test("a good reply is accepted and wrong top-level shapes are refused", () => {
  assert.equal(isSystemReply(replyOf()), true);
  for (const bad of [null, undefined, [], "text", 42, true, {}, { status: status() }, { settings: [] }]) {
    assert.equal(isSystemReply(bad), false, JSON.stringify(bad));
  }
});

test("a malformed status or setting is refused without throwing", () => {
  assert.equal(isSystemReply(replyOf({ status: status({ record: "broken" as never }) })), false);
  assert.equal(isSystemReply(replyOf({ status: status({ schema: -1 }) })), false);
  assert.equal(isSystemReply(replyOf({ status: status({ schema: 1.5 }) })), false);
  assert.equal(isSystemReply(replyOf({ status: status({ version: 3 as never }) })), false);
  assert.equal(isSystemReply(replyOf({ status: status({ recordReason: 7 as never }) })), false);
  assert.equal(isSystemReply(replyOf({ status: status({ notices: { configured: true, devices: -1 } }) })), false);
  assert.equal(isSystemReply(replyOf({ status: status({ workshop: { configured: true, reachable: true, running: 1.5 } }) })), false);
  assert.equal(isSystemReply(replyOf({ settings: [setting({ group: "nope" as never })] })), false);
  assert.equal(isSystemReply(replyOf({ settings: [setting({ type: "money" as never })] })), false);
  assert.equal(isSystemReply(replyOf({ settings: [setting({ livesIn: "cloud" as never })] })), false);
  assert.equal(isSystemReply(replyOf({ settings: [setting({ choices: ["a", 2 as never] })] })), false);
  assert.equal(isSystemReply(replyOf({ settings: [setting({ min: Infinity })] })), false);
});

test("a secret setting with a value is refused and the check survives a throwing property", () => {
  assert.equal(isSystemReply(replyOf({ settings: [setting({ secret: true, isSet: true, value: null })] })), true);
  assert.equal(isSystemReply(replyOf({ settings: [setting({ secret: true, isSet: true, value: "shown" })] })), false);

  const hostile = {};
  Object.defineProperty(hostile, "status", {
    enumerable: true,
    get() { throw new Error("boom"); },
  });
  assert.equal(isSystemReply(hostile), false);
});

test("getSystem reads /api/system with credentials and returns the clean reply", async () => {
  const { fetchFn, calls } = replyFetch(replyOf());
  const reply = await getSystem(fetchFn);
  assert.deepEqual(reply, replyOf());
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "/api/system");
  assert.equal(calls[0].init.method, "GET");
  assert.equal(calls[0].init.credentials, "same-origin");
  assert.equal(calls[0].init.body, undefined);
});

test("a setting keeps the plain name the server gives it, so a screen need not show the file's own word", async () => {
  const { fetchFn } = replyFetch(replyOf({ settings: [{ ...setting(), label: "Answer time limit" }] }));
  assert.equal((await getSystem(fetchFn)).settings[0].label, "Answer time limit");
});

test("getSystem drops extra fields from the reply and each setting", async () => {
  const statusWithExtra = { ...status(), extra: "ignored" };
  const settingWithExtra = { ...setting(), extra: "ignored" };
  const partWithExtra = {
    role: "Record",
    does: "Keeps the record.",
    builtOn: "Node.js and SQLite.",
    adds: "The record's own rules.",
    state: "on",
    extra: "ignored",
  };
  const { fetchFn } = replyFetch({
    status: statusWithExtra,
    settings: [settingWithExtra],
    parts: [partWithExtra],
    extra: "ignored",
  });
  const reply = await getSystem(fetchFn);
  assert.deepEqual(Object.keys(reply).sort(), ["parts", "settings", "status"]);
  assert.deepEqual(Object.keys(reply.status).sort(), [
    "chatModel", "factory", "lastBackup", "notices", "record", "recordReason",
    "schema", "startedAt", "version", "workers", "workshop",
  ]);
  assert.deepEqual(Object.keys(reply.settings[0]).sort(), [
    "choices", "default", "editable", "group", "isSet", "livesIn", "max", "min",
    "name", "needsRestart", "secret", "type", "unit", "value", "what",
  ]);
  assert.deepEqual(Object.keys(reply.parts[0]).sort(), [
    "adds", "builtOn", "does", "role", "state",
  ]);
});

test("getSystem refuses a malformed or unreadable reply with plain words", async () => {
  await assert.rejects(getSystem(replyFetch({ status: status() }).fetchFn), { message: UNREADABLE });
  await assert.rejects(getSystem(replyFetch(null).fetchFn), { message: UNREADABLE });
  const badJson: FetchLike = async () =>
    new Response("<html>no</html>", { status: 200, headers: { "Content-Type": "text/html" } });
  await assert.rejects(getSystem(badJson), { message: UNREADABLE });
});

test("getSystem reports server errors and signs out on 401", async () => {
  let signedOutCalls = 0;
  const off = onSignedOut(() => { signedOutCalls += 1; });
  try {
    await assert.rejects(
      getSystem(replyFetch({ error: "The system route is off." }, 500).fetchFn),
      { message: "The system route is off." },
    );
    assert.equal(signedOutCalls, 0);
    await assert.rejects(
      getSystem(replyFetch({ error: "Sign in first." }, 401).fetchFn),
      { message: "Sign in first." },
    );
    assert.equal(signedOutCalls, 1);
    const plain: FetchLike = async () => new Response("not json", { status: 503 });
    await assert.rejects(getSystem(plain), { message: "AGNTI is not answering just now. Its computer may be starting. Try again in a minute." });
  } finally {
    off();
  }
});

test("getSystem propagates a failed network call and reads a pending one as pending", async () => {
  const failed: FetchLike = async () => { throw new TypeError("Failed to fetch"); };
  await assert.rejects(getSystem(failed), TypeError);
  const waiting: FetchLike = () => new Promise<Response>(() => {});
  assert.equal(await outcome(getSystem(waiting)), "pending");
});

test("getSystem keeps each worker and drops extra worker fields", async () => {
  const { fetchFn } = replyFetch({
    status: status({
      workers: [{
        name: "research-1",
        kinds: ["research"],
        reachable: true,
        checkedAt: "2026-12-24T08:00:00.000Z",
        extra: "ignored",
      } as never],
    }),
    settings: [],
    parts: [],
  });
  const reply = await getSystem(fetchFn);
  assert.deepEqual(reply.status.workers, [{
    name: "research-1",
    kinds: ["research"],
    reachable: true,
    checkedAt: "2026-12-24T08:00:00.000Z",
  }]);
});

test("a malformed worker list is refused without throwing", () => {
  for (const workers of [
    null,
    "none",
    [null],
    [{ name: "", kinds: [], reachable: true, checkedAt: null }],
    [{ name: "w", kinds: "research", reachable: true, checkedAt: null }],
    [{ name: "w", kinds: [2], reachable: true, checkedAt: null }],
    [{ name: "w", kinds: [], reachable: "yes", checkedAt: null }],
    [{ name: "w", kinds: [], reachable: true, checkedAt: 7 }],
  ]) {
    assert.equal(isSystemReply(replyOf({ status: status({ workers: workers as never }) })), false, JSON.stringify(workers));
  }
});

test("systemView lists each worker with its tone and plain words", () => {
  const now = new Date(2026, 11, 24, 10, 0);
  const view = systemView(replyOf({
    status: status({
      workers: [
        { name: "research-1", kinds: ["research"], reachable: true, checkedAt: new Date(2026, 11, 24, 9, 30).toISOString() },
        { name: "build-2", kinds: ["build"], reachable: false, checkedAt: new Date(2026, 11, 24, 9, 31).toISOString() },
        { name: "waiting-3", kinds: [], reachable: null, checkedAt: null },
      ],
    }),
  }), now);
  assert.equal(view.workers.length, 3);
  assert.equal(view.workers[0].name, "research-1");
  assert.equal(view.workers[0].value, "reachable");
  assert.equal(view.workers[0].tone, "good");
  assert.equal(view.workers[0].detail, "Kinds: research. Checked today at 09:30");
  assert.equal(view.workers[1].name, "build-2");
  assert.equal(view.workers[1].value, "not reachable");
  assert.equal(view.workers[1].tone, "attention");
  assert.equal(view.workers[2].value, "not checked");
  assert.equal(view.workers[2].tone, "unknown");
  assert.equal(view.workers[2].detail, "Kinds: no kinds set");
});

test("with no workers set the view is empty and the words name the next step", () => {
  const view = systemView(replyOf(), new Date());
  assert.deepEqual(view.workers, []);
  assert.equal(SYSTEM_NO_WORKERS, "No worker connected. Jobs cannot run yet.");
  assert.equal(SYSTEM_WORKERS_DOCS_HREF, "https://agnti.ai/docs/where-it-runs");
});

test("getSystem without a fetch function uses the global fetch each time", async () => {
  const original = globalThis.fetch;
  const calls: Call[] = [];
  try {
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(input), init: init ?? {} });
      return new Response(JSON.stringify(replyOf()), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }) as typeof fetch;
    const result = await getSystem();
    assert.deepEqual(result, replyOf());
    assert.equal(calls[0].url, "/api/system");
  } finally {
    globalThis.fetch = original;
  }
});

test("status rows name the record, chat model, workshop, notices and version", () => {
  const view = systemView(replyOf(), new Date("2026-12-24T10:00:00.000Z"));
  assert.equal(rowNamed(view, "record").value, "in order");
  assert.equal(rowNamed(view, "record").tone, "good");
  assert.equal(rowNamed(view, "chat-model").value, "local-model answering");
  assert.equal(rowNamed(view, "chat-model").tone, "good");
  assert.equal(rowNamed(view, "workshop").value, "on, 2 running");
  assert.equal(rowNamed(view, "workshop").tone, "good");
  assert.equal(rowNamed(view, "notices").value, "2 devices");
  assert.equal(rowNamed(view, "version").value, "2026.12.24");
  assert.equal(rowNamed(view, "factory").value, "on");
});

test("a missing chat model is off and an unreachable one asks for attention", () => {
  const offView = systemView(replyOf({
    status: status({ chatModel: { name: null, reachable: null } }),
  }), new Date());
  assert.equal(rowNamed(offView, "chat-model").value, "not set");
  assert.equal(rowNamed(offView, "chat-model").tone, "off");

  const down = systemView(replyOf({
    status: status({ chatModel: { name: "local-model", reachable: false } }),
  }), new Date());
  assert.equal(rowNamed(down, "chat-model").value, "not reachable");
  assert.equal(rowNamed(down, "chat-model").tone, "attention");
  assert.equal(rowNamed(down, "chat-model").detail, "local-model");

  const waiting = systemView(replyOf({
    status: status({ chatModel: { name: "local-model", reachable: null } }),
  }), new Date());
  assert.equal(rowNamed(waiting, "chat-model").value, "local-model, not checked");
  assert.equal(rowNamed(waiting, "chat-model").tone, "unknown");
});

test("the workshop row covers not set up, unreachable, idle and unchecked", () => {
  const offView = systemView(replyOf({
    status: status({ workshop: { configured: false, reachable: null, running: null } }),
  }), new Date());
  assert.equal(rowNamed(offView, "workshop").value, "not set up");
  assert.equal(rowNamed(offView, "workshop").tone, "off");

  const down = systemView(replyOf({
    status: status({ workshop: { configured: true, reachable: false, running: 0 } }),
  }), new Date());
  assert.equal(rowNamed(down, "workshop").value, "not reachable");
  assert.equal(rowNamed(down, "workshop").tone, "attention");

  const idle = systemView(replyOf({
    status: status({ workshop: { configured: true, reachable: true, running: 0 } }),
  }), new Date());
  assert.equal(rowNamed(idle, "workshop").value, "on, nothing running");

  const waiting = systemView(replyOf({
    status: status({ workshop: { configured: true, reachable: null, running: null } }),
  }), new Date());
  assert.equal(rowNamed(waiting, "workshop").value, "not checked");
  assert.equal(rowNamed(waiting, "workshop").tone, "unknown");
});

test("phone notices show the number of devices or off, with the singular kept", () => {
  const one = systemView(replyOf({
    status: status({ notices: { configured: true, devices: 1 } }),
  }), new Date());
  assert.equal(rowNamed(one, "notices").value, "1 device");
  assert.equal(rowNamed(one, "notices").tone, "good");

  const offView = systemView(replyOf({
    status: status({ notices: { configured: false, devices: 0 } }),
  }), new Date());
  assert.equal(rowNamed(offView, "notices").value, "off");
  assert.equal(rowNamed(offView, "notices").tone, "off");
});

test("dates go through dates.ts and read as yesterday at a clock time", () => {
  const now = new Date(2026, 11, 24, 10, 0);
  const backup = new Date(2026, 11, 23, 4, 15).toISOString();
  const started = new Date(2026, 11, 24, 8, 30).toISOString();
  const view = systemView(replyOf({ status: status({ lastBackup: backup, startedAt: started }) }), now);
  assert.equal(rowNamed(view, "last-backup").value, "yesterday at 04:15");
  assert.equal(rowNamed(view, "last-backup").tone, "good");
  assert.equal(rowNamed(view, "started").value, "today at 08:30");
  assert.equal(rowNamed(view, "last-backup").label, "Last backup");
});

test("a missing backup asks for a look and an unreadable date is shown plainly", () => {
  const none = systemView(replyOf({ status: status({ lastBackup: null }) }), new Date());
  assert.equal(rowNamed(none, "last-backup").value, "none yet");
  assert.equal(rowNamed(none, "last-backup").tone, "attention");

  const bad = systemView(replyOf({ status: status({ lastBackup: "not a date" }) }), new Date());
  assert.equal(rowNamed(bad, "last-backup").value, "not known");
  assert.equal(rowNamed(bad, "last-backup").tone, "unknown");
});

test("the summary sentence says everything is working when no row needs a look", () => {
  const view = systemView(replyOf({
    status: status({
      lastBackup: new Date(2026, 11, 24, 4, 15).toISOString(),
    }),
  }), new Date(2026, 11, 24, 10, 0));
  assert.equal(view.summary.needsLook, 0);
  assert.equal(view.summary.sentence, "Everything is working.");
  assert.equal(systemNeedsLook(view.rows), false);
});

test("the summary names two problems in plain words", () => {
  const view = systemView(replyOf({
    status: status({
      chatModel: { name: "local-model", reachable: false },
      lastBackup: null,
    }),
  }), new Date());
  assert.equal(view.summary.needsLook, 2);
  assert.deepEqual(view.summary.items, ["the chat model is not reachable", "no backup yet"]);
  assert.equal(
    view.summary.sentence,
    "Two things need a look: the chat model is not reachable; no backup yet.",
  );
  assert.equal(systemNeedsLook(view.rows), true);
});

test("the summary names one problem and caps a longer list at three with the rest counted", () => {
  const one = systemSummary(systemView(replyOf({
    status: status({
      record: "problem",
      recordReason: "The record's tables are missing.",
      lastBackup: new Date(2026, 11, 24, 4, 15).toISOString(),
    }),
  }), new Date()).rows);
  assert.equal(one.sentence, "One thing needs a look: your notes have a problem.");

  const four = systemSummary([
    { key: "record", label: "Record", value: "has a problem", tone: "attention" },
    { key: "chat-model", label: "Chat model", value: "not reachable", tone: "attention" },
    { key: "workshop", label: "Workshop", value: "not reachable", tone: "attention" },
    { key: "notices", label: "Phone notices", value: "off", tone: "off" },
    { key: "last-backup", label: "Last backup", value: "none yet", tone: "attention" },
  ]);
  assert.equal(four.needsLook, 5);
  assert.equal(
    four.sentence,
    "Five things need a look: your notes have a problem; the chat model is not reachable; the job runner cannot be reached; and 2 more.",
  );
});

test("unknown rows do not count as problems in the summary", () => {
  const view = systemView(replyOf({
    status: status({
      version: null,
      chatModel: { name: "local-model", reachable: null },
      workshop: { configured: true, reachable: null, running: null },
      lastBackup: "not a date",
    }),
  }), new Date());
  assert.equal(view.summary.needsLook, 0);
  assert.equal(view.summary.sentence, "Everything is working.");
});

test("the checklist has all six set-up steps with a next step and a docs link", () => {
  const items = systemChecklist(status({
    lastBackup: new Date(2026, 11, 24, 4, 15).toISOString(),
  }));
  assert.deepEqual(items.map((item) => item.key), [
    "passkey", "record", "chat", "backup", "notices", "worker",
  ]);
  assert.deepEqual(items.map((item) => item.title), [
    "Face ID or Touch ID signs you in",
    "Your notes are in order",
    "An AI answers in Chat",
    "A backup of your own",
    "Your phone can get notices",
    "Jobs can run on another computer",
  ]);
  assert.deepEqual(items.map((item) => item.state), [
    "unknown", "done", "done", "done", "done", "done",
  ]);
  assert.equal(items.find((item) => item.key === "passkey")?.stateWords, "Not known");
  for (const item of items) {
    if (item.done) assert.equal(item.nextStep, "", item.key);
    else assert.ok(item.nextStep.trim().length > 0, item.key);
    assert.equal(item.done, item.state === "done", item.key);
    assert.match(item.docsHref, /^https:\/\/agnti\.ai\/docs\/[a-z-]+$/, item.key);
    assert.ok(item.docsLabel.trim().length > 0, item.key);
  }
});

// Fault: with a company's AI answering, System still told the owner to start a model server.
test("an AI that answers Chat ends the step and is named under Status, whatever the local one does", () => {
  const none = status({ chatModel: { name: null, reachable: null } });
  assert.equal(systemChecklist(none).find((item) => item.key === "chat")?.nextStep, "Choose who answers, under Your AIs.");
  assert.equal(systemChecklist(none, null, null, "Harbour").find((item) => item.key === "chat")?.state, "done");
  assert.equal(rowNamed(systemView(replyOf({ status: none }), new Date(), null, "Harbour"), "chat-model").value, "Harbour answers");
});

test("the checklist shows not-done steps and a half-done machine counts three done", () => {
  const half = systemChecklist(status({
    lastBackup: new Date(2026, 11, 24, 4, 15).toISOString(),
    workshop: { configured: true, reachable: false, running: 0 },
    notices: { configured: false, devices: 0 },
  }));
  assert.equal(half.filter((item) => item.state === "done").length, 3);
  assert.equal(half.filter((item) => item.state === "todo").length, 2);
  assert.equal(half.filter((item) => item.state === "unknown").length, 1);
  const notices = half.find((item) => item.key === "notices");
  assert.equal(notices?.stateWords, "Not done");
  assert.equal(notices?.nextStep, "On your phone, open System, then Status, and press Turn on notices.");
  assert.equal(notices?.docsHref, "https://agnti.ai/docs/phone");
  const worker = half.find((item) => item.key === "worker");
  assert.equal(worker?.state, "todo");
  assert.equal(worker?.nextStep, "Start the part that runs jobs, and check that it answers.");
});

test("the checklist's passkey line reads the first-day reply, or stays unknown when it did not come", () => {
  const done = systemChecklist(status(), { hasAddedNotes: false, hasPasskey: true });
  const passkeyDone = done.find((item) => item.key === "passkey");
  assert.equal(passkeyDone?.state, "done");
  assert.equal(passkeyDone?.stateWords, "Done");
  assert.equal(passkeyDone?.nextStep, "");
  assert.equal(passkeyDone?.done, true);

  const notDone = systemChecklist(status(), { hasAddedNotes: true, hasPasskey: false });
  const passkeyTodo = notDone.find((item) => item.key === "passkey");
  assert.equal(passkeyTodo?.state, "todo");
  assert.equal(passkeyTodo?.stateWords, "Not done");
  assert.equal(passkeyTodo?.nextStep, "Set it up in Account, under This device.");
  assert.equal(passkeyTodo?.done, false);

  for (const missing of [undefined, null, {}, { hasAddedNotes: true }, { hasPasskey: null }, { hasPasskey: "yes" }]) {
    const unknown = systemChecklist(status(), missing as never).find((item) => item.key === "passkey");
    assert.equal(unknown?.state, "unknown", JSON.stringify(missing));
    assert.equal(unknown?.stateWords, "Not known");
    assert.equal(unknown?.nextStep, "Set it up in Account, under This device.");
  }

  const view = systemView(replyOf(), new Date(2026, 11, 24, 10, 0), { hasAddedNotes: false, hasPasskey: true });
  assert.equal(view.checklist.find((item) => item.key === "passkey")?.state, "done");
});

test("the checklist handles record, chat and workshop problems and unknown answers", () => {
  const broken = systemChecklist(status({
    record: "problem",
    recordReason: "The record's tables are missing.",
    chatModel: { name: null, reachable: null },
    lastBackup: "not a date",
    workshop: { configured: false, reachable: null, running: null },
  }));
  const byKey = new Map(broken.map((item) => [item.key, item]));
  assert.equal(byKey.get("record")?.state, "todo");
  assert.equal(byKey.get("chat")?.state, "todo");
  assert.equal(byKey.get("backup")?.state, "unknown");
  assert.equal(byKey.has("worker"), false, "nobody is asked for a second computer");

  const checking = systemChecklist(status({
    chatModel: { name: "local-model", reachable: null },
    workshop: { configured: true, reachable: null, running: null },
  }));
  assert.equal(checking.find((item) => item.key === "chat")?.state, "unknown");
  assert.equal(checking.find((item) => item.key === "worker")?.state, "unknown");
});

test("a record problem carries its plain reason and the other rows keep their words", () => {
  const view = systemView(replyOf({
    status: status({ record: "problem", recordReason: "The record's tables are missing." }),
  }), new Date());
  assert.equal(rowNamed(view, "record").value, "has a problem");
  assert.equal(rowNamed(view, "record").tone, "attention");
  assert.equal(rowNamed(view, "record").detail, "The record's tables are missing.");
});

test("settings are grouped in the fixed group order with plain group names", () => {
  const settings = [
    setting({ name: "AGNTI_OTHER", group: "other", what: "Other thing." }),
    setting({ name: "AGNTI_PORT", group: "record", what: "Port." }),
    setting({ name: "AGNTI_MODEL", group: "chat", what: "Model." }),
    setting({ name: "AGNTI_WORKERS", group: "jobs", what: "Workers." }),
    setting({ name: "AGNTI_HELPER_URL", group: "workshop", what: "Helper." }),
    setting({ name: "AGNTI_PUSH_URL", group: "notices", what: "Push." }),
    setting({ name: "AGNTI_SECURE", group: "sign-in", what: "Cookie." }),
    setting({ name: "AGNTI_MAX_TOKENS", group: "limits", what: "Tokens." }),
  ];
  const view = systemView(replyOf({ settings }), new Date());
  assert.deepEqual(view.groups.map((group) => group.group), SYSTEM_GROUPS.map((entry) => entry.group));
  assert.deepEqual(view.groups.map((group) => group.title), [
    "Notes", "Chat", "Jobs", "Job runner", "Phone notices", "Sign-in", "Limits", "Other",
  ]);
  assert.deepEqual(view.groups[0].settings.map((entry) => entry.name), ["AGNTI_PORT"]);
});

test("each setting shows its value in force, formatting or Empty, and a secret stays hidden", () => {
  const settings = [
    setting({ name: "SET", value: "900", isSet: true }),
    setting({
      name: "UNSET_DEFAULT",
      type: "number",
      unit: "ms",
      default: "60000",
      min: 1000,
      max: 300000,
      isSet: false,
    }),
    setting({ name: "UNSET_NONE", default: null, isSet: false }),
    setting({ name: "EMPTY", value: "", isSet: true }),
    setting({ name: "SECRET_SET", secret: true, isSet: true, value: null }),
    setting({ name: "SECRET_UNSET", secret: true, isSet: false, value: null }),
  ];
  const view = systemView(replyOf({ settings }), new Date());
  const rows = new Map(view.groups[0].settings.map((entry) => [entry.name, entry.value]));
  assert.equal(rows.get("SET"), "900");
  assert.equal(rows.get("UNSET_DEFAULT"), "60,000 milliseconds");
  assert.equal(rows.get("UNSET_NONE"), "Empty");
  assert.equal(rows.get("EMPTY"), "Empty");
  assert.equal(rows.get("SECRET_SET"), "kept secret: set");
  assert.equal(rows.get("SECRET_UNSET"), "kept secret: not set");
});

test("a setting title uses its label and falls back to its variable name", () => {
  const labelled = setting({ name: "AGNTI_MODEL_TIMEOUT_MS", label: "Answer time limit" });
  assert.equal(settingTitle(labelled), "Answer time limit");
  assert.equal(settingTitle(setting({ name: "AGNTI_HOST" })), "AGNTI_HOST");
  assert.equal(settingTitle(setting({ name: "AGNTI_PORT", label: "   " })), "AGNTI_PORT");
  assert.equal(settingTitle(setting({ name: "AGNTI_SECURE", label: "Secure connection only" })), "Secure connection only");
});

test("search filters settings by name, label or words and keeps the group order", () => {
  const view = systemView(replyOf({
    settings: [
      setting({ name: "AGNTI_MODEL", label: "Chat model", group: "chat", what: "The name of the chat model." }),
      setting({ name: "AGNTI_PORT", label: "Port", group: "record", what: "The network port." }),
      setting({ name: "AGNTI_PUSH_URL", label: "Notice address", group: "notices", what: "Where phone notices go." }),
    ],
  }), new Date());
  assert.equal(filterSystemGroups(view.groups, ""), view.groups);
  const port = filterSystemGroups(view.groups, "port");
  assert.deepEqual(port.map((group) => group.group), ["record"]);
  assert.deepEqual(port[0].settings.map((entry) => entry.name), ["AGNTI_PORT"]);
  const notices = filterSystemGroups(view.groups, "PHONE notices");
  assert.deepEqual(notices.map((group) => group.group), ["notices"]);
  const answer = filterSystemGroups(view.groups, "notice address");
  assert.deepEqual(answer.map((group) => group.group), ["notices"]);
  assert.deepEqual(filterSystemGroups(view.groups, "nothing here"), []);
});

test("the surface is offline first, then error, then loading, then ready", () => {
  const now = new Date();
  const offline = systemSurface({ online: false, loading: true, error: "no", reply: replyOf(), now });
  assert.equal(offline.kind, "offline");
  if (offline.kind !== "offline") throw new Error("expected offline");
  assert.equal(offline.title, SYSTEM_OFFLINE_TITLE);
  assert.equal(offline.body, SYSTEM_OFFLINE_BODY);
  assert.equal(offline.why, SYSTEM_OFFLINE_WHY);

  const error = systemSurface({ online: true, loading: true, error: "The route is off.", reply: replyOf(), now });
  assert.equal(error.kind, "error");
  if (error.kind !== "error") throw new Error("expected error");
  assert.equal(error.title, SYSTEM_ERROR_TITLE);
  assert.equal(error.reason, "The route is off.");

  const loading = systemSurface({ online: true, loading: true, error: null, reply: null, now });
  assert.equal(loading.kind, "loading");
  if (loading.kind !== "loading") throw new Error("expected loading");
  assert.equal(loading.label, SYSTEM_LOADING_LABEL);

  const ready = systemSurface({ online: true, loading: false, error: null, reply: replyOf(), now });
  assert.equal(ready.kind, "ready");
  if (ready.kind !== "ready") throw new Error("expected ready");
  assert.equal(ready.view.rows.length, 8);
});

test("a malformed reply never throws in the surface and falls back to the error state", () => {
  const surface = systemSurface({
    online: true,
    loading: false,
    error: null,
    reply: { status: {}, settings: [] } as never,
    now: new Date(),
  });
  assert.equal(surface.kind, "error");
  if (surface.kind !== "error") throw new Error("expected error");
  assert.equal(surface.reason, SYSTEM_ERROR_REASON);
});

test("the live region words are plain for each surface state", () => {
  const now = new Date();
  assert.equal(
    systemAnnouncement({ kind: "loading", label: SYSTEM_LOADING_LABEL }),
    SYSTEM_LOADING_LABEL,
  );
  assert.equal(
    systemAnnouncement({ kind: "offline", title: SYSTEM_OFFLINE_TITLE, body: SYSTEM_OFFLINE_BODY, why: SYSTEM_OFFLINE_WHY }),
    "You're offline.",
  );
  assert.equal(
    systemAnnouncement({ kind: "error", title: SYSTEM_ERROR_TITLE, reason: SYSTEM_ERROR_REASON }),
    "",
  );
  assert.equal(
    systemAnnouncement(systemSurface({ online: true, loading: false, error: null, reply: replyOf(), now })),
    "System loaded.",
  );
});

test("the refresh label and messages are plain and carry no exclamation mark", () => {
  const words = [
    SYSTEM_LOADING_LABEL,
    SYSTEM_ERROR_TITLE,
    SYSTEM_ERROR_REASON,
    SYSTEM_OFFLINE_TITLE,
    SYSTEM_OFFLINE_BODY,
    SYSTEM_OFFLINE_WHY,
    SYSTEM_REFRESH_LABEL,
  ];
  for (const text of words) {
    assert.ok(text.trim().length > 0, text);
    assert.doesNotMatch(text, /!/, text);
  }
});
