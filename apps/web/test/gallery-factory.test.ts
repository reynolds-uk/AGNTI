import test from "node:test";
import assert from "node:assert/strict";
import { states } from "../src/gallery/factory-data.ts";
import { fetchFromGallery } from "../src/gallery/fake-fetch.ts";
import { getFactory } from "../src/factory-api.ts";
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

type GalleryState = (typeof states)[number];
type Replies = GalleryState["replies"];
type Reply = Replies[string];

const EXPECTED: Record<string, string> = {
  Loading: "loading",
  "Not set up": "off",
  "Fresh news with passed tasks": "many",
  "Stale news": "many",
  "A run with failures": "many",
  "Problem with the file": "problem",
  Error: "error",
  Offline: "offline",
};

const STATUS_FIELDS = ["updatedAt", "loop", "today", "tasks"];
const TODAY_FIELDS = ["passed", "failed"];
const TASK_FIELDS = ["id", "title", "state"];
const LOOPS = ["running", "paused", "stopped"];
const TASK_STATES = ["waiting", "running", "passed", "failed", "held"];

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

test("the factory gallery lists the eight named states with plain notes and reply keys", () => {
  assert.deepEqual(states.map((state) => state.state), Object.keys(EXPECTED));
  assert.equal(states.every((state) => state.surface === "Factory"), true);
  for (const state of states) {
    assert.equal(typeof state.note, "string", state.state);
    assert.match(state.note ?? "", /^[A-Z].*\.$/, state.state);
    assert.doesNotMatch(state.note ?? "", /!/, state.state);
    assert.deepEqual(Object.keys(state.replies), ["GET /api/factory"], state.state);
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

test("every reply holds only fields its reader knows and every field it needs", () => {
  for (const state of states) {
    for (const [key, reply] of Object.entries(state.replies)) {
      const label = `${state.state}: ${key}`;
      assert.equal(key, "GET /api/factory", label);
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
      assert.equal(reply.status, 200, label);
      assert.ok(typeof body === "object" && body !== null && !Array.isArray(body), label);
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
      const status = body.status;
      exactKeys(status, STATUS_FIELDS, label);
      const record = status as Record<string, unknown>;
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
    }
  }
});

test("every made-up date is relative to today and the words are plain British English", async () => {
  for (const state of states) {
    for (const reply of Object.values(state.replies)) {
      if ("wait" in reply || "fail" in reply || reply.status >= 400) continue;
      const body = reply.body as Record<string, unknown>;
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
    }
  }
});
