import test from "node:test";
import assert from "node:assert/strict";
import { states } from "../src/gallery/factory-data.ts";
import { fetchFromGallery } from "../src/gallery/fake-fetch.ts";
import { getFactory, getFactoryTasks, sendFactoryTask } from "../src/factory-api.ts";
import type { FetchLike } from "../src/factory-api.ts";
import {
  FACTORY_ERROR_TITLE,
  FACTORY_LOADING_LABEL,
  FACTORY_OFFLINE_BODY,
  FACTORY_OFFLINE_TITLE,
  FACTORY_OFFLINE_WHY,
  FACTORY_OFF_WORDS,
  FACTORY_PROBLEM_CHECK,
  factorySurface,
} from "../src/factory-model.ts";
import type {
  FactoryReply,
  FactoryStatus,
  FactorySurfaceState,
  FactoryTask,
} from "../src/factory-model.ts";
import { checkFactoryTask, previewTaskFile, taskErrorsFromServer } from "../src/factory-task-model.ts";
import { idleSinceWords, needsFromReply } from "../src/factory-needs-model.ts";

type GalleryState = (typeof states)[number];
type Replies = GalleryState["replies"];
type Reply = Replies[string];

const EXPECTED: Record<string, string> = {
  Loading: "loading",
  "Not set up": "off",
  "Fresh news with passed tasks": "many",
  "Stale news": "many",
  "A run with failures": "many",
  Working: "many",
  "Changes waiting": "many",
  Idle: "many",
  "Needs you": "many",
  "Run dry": "many",
  "Two failures with reasons": "many",
  "Inbox not set up": "many",
  "New task: preview": "new-task",
  "New task: refused": "new-task",
  "Problem with the file": "problem",
  Error: "error",
  Offline: "offline",
};

const STATUS_FIELDS = ["updatedAt", "loop", "today", "tasks"];
const OPTIONAL_STATUS_FIELDS = [
  "running",
  "queue",
  "recent",
  "held",
  "heatStopsToday",
  "usage",
  "waiting",
  "passesAllTime",
  "idleSince",
  "needsYou",
];
const TODAY_FIELDS = ["passed", "failed"];
const TASK_FIELDS = ["id", "title", "state"];
const INBOX_TASK_FIELDS = ["name", "title", "writtenAt", "held"];
const LOOPS = ["running", "paused", "stopped"];
const TASK_STATES = ["waiting", "running", "passed", "failed", "held"];
const NEED_REASONS = ["failed-every-try", "refused-when-joined", "stopped-by-the-time-limit", "held"];
const CLOCK_TIME = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/;

function isReadableTime(value: unknown): boolean {
  if (typeof value !== "string" || value.trim() === "" || value !== value.trim()) return false;
  const parsed = Date.parse(value);
  if (!Number.isNaN(parsed)) return true;
  const match = CLOCK_TIME.exec(value);
  if (match === null) return false;
  return Number(match[1]) <= 23 && Number(match[2]) <= 59 && Number(match[3] ?? 0) <= 59;
}

function stateNamed(name: string): GalleryState {
  const found = states.find((item) => item.state === name);
  if (!found) throw new Error(`missing factory gallery state: ${name}`);
  return found;
}

function standIn(replies: Replies): FetchLike {
  return (url, init) => fetchFromGallery(replies, url, init);
}

function exactKeys(value: unknown, expected: string[], label: string): void {
  assert.ok(typeof value === "object" && value !== null && !Array.isArray(value), label);
  assert.deepEqual(
    Object.keys(value as Record<string, unknown>).sort(),
    [...expected].sort(),
    label,
  );
}

async function outcome(promise: Promise<unknown>): Promise<string> {
  return Promise.race([
    promise.then(() => "settled", () => "rejected"),
    Promise.resolve("pending"),
  ]);
}

interface Loaded {
  online: boolean;
  loading: boolean;
  error: string | null;
  reply: FactoryReply | null;
  pending: boolean;
}

async function read(state: GalleryState): Promise<Loaded> {
  const replies = state.replies;
  const online = !Object.values(replies).some((reply) => "fail" in reply);
  const only = replies["GET /api/factory"];
  if (only && "wait" in only) {
    assert.equal(
      await outcome(getFactory(standIn(replies))),
      "pending",
      `${state.state}: expected a pending call`,
    );
    return { online, loading: true, error: null, reply: null, pending: true };
  }
  try {
    const reply = await getFactory(standIn(replies));
    return { online, loading: false, error: null, reply, pending: false };
  } catch (error) {
    const message =
      error instanceof Error && error.message ? error.message : "Unknown error.";
    return { online, loading: false, error: message, reply: null, pending: false };
  }
}

async function surfaceFor(state: GalleryState): Promise<FactorySurfaceState> {
  const loaded = await read(state);
  return factorySurface({
    online: loaded.online,
    loading: loaded.loading,
    error: loaded.error,
    reply: loaded.reply,
    now: new Date(),
  });
}

function statusOf(loaded: Loaded, label: string): FactoryStatus {
  assert.equal(loaded.error, null, label);
  assert.ok(loaded.reply !== null && loaded.reply.on, label);
  if (!loaded.reply || !loaded.reply.on || "problem" in loaded.reply) {
    throw new Error(`${label}: expected a status reply`);
  }
  return loaded.reply.status;
}

test("the factory gallery lists the named states with plain notes and reply keys", () => {
  assert.deepEqual(states.map((state) => state.state), Object.keys(EXPECTED));
  assert.equal(states.every((state) => state.surface === "Factory"), true);
  for (const state of states) {
    assert.equal(typeof state.note, "string", state.state);
    assert.match(state.note ?? "", /^[A-Z].*\.$/);
    assert.doesNotMatch(state.note ?? "", /!/, state.state);
    const keys = Object.keys(state.replies);
    if (state.newTask) {
      assert.deepEqual(keys, ["POST /api/factory/tasks"], state.state);
    } else {
      assert.ok(keys.includes("GET /api/factory"), state.state);
      assert.ok(
        keys.every((key) => key === "GET /api/factory" || key === "GET /api/factory/tasks"),
        state.state,
      );
    }
  }
});

test("the loading state leaves the reader waiting and the model loading", async () => {
  const state = stateNamed("Loading");
  const only = state.replies["GET /api/factory"];
  if (!only) throw new Error("expected a reply");
  assert.equal("wait" in only, true);

  const loaded = await read(state);
  assert.equal(loaded.loading, true);
  assert.equal(loaded.reply, null);
  assert.equal(loaded.error, null);
  assert.equal(loaded.pending, true);

  const surface = await surfaceFor(state);
  assert.equal(surface.kind, "loading");
  if (surface.kind !== "loading") throw new Error("expected loading");
  assert.equal(surface.label, FACTORY_LOADING_LABEL);
});

test("the not set up reply reads as off and reaches the off state", async () => {
  const state = stateNamed("Not set up");
  const loaded = await read(state);
  assert.equal(loaded.error, null);
  assert.deepEqual(loaded.reply, { on: false });

  const surface = await surfaceFor(state);
  assert.equal(surface.kind, "off");
  if (surface.kind !== "off") throw new Error("expected off");
  assert.equal(surface.words, FACTORY_OFF_WORDS);
});

test("fresh news reads tasks with passed ones and reaches the many state without a warning", async () => {
  const state = stateNamed("Fresh news with passed tasks");
  const loaded = await read(state);
  const status = statusOf(loaded, state.state);
  assert.equal(status.loop, "running");
  assert.equal(status.today.failed, 0);
  const passed = status.tasks.filter((task) => task.state === "passed");
  assert.ok(passed.length >= 3);
  assert.equal(new Set(status.tasks.map((task) => task.id)).size, status.tasks.length);

  const surface = await surfaceFor(state);
  assert.equal(surface.kind, "many");
  if (surface.kind !== "many") throw new Error("expected many");
  assert.equal(surface.view.fresh.warning, false);
  assert.doesNotMatch(surface.view.fresh.words, /out of date/);
  assert.equal(surface.view.loopWords, "The loop is running");
  assert.equal(surface.view.today.words, "Today: 7 passed, 0 failed");
  const passedGroup = surface.view.groups.find((group) => group.state === "passed");
  assert.ok(passedGroup);
  assert.equal(passedGroup.tasks.length, passed.length);
  assert.equal(passedGroup.tasks.every((task) => task.state === "passed"), true);
});

test("stale news reads a warning that the status may be out of date", async () => {
  const state = stateNamed("Stale news");
  const loaded = await read(state);
  const status = statusOf(loaded, state.state);
  assert.equal(status.loop, "paused");
  const age = Date.now() - Date.parse(status.updatedAt);
  assert.ok(age > 60 * 60_000, "expected the update to be over an hour old");

  const surface = await surfaceFor(state);
  assert.equal(surface.kind, "many");
  if (surface.kind !== "many") throw new Error("expected many");
  assert.equal(surface.view.fresh.warning, true);
  assert.match(surface.view.fresh.words, /This may be out of date\.$/);
  assert.equal(surface.view.loopWords, "The loop is paused");
});

test("a run with failures reaches the many state with failed tasks and today's counts", async () => {
  const state = stateNamed("A run with failures");
  const loaded = await read(state);
  const status = statusOf(loaded, state.state);
  assert.equal(status.today.failed, 2);
  assert.equal(status.tasks.filter((task) => task.state === "failed").length, 2);

  const surface = await surfaceFor(state);
  assert.equal(surface.kind, "many");
  if (surface.kind !== "many") throw new Error("expected many");
  assert.equal(surface.view.fresh.warning, false);
  assert.equal(surface.view.today.words, "Today: 5 passed, 2 failed");
  const failedGroup = surface.view.groups.find((group) => group.state === "failed");
  assert.ok(failedGroup);
  assert.equal(failedGroup.tasks.length, 2);
  assert.equal(failedGroup.title, "Failed");
});

test("the Working state reads the lanes, queue, recent, held and usage fields", async () => {
  const state = stateNamed("Working");
  const loaded = await read(state);
  const status = statusOf(loaded, state.state);
  assert.equal(status.running?.length, 2);
  assert.equal(status.queue?.tasks.length, 1);
  assert.equal(status.queue?.rest, 8);
  assert.equal(status.passesAllTime, 190);

  const surface = await surfaceFor(state);
  assert.equal(surface.kind, "many");
  if (surface.kind !== "many") throw new Error("expected many");
  assert.equal(surface.view.doing, "Working: 2 running, 9 waiting, 190 passed.");
  assert.equal(surface.view.running?.length, 2);
  assert.equal(surface.view.waiting?.tasks.length, 1);
  assert.equal(surface.view.waiting?.rest, 8);
  assert.equal(surface.view.held?.length, 1);
  assert.match(surface.view.usageLine, /Usage this week 42%, this month 17%/);
  assert.match(surface.view.usageLine, /Heat stops today: 1/);

  const inbox = await getFactoryTasks(standIn(state.replies));
  assert.equal(inbox.kind, "ok");
  if (inbox.kind !== "ok") throw new Error("expected inbox tasks");
  assert.equal(inbox.tasks.length, 1);
  assert.equal(inbox.tasks[0].held, false);
});

test("the Changes waiting state carries twelve changes, two of them closed", async () => {
  const state = stateNamed("Changes waiting");
  const loaded = await read(state);
  const status = statusOf(loaded, state.state);
  assert.equal(status.waiting?.total, 12);
  assert.equal(status.waiting?.changes.length, 12);
  assert.equal(status.waiting?.changes.filter((change) => change.closed).length, 2);
  assert.equal(status.waiting?.files, status.waiting?.changes.reduce((total, change) => total + change.files, 0));

  const surface = await surfaceFor(state);
  assert.equal(surface.kind, "many");
});

test("the Idle state says nothing is waiting", async () => {
  const state = stateNamed("Idle");
  const loaded = await read(state);
  const status = statusOf(loaded, state.state);
  assert.deepEqual(status.running, []);
  assert.equal(status.queue?.tasks.length, 0);

  const surface = await surfaceFor(state);
  assert.equal(surface.kind, "many");
  if (surface.kind !== "many") throw new Error("expected many");
  assert.equal(surface.view.doing, "Idle: nothing is waiting.");
  assert.equal(surface.view.fresh.warning, false);
});

test("the Needs you state has four tasks, one of each reason, and leads with the count", async () => {
  const state = stateNamed("Needs you");
  const loaded = await read(state);
  const status = statusOf(loaded, state.state);
  assert.equal(status.needsYou?.length, 4);
  assert.deepEqual(
    [...new Set(status.needsYou?.map((entry) => entry.reason))].sort(),
    [...NEED_REASONS].sort(),
  );
  const view = needsFromReply(loaded.reply);
  assert.ok(view);
  assert.equal(view.lead, "4 tasks will not run again by themselves.");
  assert.equal(view.rows.length, 4);
  assert.deepEqual(
    [...new Set(view.rows.map((row) => row.reason))].sort(),
    ["Did not fit with the others", "Failed every try", "Held", "Ran out of time"],
  );
  assert.equal(view.rows.every((row) => row.task.length > 0 && row.when.length > 0), true);
});

test("the Run dry state is idle with nothing needing a person", async () => {
  const state = stateNamed("Run dry");
  const loaded = await read(state);
  const status = statusOf(loaded, state.state);
  assert.equal(status.needsYou, undefined);
  assert.equal(status.idleSince, "05:24");
  const view = needsFromReply(loaded.reply);
  assert.ok(view);
  assert.equal(view.lead, idleSinceWords("05:24"));
  assert.equal(view.lead, "Idle since 05:24. Nothing is waiting.");
  assert.deepEqual(view.rows, []);
});

test("two failures show their reasons newest first", async () => {
  const state = stateNamed("Two failures with reasons");
  const loaded = await read(state);
  const status = statusOf(loaded, state.state);
  assert.equal(status.recent?.filter((item) => !item.passed).length, 2);

  const surface = await surfaceFor(state);
  assert.equal(surface.kind, "many");
  if (surface.kind !== "many") throw new Error("expected many");
  const recent = surface.view.recent;
  assert.ok(recent);
  assert.equal(recent.length, 3);
  assert.equal(recent[0].task, "roof-survey");
  assert.equal(recent[0].passed, false);
  assert.equal(recent[0].reason, "The plan is missing two wall sizes");
  assert.equal(recent[1].passed, true);
  assert.equal(recent[2].reason, "Tests failed in server/status.test.ts");
});

test("the inbox not set up state reads as unset without an error", async () => {
  const state = stateNamed("Inbox not set up");
  const inbox = await getFactoryTasks(standIn(state.replies));
  assert.deepEqual(inbox, { kind: "unset" });
});

test("the New task preview state has a valid form whose preview shows the new tick", () => {
  const state = stateNamed("New task: preview");
  assert.ok(state.newTask);
  const checked = checkFactoryTask(state.newTask.form);
  assert.equal(checked.ok, true);
  if (!checked.ok) throw new Error("expected the preview form to be accepted");
  const preview = previewTaskFile(state.newTask.form, new Date());
  assert.match(preview, /^# TA-\d{8}-001: Check the scaffold hire dates\n/);
  assert.match(preview, /`apps\/web\/src\/factory-task\.tsx` \(new\)/);
  const reply = state.replies["POST /api/factory/tasks"];
  assert.ok(reply && !("wait" in reply) && !("fail" in reply));
  assert.equal(reply.status, 201);
});

test("the New task refused state keeps the server refusal beside the Files field", async () => {
  const state = stateNamed("New task: refused");
  assert.ok(state.newTask);
  assert.equal(state.newTask.serverError, "A path may not touch a closed place.");
  const reply = state.replies["POST /api/factory/tasks"];
  assert.ok(reply && !("wait" in reply) && !("fail" in reply));
  assert.equal(reply.status, 400);

  const checked = checkFactoryTask(state.newTask.form);
  assert.equal(checked.ok, false);

  const stand = standIn(state.replies);
  await assert.rejects(
    sendFactoryTask({
      title: state.newTask.form.title,
      goal: state.newTask.form.goal,
      doneLooksLike: ["A line."],
      mayTouch: ["apps/helper/run.ts"],
      doneWhen: ["node tools/words-check.mjs"],
    }, stand),
    { message: "A path may not touch a closed place." },
  );
  assert.deepEqual(taskErrorsFromServer(state.newTask.serverError ?? ""), {
    mayTouch: "A path may not touch a closed place.",
  });
});

test("a problem reply reaches the problem state with its words and what to check", async () => {
  const state = stateNamed("Problem with the file");
  const loaded = await read(state);
  assert.equal(loaded.error, null);
  assert.deepEqual(loaded.reply, {
    on: true,
    problem: "The factory status file is not valid JSON.",
  });

  const surface = await surfaceFor(state);
  assert.equal(surface.kind, "problem");
  if (surface.kind !== "problem") throw new Error("expected problem");
  assert.equal(surface.problem, "The factory status file is not valid JSON.");
  assert.equal(surface.check, FACTORY_PROBLEM_CHECK);
  assert.match(surface.check, /AGNTI_FACTORY_FILE/);
  assert.match(surface.check, /Record machine/);
});

test("the error reply reaches the error state with the server's plain words", async () => {
  const state = stateNamed("Error");
  const only = state.replies["GET /api/factory"];
  if (!only || "wait" in only || "fail" in only) throw new Error("expected an error reply");
  assert.equal(only.status, 500);

  const loaded = await read(state);
  assert.equal(loaded.reply, null);
  assert.equal(loaded.error, "The factory status could not be read.");

  const surface = await surfaceFor(state);
  assert.equal(surface.kind, "error");
  if (surface.kind !== "error") throw new Error("expected error");
  assert.equal(surface.title, FACTORY_ERROR_TITLE);
  assert.equal(surface.reason, "The factory status could not be read.");
  assert.doesNotMatch(surface.reason, /!/);
});

test("the offline reply fails the reader and reaches the offline state", async () => {
  const state = stateNamed("Offline");
  const only = state.replies["GET /api/factory"];
  if (!only) throw new Error("expected a reply");
  assert.equal("fail" in only, true);
  await assert.rejects(
    getFactory(standIn(state.replies)),
    (error: unknown) => error instanceof TypeError && error.message === "Failed to fetch",
  );

  const loaded = await read(state);
  assert.equal(loaded.online, false);
  assert.equal(loaded.error, "Failed to fetch");
  assert.equal(loaded.reply, null);

  const surface = await surfaceFor(state);
  assert.equal(surface.kind, "offline");
  if (surface.kind !== "offline") throw new Error("expected offline");
  assert.equal(surface.title, FACTORY_OFFLINE_TITLE);
  assert.equal(surface.body, FACTORY_OFFLINE_BODY);
  assert.equal(surface.why, FACTORY_OFFLINE_WHY);
  assert.equal(surface.why, "You're offline");
});

function checkStatusReply(label: string, status: unknown): void {
  assert.ok(typeof status === "object" && status !== null && !Array.isArray(status), label);
  const record = status as Record<string, unknown>;
  const keys = Object.keys(record);
  for (const field of STATUS_FIELDS) assert.ok(keys.includes(field), `${label}: missing ${field}`);
  for (const key of keys) {
    assert.ok(STATUS_FIELDS.includes(key) || OPTIONAL_STATUS_FIELDS.includes(key), `${label}: unknown ${key}`);
  }
  assert.equal(typeof record.updatedAt, "string", label);
  assert.ok(Number.isFinite(Date.parse(record.updatedAt as string)), label);
  assert.ok(LOOPS.includes(record.loop as string), label);
  exactKeys(record.today, TODAY_FIELDS, label);
  const today = record.today as Record<string, unknown>;
  for (const field of TODAY_FIELDS) {
    assert.equal(typeof today[field], "number", `${label} ${field}`);
    assert.ok(Number.isSafeInteger(today[field]) && (today[field] as number) >= 0, label);
  }
  assert.ok(Array.isArray(record.tasks), label);
  const tasks = record.tasks as unknown[];
  assert.ok(tasks.length <= 200, label);
  for (const value of tasks) {
    exactKeys(value, TASK_FIELDS, label);
    const task = value as Record<string, unknown>;
    assert.equal(typeof task.id, "string", label);
    assert.ok(typeof task.id === "string" && task.id.trim() !== "", label);
    assert.equal(typeof task.title, "string", label);
    assert.ok(typeof task.title === "string" && task.title.trim() !== "", label);
    assert.ok(typeof task.title === "string" && task.title.length <= 120, label);
    assert.ok(TASK_STATES.includes(task.state as string), label);
  }
  if (record.running !== undefined) {
    assert.ok(Array.isArray(record.running) && (record.running as unknown[]).length <= 16, label);
    for (const lane of record.running as Record<string, unknown>[]) {
      exactKeys(lane, ["lane", "task", "seconds"], label);
      assert.equal(typeof lane.lane, "number", label);
      assert.equal(typeof lane.task, "string", label);
      assert.equal(typeof lane.seconds, "number", label);
    }
  }
  if (record.queue !== undefined) {
    const queue = record.queue as Record<string, unknown>;
    exactKeys(queue, ["tasks", "rest"], label);
    assert.ok(Array.isArray(queue.tasks), label);
    assert.equal(typeof queue.rest, "number", label);
  }
  if (record.recent !== undefined) {
    for (const item of record.recent as Record<string, unknown>[]) {
      const keysFor = item.passed === true ? ["task", "passed", "when"] : ["task", "passed", "when", "reason"];
      exactKeys(item, keysFor, label);
      assert.equal(typeof item.task, "string", label);
      assert.equal(typeof item.passed, "boolean", label);
      assert.equal(typeof item.when, "string", label);
      if (item.passed !== true) assert.equal(typeof item.reason, "string", label);
    }
  }
  if (record.held !== undefined) {
    assert.ok(Array.isArray(record.held), label);
    for (const item of record.held as Record<string, unknown>[]) {
      exactKeys(item, ["id", "title"], label);
      assert.equal(typeof item.id, "string", label);
      assert.equal(typeof item.title, "string", label);
    }
  }
  if (record.usage !== undefined) {
    exactKeys(record.usage, ["week", "month"], label);
    const usage = record.usage as Record<string, unknown>;
    assert.equal(typeof usage.week, "number", label);
    assert.equal(typeof usage.month, "number", label);
  }
  if (record.waiting !== undefined) {
    const waiting = record.waiting as Record<string, unknown>;
    exactKeys(waiting, ["total", "files", "added", "removed", "changes"], label);
    for (const field of ["total", "files", "added", "removed"]) {
      assert.equal(typeof waiting[field], "number", `${label} waiting.${field}`);
      assert.ok(Number.isSafeInteger(waiting[field]) && (waiting[field] as number) >= 0, label);
    }
    assert.ok(Array.isArray(waiting.changes) && (waiting.changes as unknown[]).length <= 400, label);
    for (const item of waiting.changes as Record<string, unknown>[]) {
      exactKeys(item, ["task", "at", "files", "added", "removed", "paths", "closed"], label);
      assert.equal(typeof item.task, "string", label);
      assert.equal(typeof item.at, "string", label);
      for (const field of ["files", "added", "removed"]) {
        assert.equal(typeof item[field], "number", `${label} waiting change ${field}`);
        assert.ok(Number.isSafeInteger(item[field]) && (item[field] as number) >= 0, label);
      }
      assert.ok(Array.isArray(item.paths) && (item.paths as unknown[]).length <= 8, label);
      assert.equal((item.paths as unknown[]).every((path) => typeof path === "string"), true, label);
      assert.equal(typeof item.closed, "boolean", label);
    }
  }
  if (record.heatStopsToday !== undefined) assert.equal(typeof record.heatStopsToday, "number", label);
  if (record.passesAllTime !== undefined) assert.equal(typeof record.passesAllTime, "number", label);
  if (record.idleSince !== undefined) {
    assert.equal(isReadableTime(record.idleSince), true, `${label} idleSince`);
  }
  if (record.needsYou !== undefined) {
    assert.ok(Array.isArray(record.needsYou) && (record.needsYou as unknown[]).length <= 30, label);
    for (const item of record.needsYou as Record<string, unknown>[]) {
      exactKeys(item, ["task", "reason", "at"], label);
      assert.equal(typeof item.task, "string", label);
      assert.ok(typeof item.task === "string" && /^[A-Za-z0-9._-]{1,120}$/.test(item.task), label);
      assert.ok(NEED_REASONS.includes(item.reason as string), label);
      assert.equal(isReadableTime(item.at), true, `${label} needsYou at`);
    }
  }
}

test("every reply holds only fields its reader knows and every field it needs", () => {
  for (const state of states) {
    for (const [key, reply] of Object.entries(state.replies)) {
      const label = `${state.state}: ${key}`;
      assert.equal(typeof reply, "object", label);
      if ("wait" in reply || "fail" in reply) continue;
      assert.equal(typeof reply.status, "number", label);
      const body = reply.body as Record<string, unknown>;
      if (reply.status >= 400) {
        exactKeys(body, ["error"], label);
        const reason = body.error;
        assert.equal(typeof reason, "string", label);
        assert.ok(typeof reason === "string" && reason.length > 0, label);
        assert.doesNotMatch(String(reason), /!/, label);
        continue;
      }
      assert.ok(typeof body === "object" && body !== null && !Array.isArray(body), label);
      if (key === "GET /api/factory/tasks") {
        assert.equal(reply.status, 200, label);
        exactKeys(body, ["tasks"], label);
        assert.ok(Array.isArray(body.tasks), label);
        for (const value of body.tasks as unknown[]) {
          exactKeys(value, INBOX_TASK_FIELDS, label);
          const task = value as Record<string, unknown>;
          assert.equal(typeof task.name, "string", label);
          assert.equal(typeof task.title, "string", label);
          assert.equal(typeof task.writtenAt, "string", label);
          assert.equal(typeof task.held, "boolean", label);
        }
        continue;
      }
      if (key === "POST /api/factory/tasks") {
        assert.equal(reply.status, 201, label);
        exactKeys(body, ["task"], label);
        exactKeys(body.task, INBOX_TASK_FIELDS, label);
        continue;
      }
      assert.equal(key, "GET /api/factory", label);
      assert.equal(reply.status, 200, label);
      assert.equal(typeof body.on, "boolean", label);
      if (body.on === false) {
        exactKeys(body, ["on"], label);
        continue;
      }
      if ("problem" in body) {
        exactKeys(body, ["on", "problem"], label);
        assert.equal(typeof body.problem, "string", label);
        assert.ok(typeof body.problem === "string" && body.problem.length > 0, label);
        assert.doesNotMatch(String(body.problem), /!/, label);
        continue;
      }
      exactKeys(body, ["on", "status"], label);
      checkStatusReply(label, body.status);
    }
  }
});

test("every made-up date is relative to today and the words are plain British English", async () => {
  for (const state of states) {
    for (const reply of Object.values(state.replies)) {
      if ("wait" in reply || "fail" in reply || reply.status >= 400) continue;
      const body = reply.body as Record<string, unknown>;
      if (Array.isArray(body.tasks)) {
        for (const value of body.tasks as Record<string, unknown>[]) {
          if (typeof value.writtenAt === "string") {
            assert.equal(Number.isFinite(Date.parse(value.writtenAt)), true, state.state);
            assert.doesNotMatch(String(value.title), /!/, state.state);
          }
        }
        continue;
      }
      if (typeof body.task === "object" && body.task !== null) {
        const task = body.task as Record<string, unknown>;
        assert.equal(Number.isFinite(Date.parse(String(task.writtenAt))), true, state.state);
        assert.doesNotMatch(String(task.name), /!/, state.state);
        assert.doesNotMatch(String(task.title), /!/, state.state);
        continue;
      }
      if (typeof body.problem === "string") {
        assert.doesNotMatch(body.problem, /!/, state.state);
        continue;
      }
      if (body.on !== true) continue;
      const status = body.status as FactoryStatus;
      const time = Date.parse(status.updatedAt);
      assert.equal(Number.isFinite(time), true, state.state);
      const age = Date.now() - time;
      assert.ok(age >= 0 && age < 24 * 60 * 60_000, `${state.state}: update age ${age}`);
      for (const task of status.tasks as FactoryTask[]) {
        assert.doesNotMatch(task.title, /!/, `${state.state}: ${task.id}`);
        assert.doesNotMatch(task.id, /!/, state.state);
      }
      if (status.idleSince !== undefined) {
        assert.equal(typeof status.idleSince, "string", state.state);
        assert.equal(isReadableTime(status.idleSince), true, `${state.state}: idleSince`);
      }
      for (const entry of status.needsYou ?? []) {
        assert.equal(Number.isFinite(Date.parse(entry.at)), true, state.state);
        const age = Date.now() - Date.parse(entry.at);
        assert.ok(age >= 0 && age < 24 * 60 * 60_000, `${state.state}: need age ${age}`);
      }
    }
  }
});
