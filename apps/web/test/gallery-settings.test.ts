import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { addForm, invalidForm, states } from "../src/gallery/settings-data.ts";
import { fetchFromGallery } from "../src/gallery/fake-fetch.ts";
import { addSchedule, listSchedules } from "../src/schedules-api.ts";
import type { FetchLike, ScheduleRow } from "../src/schedules-api.ts";
import { getRules } from "../src/rules-api.ts";
import type { ModelRules } from "../src/rules-api.ts";
import { getWorkers } from "../src/profiles-api.ts";
import type { WorkersReply } from "../src/profiles-api.ts";
import {
  SCHEDULE_ADD_ERROR_REASON,
  SCHEDULE_ADD_ERROR_TITLE,
  SCHEDULE_EMPTY_BODY,
  SCHEDULE_EMPTY_TITLE,
  SCHEDULE_ERROR_TITLE,
  SCHEDULE_LOADING_LABEL,
  SCHEDULE_OFFLINE_BODY,
  SCHEDULE_OFFLINE_TITLE,
  SCHEDULE_OFFLINE_WHY,
  checkScheduleForm,
  scheduleFormSurface,
  scheduleSurface,
} from "../src/schedule-model.ts";
import type {
  ScheduleFormSurfaceState,
  ScheduleSurfaceState,
} from "../src/schedule-model.ts";
import {
  RULES_EMPTY_TITLE,
  RULES_ERROR_TITLE,
  RULES_LOADING_LABEL,
  RULES_OFFLINE_BODY,
  RULES_OFFLINE_TITLE,
  RULES_OFFLINE_WHY,
  RULES_PROBLEM_TITLE,
  rulesSurface,
} from "../src/rules-model.ts";
import type { RulesSurfaceState } from "../src/rules-model.ts";
import {
  WORKERS_EMPTY_TITLE,
  WORKERS_ERROR_TITLE,
  WORKERS_LOADING_LABEL,
  WORKERS_OFFLINE_BODY,
  WORKERS_OFFLINE_TITLE,
  WORKERS_OFFLINE_WHY,
  WORKERS_PROBLEM_TITLE,
  workersSurface,
} from "../src/profiles-model.ts";
import type { WorkersSurfaceState } from "../src/profiles-model.ts";

type GalleryState = (typeof states)[number];
type Replies = GalleryState["replies"];
type Reply = Replies[string];

const SURFACES = ["Schedules", "Model rules", "Workers"] as const;
const ENDPOINTS: Record<(typeof SURFACES)[number], string> = {
  Schedules: "schedules",
  "Model rules": "rules",
  Workers: "workers",
};
const EXPECTED_NAMES: Record<(typeof SURFACES)[number], string[]> = {
  Schedules: [
    "Loading",
    "None",
    "One",
    "A schedule, opened",
    "Several",
    "No active schedules",
    "Long titles",
    "Ready to add",
    "Save refused",
    "Saving a schedule",
    "Form problems",
    "Add sheet offline",
    "Error",
    "Offline",
  ],
  "Model rules": [
    "Loading",
    "None",
    "One",
    "Several",
    "Long rule lines",
    "Large limit",
    "Rules refused",
    "Error",
    "Offline",
  ],
  Workers: [
    "Loading",
    "None",
    "One",
    "Several",
    "Some profiles refused",
    "Long titles",
    "Profile refused",
    "Error",
    "Offline",
  ],
};
const NOW = new Date("2026-12-20T08:00:00.000Z");
const FROM = Date.parse("2026-12-14T00:00:00.000Z");
const TO = Date.parse("2026-12-27T00:00:00.000Z");

const SCHEDULE_FIELDS = [
  "id",
  "title",
  "lane",
  "ask",
  "budgetPence",
  "rule",
  "nextRunAt",
  "lastJobId",
  "paused",
  "createdAt",
  "endedAt",
];
const RULES_FIELDS = ["set", "rules", "errors"];
const RULE_FIELDS = ["lane", "maxPence", "model"];
const WORKERS_FIELDS = ["profiles", "errors"];
const WORKER_FIELDS = [
  "profileVersion",
  "id",
  "role",
  "lane",
  "adapter",
  "model",
  "budgetPence",
  "timeLimitSeconds",
  "mayAskFor",
];
const ASK_CHOICES = ["more-time", "more-budget", "a-decision"];

function stateNamed(surface: string, name: string): GalleryState {
  const found = states.find((item) => item.surface === surface && item.state === name);
  if (!found) throw new Error(`missing settings gallery state: ${surface} / ${name}`);
  return found;
}

function statesFor(surface: string): GalleryState[] {
  return states.filter((item) => item.surface === surface);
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

async function outcome(promise: Promise<unknown>): Promise<"fulfilled" | "rejected" | "pending"> {
  return Promise.race([
    promise.then(() => "fulfilled" as const, () => "rejected" as const),
    Promise.resolve("pending" as const),
  ]);
}

interface ScheduleRead {
  rows: ScheduleRow[] | null;
  error: string | null;
  pending: boolean;
  surface: ScheduleSurfaceState;
}

async function readSchedules(state: GalleryState): Promise<ScheduleRead> {
  const replies = state.replies;
  const online = !Object.values(replies).some((reply) => "fail" in reply);
  const reply = replies["GET /api/schedules"];
  if (!reply) throw new Error(`missing schedules reply: ${state.state}`);
  const fetchFn = standIn(replies);
  if ("wait" in reply) {
    assert.equal(await outcome(listSchedules(fetchFn)), "pending", state.state);
    return {
      rows: null,
      error: null,
      pending: true,
      surface: scheduleSurface({ online, loading: true, error: null, schedules: null, now: NOW }),
    };
  }
  if ("fail" in reply) {
    await assert.rejects(listSchedules(fetchFn), (error: unknown) =>
      error instanceof TypeError && error.message === "Failed to fetch");
    return {
      rows: null,
      error: null,
      pending: false,
      surface: scheduleSurface({ online: false, loading: false, error: null, schedules: null, now: NOW }),
    };
  }
  if (reply.status >= 400) {
    const reason = (reply.body as { error: string }).error;
    await assert.rejects(listSchedules(fetchFn), { message: reason });
    return {
      rows: null,
      error: reason,
      pending: false,
      surface: scheduleSurface({
        online,
        loading: false,
        error: reason,
        schedules: null,
        now: NOW,
      }),
    };
  }
  const rows = await listSchedules(fetchFn);
  assert.deepEqual(rows, (reply.body as { schedules: ScheduleRow[] }).schedules, state.state);
  return {
    rows,
    error: null,
    pending: false,
    surface: scheduleSurface({ online, loading: false, error: null, schedules: rows, now: NOW }),
  };
}

interface FormRead {
  reason: string | null;
  pending: boolean;
  surface: ScheduleFormSurfaceState;
}

async function readAddForm(state: GalleryState): Promise<FormRead> {
  const form = state.state === "Form problems" ? invalidForm : addForm;
  if (state.state === "Form problems") {
    const checked = checkScheduleForm(form);
    assert.equal(checked.ok, false, "the wrong form must have errors");
    return {
      reason: null,
      pending: false,
      surface: scheduleFormSurface({
        online: true,
        waiting: false,
        failure: null,
        form,
      }),
    };
  }
  const checked = checkScheduleForm(form);
  assert.equal(checked.ok, true, "the made-up add form must be valid");
  if (!checked.ok) throw new Error("expected a valid made-up add form");
  const reply = state.replies["POST /api/schedules"];
  if (!reply) {
    return {
      reason: null,
      pending: false,
      surface: scheduleFormSurface({
        online: true,
        waiting: false,
        failure: null,
        form,
      }),
    };
  }
  const fetchFn = standIn(state.replies);
  if ("wait" in reply) {
    assert.equal(await outcome(addSchedule(checked.body, fetchFn)), "pending", state.state);
    return {
      reason: null,
      pending: true,
      surface: scheduleFormSurface({
        online: true,
        waiting: true,
        failure: null,
        form,
      }),
    };
  }
  if ("fail" in reply) {
    await assert.rejects(addSchedule(checked.body, fetchFn), (error: unknown) =>
      error instanceof TypeError);
    return {
      reason: null,
      pending: false,
      surface: scheduleFormSurface({
        online: false,
        waiting: false,
        failure: null,
        form,
      }),
    };
  }
  if (reply.status >= 400) {
    const reason = (reply.body as { error: string }).error;
    await assert.rejects(addSchedule(checked.body, fetchFn), { message: reason });
    return {
      reason,
      pending: false,
      surface: scheduleFormSurface({
        online: true,
        waiting: false,
        failure: reason,
        form,
      }),
    };
  }
  const saved = await addSchedule(checked.body, fetchFn);
  assert.deepEqual(saved, (reply.body as { schedule: ScheduleRow }).schedule, state.state);
  return {
    reason: null,
    pending: false,
    surface: scheduleFormSurface({
      online: true,
      waiting: false,
      failure: null,
      form,
    }),
  };
}

interface RulesRead {
  rules: ModelRules | null;
  error: string | null;
  pending: boolean;
  surface: RulesSurfaceState;
}

async function readRules(state: GalleryState): Promise<RulesRead> {
  const replies = state.replies;
  const online = !Object.values(replies).some((reply) => "fail" in reply);
  const reply = replies["GET /api/rules"];
  if (!reply) throw new Error(`missing rules reply: ${state.state}`);
  const fetchFn = standIn(replies);
  if ("wait" in reply) {
    assert.equal(await outcome(getRules(fetchFn)), "pending", state.state);
    return {
      rules: null,
      error: null,
      pending: true,
      surface: rulesSurface({ online, loading: true, error: null, rules: null }),
    };
  }
  if ("fail" in reply) {
    await assert.rejects(getRules(fetchFn), (error: unknown) =>
      error instanceof TypeError && error.message === "Failed to fetch");
    return {
      rules: null,
      error: null,
      pending: false,
      surface: rulesSurface({ online: false, loading: false, error: null, rules: null }),
    };
  }
  if (reply.status >= 400) {
    const reason = (reply.body as { error: string }).error;
    await assert.rejects(getRules(fetchFn), { message: reason });
    return {
      rules: null,
      error: reason,
      pending: false,
      surface: rulesSurface({ online, loading: false, error: reason, rules: null }),
    };
  }
  const rules = await getRules(fetchFn);
  assert.deepEqual(rules, reply.body, state.state);
  return {
    rules,
    error: null,
    pending: false,
    surface: rulesSurface({ online, loading: false, error: null, rules }),
  };
}

interface WorkersRead {
  reply: WorkersReply | null;
  error: string | null;
  pending: boolean;
  surface: WorkersSurfaceState;
}

async function readWorkers(state: GalleryState): Promise<WorkersRead> {
  const replies = state.replies;
  const online = !Object.values(replies).some((reply) => "fail" in reply);
  const reply = replies["GET /api/workers"];
  if (!reply) throw new Error(`missing workers reply: ${state.state}`);
  const fetchFn = standIn(replies);
  if ("wait" in reply) {
    assert.equal(await outcome(getWorkers(fetchFn)), "pending", state.state);
    return {
      reply: null,
      error: null,
      pending: true,
      surface: workersSurface({ online, loading: true, error: null, reply: null }),
    };
  }
  if ("fail" in reply) {
    await assert.rejects(getWorkers(fetchFn), (error: unknown) =>
      error instanceof TypeError && error.message === "Failed to fetch");
    return {
      reply: null,
      error: null,
      pending: false,
      surface: workersSurface({ online: false, loading: false, error: null, reply: null }),
    };
  }
  if (reply.status >= 400) {
    const reason = (reply.body as { error: string }).error;
    await assert.rejects(getWorkers(fetchFn), { message: reason });
    return {
      reply: null,
      error: reason,
      pending: false,
      surface: workersSurface({ online, loading: false, error: reason, reply: null }),
    };
  }
  const data = await getWorkers(fetchFn);
  assert.deepEqual(data, reply.body, state.state);
  return {
    reply: data,
    error: null,
    pending: false,
    surface: workersSurface({ online, loading: false, error: null, reply: data }),
  };
}

test("the settings gallery lists every named state for schedules, model rules and workers", () => {
  assert.deepEqual(
    [...new Set(states.map((state) => state.surface))].sort(),
    [...SURFACES].sort(),
  );
  for (const surface of SURFACES) {
    const group = statesFor(surface);
    assert.deepEqual(group.map((state) => state.state), EXPECTED_NAMES[surface], surface);
    for (const state of group) {
      assert.equal(typeof state.note, "string", `${surface}: ${state.state}`);
      assert.ok(state.note && state.note.length > 0, `${surface}: ${state.state}`);
      assert.match(state.note, /^[A-Z].*\.$/, `${surface}: ${state.state}`);
      assert.doesNotMatch(state.note, /!/, `${surface}: ${state.state}`);
      const keys = Object.keys(state.replies);
      assert.ok(keys.length >= 1, `${surface}: ${state.state}`);
      const endpoint = ENDPOINTS[surface];
      for (const key of keys) {
        assert.match(key, new RegExp(`^(?:GET|POST) /api/${endpoint}$`), state.state);
      }
    }
  }
});

test("every reply holds only fields its reader knows and every field it needs", () => {
  for (const state of states) {
    const label = `${state.surface}: ${state.state}`;
    for (const [key, reply] of Object.entries(state.replies)) {
      const where = `${label}: ${key}`;
      if ("wait" in reply || "fail" in reply) continue;
      assert.equal(typeof reply.status, "number", where);
      if (reply.status >= 400) {
        exactKeys(reply.body, ["error"], where);
        const reason = (reply.body as { error: unknown }).error;
        assert.equal(typeof reason, "string", where);
        assert.ok(typeof reason === "string" && reason.trim().length > 0, where);
        assert.doesNotMatch(String(reason), /!/, where);
        continue;
      }
      assert.equal(reply.status, 200, where);
      if (key === "GET /api/schedules") {
        exactKeys(reply.body, ["schedules"], where);
        const rows = (reply.body as { schedules: unknown }).schedules;
        assert.ok(Array.isArray(rows), where);
        for (const value of rows) {
          exactKeys(value, SCHEDULE_FIELDS, where);
          const row = value as Record<string, unknown>;
          assert.equal(typeof row.id, "number", where);
          assert.ok(Number.isSafeInteger(row.id) && (row.id as number) >= 0, where);
          assert.equal(typeof row.title, "string", where);
          assert.ok((row.title as string).trim().length > 0, where);
          assert.ok((row.title as string).length <= 120, where);
          assert.ok(row.lane === "research" || row.lane === "build", where);
          assert.equal(typeof row.ask, "string", where);
          assert.ok((row.ask as string).trim().length > 0, where);
          assert.equal(typeof row.budgetPence, "number", where);
          assert.ok(
            Number.isInteger(row.budgetPence) &&
              (row.budgetPence as number) >= 0 &&
              (row.budgetPence as number) <= 5000,
            where,
          );
          assert.match(String(row.rule), /^(?:daily \d{2}:\d{2}|weekdays \d{2}:\d{2}|every \d{1,2}h)$/, where);
          assert.equal(typeof row.nextRunAt, "string", where);
          assert.ok(Number.isFinite(Date.parse(row.nextRunAt as string)), where);
          assert.ok(row.lastJobId === null || typeof row.lastJobId === "string", where);
          assert.equal(typeof row.paused, "boolean", where);
          assert.equal(typeof row.createdAt, "string", where);
          assert.ok(Number.isFinite(Date.parse(row.createdAt as string)), where);
          assert.ok(row.endedAt === null || typeof row.endedAt === "string", where);
          if (row.endedAt !== null) {
            assert.ok(Number.isFinite(Date.parse(row.endedAt as string)), where);
          }
        }
      } else if (key === "GET /api/rules") {
        exactKeys(reply.body, RULES_FIELDS, where);
        const body = reply.body as Record<string, unknown>;
        assert.equal(typeof body.set, "boolean", where);
        assert.ok(Array.isArray(body.rules), where);
        for (const value of body.rules as unknown[]) {
          exactKeys(value, RULE_FIELDS, where);
          const rule = value as Record<string, unknown>;
          assert.ok(
            rule.lane === "research" || rule.lane === "build" || rule.lane === "any",
            where,
          );
          assert.ok(
            rule.maxPence === null ||
              (typeof rule.maxPence === "number" && Number.isFinite(rule.maxPence)),
            where,
          );
          assert.equal(typeof rule.model, "string", where);
        }
        assert.ok(Array.isArray(body.errors), where);
        for (const error of body.errors as unknown[]) {
          assert.equal(typeof error, "string", where);
        }
      } else if (key === "GET /api/workers") {
        exactKeys(reply.body, WORKERS_FIELDS, where);
        const body = reply.body as Record<string, unknown>;
        assert.ok(Array.isArray(body.profiles), where);
        for (const value of body.profiles as unknown[]) {
          exactKeys(value, WORKER_FIELDS, where);
          const profile = value as Record<string, unknown>;
          assert.equal(profile.profileVersion, 1, where);
          assert.equal(typeof profile.id, "string", where);
          assert.match(String(profile.id), /^[a-z0-9-]{3,40}$/, where);
          assert.equal(typeof profile.role, "string", where);
          assert.ok(
            (profile.role as string).length >= 1 && (profile.role as string).length <= 40,
            where,
          );
          assert.ok(profile.lane === "research" || profile.lane === "build", where);
          assert.match(String(profile.adapter), /^[a-z0-9-]{1,40}$/, where);
          assert.ok(profile.model === null || typeof profile.model === "string", where);
          if (typeof profile.model === "string") {
            assert.match(profile.model, /^[A-Za-z0-9._:/-]{1,80}$/, where);
          }
          assert.equal(typeof profile.budgetPence, "number", where);
          assert.ok(
            Number.isInteger(profile.budgetPence) &&
              (profile.budgetPence as number) >= 0 &&
              (profile.budgetPence as number) <= 5000,
            where,
          );
          assert.equal(typeof profile.timeLimitSeconds, "number", where);
          assert.ok(
            Number.isInteger(profile.timeLimitSeconds) &&
              (profile.timeLimitSeconds as number) >= 60 &&
              (profile.timeLimitSeconds as number) <= 7200,
            where,
          );
          assert.ok(Array.isArray(profile.mayAskFor), where);
          const choices = profile.mayAskFor as unknown[];
          assert.equal(new Set(choices).size, choices.length, where);
          for (const choice of choices) {
            assert.ok(typeof choice === "string" && ASK_CHOICES.includes(choice), where);
          }
        }
        assert.ok(Array.isArray(body.errors), where);
        for (const error of body.errors as unknown[]) {
          assert.equal(typeof error, "string", where);
        }
      } else {
        assert.fail(`${where}: unexpected reply key`);
      }
    }
  }
});

test("the add-schedule form is valid and its refusal reaches the form model with its reason", async () => {
  const checked = checkScheduleForm(addForm);
  assert.equal(checked.ok, true);
  if (!checked.ok) throw new Error("expected a valid add form");
  assert.equal(checked.body.budgetPence, 150);

  const state = stateNamed("Schedules", "Save refused");
  const reply = state.replies["POST /api/schedules"];
  if (!reply || !("status" in reply)) throw new Error("expected a refusal reply");
  assert.ok(reply.status >= 400);
  exactKeys(reply.body, ["error"], state.state);
  const reason = (reply.body as { error: string }).error;

  await assert.rejects(addSchedule(checked.body, standIn(state.replies)), { message: reason });
  const form = await readAddForm(state);
  assert.equal(form.pending, false);
  assert.equal(form.reason, reason);
  assert.equal(form.surface.kind, "error");
  if (form.surface.kind !== "error") throw new Error("expected form error");
  assert.equal(form.surface.title, SCHEDULE_ADD_ERROR_TITLE);
  assert.equal(form.surface.reason, reason);
  assert.notEqual(form.surface.reason, SCHEDULE_ADD_ERROR_REASON);
  assert.doesNotMatch(form.surface.reason, /!/);
});

test("the add sheet states reach each form state the model can show", async () => {
  const invalid = checkScheduleForm(invalidForm);
  assert.equal(invalid.ok, false);
  if (invalid.ok) throw new Error("expected invalid made-up form");
  assert.ok(invalid.errors.title);
  assert.ok(invalid.errors.ask);
  assert.ok(invalid.errors.budget);
  assert.ok(invalid.errors.rule);

  const ready = await readAddForm(stateNamed("Schedules", "Ready to add"));
  assert.equal(ready.surface.kind, "ready");
  assert.equal(ready.pending, false);

  const saving = await readAddForm(stateNamed("Schedules", "Saving a schedule"));
  assert.equal(saving.surface.kind, "loading");
  assert.equal(saving.pending, true);

  const problems = await readAddForm(stateNamed("Schedules", "Form problems"));
  assert.equal(problems.surface.kind, "empty");
  if (problems.surface.kind !== "empty") throw new Error("expected empty form");
  assert.ok(problems.surface.errors.title);
  assert.ok(problems.surface.errors.ask);
  assert.ok(problems.surface.errors.budget);
  assert.ok(problems.surface.errors.rule);

  const offline = await readAddForm(stateNamed("Schedules", "Add sheet offline"));
  assert.equal(offline.surface.kind, "offline");
  if (offline.surface.kind !== "offline") throw new Error("expected offline form");
  assert.equal(offline.surface.title, "You're offline");
  assert.equal(offline.pending, false);
});

test("each schedule state's replies pass through the schedules reader and model to its named state", async () => {
  const expected: Record<string, string> = {
    Loading: "loading",
    None: "empty",
    One: "one",
    "A schedule, opened": "one",
    Several: "many",
    "No active schedules": "many",
    "Long titles": "one",
    "Ready to add": "one",
    "Save refused": "one",
    "Saving a schedule": "one",
    "Form problems": "one",
    "Add sheet offline": "offline",
    Error: "error",
    Offline: "offline",
  };
  for (const state of statesFor("Schedules")) {
    const read = await readSchedules(state);
    assert.equal(read.surface.kind, expected[state.state], state.state);
  }

  const loading = (await readSchedules(stateNamed("Schedules", "Loading"))).surface;
  assert.equal(loading.kind, "loading");
  if (loading.kind !== "loading") throw new Error("expected loading");
  assert.equal(loading.label, SCHEDULE_LOADING_LABEL);

  const none = (await readSchedules(stateNamed("Schedules", "None"))).surface;
  assert.equal(none.kind, "empty");
  if (none.kind !== "empty") throw new Error("expected empty");
  assert.equal(none.title, SCHEDULE_EMPTY_TITLE);
  assert.equal(none.body, SCHEDULE_EMPTY_BODY);
  assert.equal(none.count, 0);

  const one = await readSchedules(stateNamed("Schedules", "One"));
  assert.equal(one.rows?.length, 1);
  assert.equal(one.surface.kind, "one");
  if (one.surface.kind !== "one") throw new Error("expected one");
  assert.equal(one.surface.active.length, 1);
  assert.equal(one.surface.ended.length, 0);
  assert.equal(one.surface.count, 1);

  const noActive = await readSchedules(stateNamed("Schedules", "No active schedules"));
  assert.equal(noActive.surface.kind, "many");
  if (noActive.surface.kind !== "many") throw new Error("expected many");
  assert.equal(noActive.surface.active.length, 0);
  assert.equal(noActive.surface.ended.length, 2);
  assert.equal(noActive.surface.count, 0);

  const error = await readSchedules(stateNamed("Schedules", "Error"));
  assert.equal(error.surface.kind, "error");
  if (error.surface.kind !== "error") throw new Error("expected error");
  assert.equal(error.surface.title, SCHEDULE_ERROR_TITLE);
  assert.equal(error.surface.reason, "The schedules could not be loaded.");

  const offline = (await readSchedules(stateNamed("Schedules", "Offline"))).surface;
  assert.equal(offline.kind, "offline");
  if (offline.kind !== "offline") throw new Error("expected offline");
  assert.equal(offline.title, SCHEDULE_OFFLINE_TITLE);
  assert.equal(offline.body, SCHEDULE_OFFLINE_BODY);
  assert.equal(offline.why, SCHEDULE_OFFLINE_WHY);
});

test("the several schedules state keeps active and ended schedules apart with varied rules", async () => {
  const read = await readSchedules(stateNamed("Schedules", "Several"));
  const rows = read.rows ?? [];
  assert.equal(rows.length, 10);
  const active = rows.filter((row) => row.endedAt === null);
  const ended = rows.filter((row) => row.endedAt !== null);
  assert.equal(active.length, 8);
  assert.equal(ended.length, 2);
  assert.equal(active.filter((row) => row.paused).length, 1);
  assert.equal(new Set(rows.map((row) => row.rule)).size, 10);
  assert.ok(rows.some((row) => row.budgetPence === 0));
  assert.ok(rows.some((row) => row.lane === "build"));
  assert.ok(rows.some((row) => row.lane === "research"));
  for (const row of rows) {
    assert.ok(Date.parse(row.createdAt) < NOW.getTime());
    if (row.endedAt !== null) {
      assert.ok(Date.parse(row.createdAt) < Date.parse(row.endedAt));
      assert.ok(Date.parse(row.endedAt) < NOW.getTime());
    }
  }

  assert.equal(read.surface.kind, "many");
  if (read.surface.kind !== "many") throw new Error("expected many");
  assert.equal(read.surface.active.length, 8);
  assert.equal(read.surface.ended.length, 2);
  assert.equal(read.surface.count, 8);
  assert.ok(read.surface.active.some((entry) => entry.paused && entry.line === "Every 4 hours" && entry.badge === "Paused"));
  for (const entry of read.surface.ended) {
    assert.match(entry.line, / · ended$/);
  }
  assert.deepEqual(
    read.surface.ended.map((entry) => entry.schedule.id).sort(),
    [1, 2],
  );
});

test("each rules state's replies pass through the rules reader and model to its named state", async () => {
  const expected: Record<string, string> = {
    Loading: "loading",
    None: "empty",
    One: "one",
    Several: "many",
    "Long rule lines": "many",
    "Large limit": "many",
    "Rules refused": "error",
    Error: "error",
    Offline: "offline",
  };
  for (const state of statesFor("Model rules")) {
    const read = await readRules(state);
    assert.equal(read.surface.kind, expected[state.state], state.state);
  }

  const loading = (await readRules(stateNamed("Model rules", "Loading"))).surface;
  assert.equal(loading.kind, "loading");
  if (loading.kind !== "loading") throw new Error("expected loading");
  assert.equal(loading.label, RULES_LOADING_LABEL);

  const none = (await readRules(stateNamed("Model rules", "None"))).surface;
  assert.equal(none.kind, "empty");
  if (none.kind !== "empty") throw new Error("expected empty");
  assert.equal(none.title, RULES_EMPTY_TITLE);

  const one = (await readRules(stateNamed("Model rules", "One"))).surface;
  assert.equal(one.kind, "one");
  if (one.kind !== "one") throw new Error("expected one");
  assert.deepEqual(one.lines, ["Otherwise: the first allowed model."]);

  const several = (await readRules(stateNamed("Model rules", "Several"))).surface;
  assert.equal(several.kind, "many");
  if (several.kind !== "many") throw new Error("expected many");
  assert.equal(several.rules.length, 10);
  assert.equal(several.lines.length, 11);
  assert.deepEqual(several.lines.slice(0, 3), [
    "Research jobs under £2.50 use local-model",
    "Build jobs use small-model",
    "Any job uses large-model",
  ]);
  assert.equal(several.lines[10], "Otherwise: the first allowed model.");

  const longLines = (await readRules(stateNamed("Model rules", "Long rule lines"))).surface;
  assert.equal(longLines.kind, "many");
  if (longLines.kind !== "many") throw new Error("expected many");
  assert.ok(longLines.rules.some((line) => line.length > 60));

  const large = (await readRules(stateNamed("Model rules", "Large limit"))).surface;
  assert.equal(large.kind, "many");
  if (large.kind !== "many") throw new Error("expected many");
  assert.match(large.lines[0] ?? "", /£1250000\.00/);
  assert.ok(large.rules.length >= 1);

  const refused = (await readRules(stateNamed("Model rules", "Rules refused"))).surface;
  assert.equal(refused.kind, "error");
  if (refused.kind !== "error") throw new Error("expected error");
  assert.equal(refused.title, RULES_PROBLEM_TITLE);
  assert.match(refused.reason, /line 2: research jobs under £2\.50/);
  assert.match(refused.reason, /line 5: weekday mornings/);

  const error = (await readRules(stateNamed("Model rules", "Error"))).surface;
  assert.equal(error.kind, "error");
  if (error.kind !== "error") throw new Error("expected error");
  assert.equal(error.title, RULES_ERROR_TITLE);
  assert.equal(error.reason, "The model rules could not be loaded.");

  const offline = (await readRules(stateNamed("Model rules", "Offline"))).surface;
  assert.equal(offline.kind, "offline");
  if (offline.kind !== "offline") throw new Error("expected offline");
  assert.equal(offline.title, RULES_OFFLINE_TITLE);
  assert.equal(offline.body, RULES_OFFLINE_BODY);
  assert.equal(offline.why, RULES_OFFLINE_WHY);
});

test("each workers state's replies pass through the workers reader and model to its named state", async () => {
  const expected: Record<string, string> = {
    Loading: "loading",
    None: "empty",
    One: "one",
    Several: "many",
    "Some profiles refused": "many",
    "Long titles": "many",
    "Profile refused": "error",
    Error: "error",
    Offline: "offline",
  };
  for (const state of statesFor("Workers")) {
    const read = await readWorkers(state);
    assert.equal(read.surface.kind, expected[state.state], state.state);
  }

  const loading = (await readWorkers(stateNamed("Workers", "Loading"))).surface;
  assert.equal(loading.kind, "loading");
  if (loading.kind !== "loading") throw new Error("expected loading");
  assert.equal(loading.label, WORKERS_LOADING_LABEL);

  const none = (await readWorkers(stateNamed("Workers", "None"))).surface;
  assert.equal(none.kind, "empty");
  if (none.kind !== "empty") throw new Error("expected empty");
  assert.equal(none.title, WORKERS_EMPTY_TITLE);

  const one = (await readWorkers(stateNamed("Workers", "One"))).surface;
  assert.equal(one.kind, "one");
  if (one.kind !== "one") throw new Error("expected one");
  assert.equal(one.count, 1);
  assert.equal(one.research.length, 1);
  assert.equal(one.build.length, 0);
  assert.equal(one.research[0].title, "Cost checker");
  assert.equal(one.research[0].line, "small-model · up to £2.00 · 15 min");

  const several = (await readWorkers(stateNamed("Workers", "Several"))).surface;
  assert.equal(several.kind, "many");
  if (several.kind !== "many") throw new Error("expected many");
  assert.equal(several.count, 9);
  assert.equal(several.research.length, 5);
  assert.equal(several.build.length, 4);
  assert.deepEqual(
    several.research.map((row) => row.title),
    [
      "Boiler service checker",
      "Cost checker",
      "Delivery note reader",
      "Family week planner",
      "Quote reader",
    ],
  );
  assert.deepEqual(
    several.build.map((row) => row.title),
    [
      "Driveway quote checker",
      "Plasterboard estimator",
      "Site note taker",
      "Timber estimator",
    ],
  );
  assert.ok(several.research.some((row) => row.line.startsWith("model by rule")));
  assert.deepEqual(several.problems, []);

  const someRefused = (await readWorkers(stateNamed("Workers", "Some profiles refused"))).surface;
  assert.equal(someRefused.kind, "many");
  if (someRefused.kind !== "many") throw new Error("expected many");
  assert.equal(someRefused.count, 2);
  assert.equal(someRefused.research.length, 1);
  assert.equal(someRefused.build.length, 1);
  assert.deepEqual(someRefused.problems, [
    "Not loaded: bathroom-tile-estimator.json: role must be 1 to 40 characters on one line",
  ]);

  const long = (await readWorkers(stateNamed("Workers", "Long titles"))).surface;
  assert.equal(long.kind, "many");
  if (long.kind !== "many") throw new Error("expected many");
  const longRows = [...long.research, ...long.build];
  assert.ok(longRows.some((row) => row.title.length >= 35));
  assert.ok(longRows.some((row) => row.detail.split(" · ")[0]?.length > 40));

  const refused = (await readWorkers(stateNamed("Workers", "Profile refused"))).surface;
  assert.equal(refused.kind, "error");
  if (refused.kind !== "error") throw new Error("expected error");
  assert.equal(refused.title, WORKERS_PROBLEM_TITLE);
  assert.equal(refused.reason, "Not loaded: half-term-plan.json: not valid JSON");

  const error = (await readWorkers(stateNamed("Workers", "Error"))).surface;
  assert.equal(error.kind, "error");
  if (error.kind !== "error") throw new Error("expected error");
  assert.equal(error.title, WORKERS_ERROR_TITLE);
  assert.equal(error.reason, "The workers could not be loaded.");

  const offline = (await readWorkers(stateNamed("Workers", "Offline"))).surface;
  assert.equal(offline.kind, "offline");
  if (offline.kind !== "offline") throw new Error("expected offline");
  assert.equal(offline.title, WORKERS_OFFLINE_TITLE);
  assert.equal(offline.body, WORKERS_OFFLINE_BODY);
  assert.equal(offline.why, WORKERS_OFFLINE_WHY);
});

test("every made-up date is an ISO string near the 20th of December 2026 and the words are plain British English", () => {
  const iso = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
  for (const state of states) {
    assert.doesNotMatch(state.note ?? "", /!/, `${state.surface}: ${state.state}`);
    for (const [key, reply] of Object.entries(state.replies)) {
      if ("wait" in reply || "fail" in reply) continue;
      if (reply.status >= 400) {
        const reason = (reply.body as { error: string }).error;
        assert.doesNotMatch(reason, /!/);
        assert.ok(reason.trim().length > 0);
        continue;
      }
      if (key === "GET /api/schedules") {
        const rows = (reply.body as { schedules: ScheduleRow[] }).schedules;
        for (const row of rows) {
          assert.doesNotMatch(row.title, /!/, state.state);
          assert.doesNotMatch(row.ask, /!/, state.state);
          assert.match(row.createdAt, iso, state.state);
          assert.match(row.nextRunAt, iso, state.state);
          const created = Date.parse(row.createdAt);
          const next = Date.parse(row.nextRunAt);
          assert.ok(Number.isFinite(created), state.state);
          assert.ok(Number.isFinite(next), state.state);
          assert.ok(created >= FROM && created <= TO, `${state.state}: created is not near the 20th`);
          assert.ok(next >= FROM && next <= TO, `${state.state}: next run is not near the 20th`);
          assert.ok(next > NOW.getTime(), `${state.state}: next run is not ahead`);
          if (row.endedAt !== null) {
            assert.match(row.endedAt, iso, state.state);
            const ended = Date.parse(row.endedAt);
            assert.ok(Number.isFinite(ended), state.state);
            assert.ok(ended >= FROM && ended <= TO, `${state.state}: ended is not near the 20th`);
            assert.ok(ended > created, state.state);
            assert.ok(ended < NOW.getTime(), state.state);
          }
        }
      } else if (key === "GET /api/rules") {
        const body = reply.body as ModelRules;
        for (const rule of body.rules) {
          assert.doesNotMatch(rule.model, /!/, state.state);
          assert.ok(rule.model.length > 0, state.state);
        }
        for (const error of body.errors) {
          assert.doesNotMatch(error, /!/, state.state);
          assert.ok(error.trim().length > 0, state.state);
        }
      } else if (key === "GET /api/workers") {
        const body = reply.body as WorkersReply;
        for (const profile of body.profiles) {
          assert.doesNotMatch(profile.role, /!/, state.state);
          assert.ok(profile.role.trim().length > 0, state.state);
          if (profile.model !== null) {
            assert.doesNotMatch(profile.model, /!/, state.state);
          }
        }
        for (const error of body.errors) {
          assert.doesNotMatch(error, /!/, state.state);
          assert.ok(error.trim().length > 0, state.state);
        }
      }
    }
  }
});

// Signed out, nothing found and something waiting for a yes cannot happen on any settings sheet: signing out leaves for the Sign in surface, and these sheets have no search or approvals. A very large number cannot happen on Schedules or Workers because budgets stop at £50 and worker time limits at 2 hours; Model rules covers it with Large limit.
test("the gallery covers every kind of state, one lead, unique names, the replies each screen asks for and a different picture for every state", async () => {
  for (const surface of SURFACES) {
    const group = statesFor(surface);
    const names = group.map((state) => state.state);
    assert.equal(new Set(names).size, names.length, surface);

    const leads = group.filter((state) => state.lead === true);
    assert.equal(leads.length, 1, surface);
    assert.equal(leads[0]?.state, "Several", surface);
    assert.match(leads[0]?.note ?? "", /^[A-Z].*\.$/, surface);
    assert.doesNotMatch(leads[0]?.note ?? "", /!/, surface);
  }

  const expectedKinds: Record<string, Record<string, string>> = {
    Schedules: {
      Loading: "loading",
      None: "empty",
      One: "one",
      "A schedule, opened": "one",
      Several: "many",
      "No active schedules": "many",
      "Long titles": "one",
      "Ready to add": "one",
      "Save refused": "one",
      "Saving a schedule": "one",
      "Form problems": "one",
      "Add sheet offline": "offline",
      Error: "error",
      Offline: "offline",
    },
    "Model rules": {
      Loading: "loading",
      None: "empty",
      One: "one",
      Several: "many",
      "Long rule lines": "many",
      "Large limit": "many",
      "Rules refused": "error",
      Error: "error",
      Offline: "offline",
    },
    Workers: {
      Loading: "loading",
      None: "empty",
      One: "one",
      Several: "many",
      "Some profiles refused": "many",
      "Long titles": "many",
      "Profile refused": "error",
      Error: "error",
      Offline: "offline",
    },
  };
  for (const surface of SURFACES) {
    const kinds = new Set(Object.values(expectedKinds[surface]));
    for (const kind of ["loading", "empty", "one", "many", "error", "offline"]) {
      assert.ok(kinds.has(kind), `${surface}: ${kind}`);
    }
  }

  for (const special of [
    "A schedule, opened",
    "No active schedules",
    "Long titles",
    "Ready to add",
    "Save refused",
    "Saving a schedule",
    "Form problems",
    "Add sheet offline",
  ]) {
    assert.ok(statesFor("Schedules").some((state) => state.state === special), special);
  }
  for (const special of ["Long rule lines", "Large limit", "Rules refused"]) {
    assert.ok(statesFor("Model rules").some((state) => state.state === special), special);
  }
  for (const special of ["Some profiles refused", "Long titles", "Profile refused"]) {
    assert.ok(statesFor("Workers").some((state) => state.state === special), special);
  }

  const severalSchedules = await readSchedules(stateNamed("Schedules", "Several"));
  assert.ok((severalSchedules.rows?.length ?? 0) >= 8, "many schedules must scroll on a phone");
  const severalRules = await readRules(stateNamed("Model rules", "Several"));
  assert.ok((severalRules.surface.kind === "many" ? severalRules.surface.rules.length : 0) >= 8);
  const severalWorkers = await readWorkers(stateNamed("Workers", "Several"));
  assert.equal(severalWorkers.surface.kind, "many");
  if (severalWorkers.surface.kind === "many") {
    assert.ok(severalWorkers.surface.count >= 8, "many workers must scroll on a phone");
  }

  const longSchedule = await readSchedules(stateNamed("Schedules", "Long titles"));
  assert.ok((longSchedule.rows ?? []).some((row) => row.title.length > 60));
  const longRules = await readRules(stateNamed("Model rules", "Long rule lines"));
  assert.equal(longRules.surface.kind, "many");
  if (longRules.surface.kind === "many") {
    assert.ok(longRules.surface.rules.some((line) => line.length > 60));
  }
  const longWorkers = await readWorkers(stateNamed("Workers", "Long titles"));
  assert.equal(longWorkers.surface.kind, "many");
  if (longWorkers.surface.kind === "many") {
    const rows = [...longWorkers.surface.research, ...longWorkers.surface.build];
    assert.ok(rows.some((row) => row.title.length >= 35));
    assert.ok(rows.some((row) => row.detail.split(" · ")[0]?.length > 40));
  }
  const large = await readRules(stateNamed("Model rules", "Large limit"));
  assert.equal(large.surface.kind, "many");
  if (large.surface.kind === "many") {
    assert.ok(large.surface.lines.some((line) => line.includes("£1250000.00")));
  }

  const expectedKeys: Record<string, string[]> = {
    "Schedules / Save refused": ["GET /api/schedules", "POST /api/schedules"],
    "Schedules / Saving a schedule": ["GET /api/schedules", "POST /api/schedules"],
    "Schedules / Add sheet offline": ["GET /api/schedules", "POST /api/schedules"],
  };
  for (const state of states) {
    const expected = expectedKeys[`${state.surface} / ${state.state}`] ?? [
      `GET /api/${ENDPOINTS[state.surface as (typeof SURFACES)[number]]}`,
    ];
    assert.deepEqual(Object.keys(state.replies).sort(), [...expected].sort(), `${state.surface}: ${state.state}`);
  }

  const pictures = states.map((state) => JSON.stringify({
    surface: state.surface,
    replies: Object.entries(state.replies)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, reply]) => [key, "status" in reply ? [reply.status, reply.body] : reply]),
  }));
  assert.equal(new Set(pictures).size, states.length);
});

function sourceOf(name: string): string {
  return readFileSync(new URL(`../src/${name}.tsx`, import.meta.url), "utf8");
}

test("the schedules surface groups rows with true counts, wraps titles and opens a schedule in its sheet", () => {
  const source = sourceOf("schedules");
  assert.doesNotMatch(source, /<Empty\b/);
  assert.doesNotMatch(source, /danger-quiet/);
  assert.match(source, /<SectionHeader title="Schedules" count=\{count\} \/>/);
  assert.match(source, /<SectionHeader title="Ended" count=\{surface\.ended\.length\} \/>/);
  assert.match(source, /className="line-clamp-2 whitespace-normal break-words"/);
  assert.match(source, /\{surface\.kind === "empty" && \([\s\S]*?<ListGroup label="Schedules">[\s\S]*?<ListRow[\s\S]*?line=\{surface\.body\}/);
  assert.match(source, /\{surface\.kind === "offline" && \([\s\S]*?<ListGroup label="Schedules">[\s\S]*?<ListRow[\s\S]*?line=\{surface\.body\}/);
  assert.match(source, /<Button look="quiet" onClick=\{\(\) => setAdding\(true\)\}>Add a schedule<\/Button>/);
  assert.match(source, /onClick=\{\(\) => openSchedule\(schedule\)\}/);
  assert.match(source, /\{badge && <Tag>\{badge\}<\/Tag>\}/);
  assert.match(source, /<ChevronRight\b/);
  assert.match(source, /<ScheduleSheet\b/);
  assert.doesNotMatch(source, /trailing=\{\([\s\S]*?<Button/);
  assert.match(source, /Jobs that start by themselves/);
  assert.match(source, /SCHEDULE_NO_ACTIVE_TITLE/);

  const sheet = sourceOf("schedule-sheet");
  assert.match(sheet, /<Sheet\b/);
  assert.match(sheet, /state\.lines\.map/);
  assert.match(sheet, /state\.actionLabel/);
  assert.match(sheet, /state\.endLabel/);
  assert.match(sheet, /look="danger-quiet"/);
  assert.doesNotMatch(sheet, /wide look="danger-quiet"/);
  assert.match(sheet, /role="alert"/);
});

test("the model rules surface lists rules under a true count and keeps the fallback as a quiet line", () => {
  const source = sourceOf("rules");
  assert.doesNotMatch(source, /<Empty\b/);
  assert.match(source, /<SectionHeader title="Model rules" count=\{count\} \/>/);
  assert.match(source, /const count = loaded \? state\.rules\.length/);
  assert.match(source, /className="line-clamp-2 whitespace-normal break-words"/);
  assert.match(source, /\{state\.rules\.length > 0 && \([\s\S]*?<ListGroup label="Model rules">[\s\S]*?state\.rules\.map/);
  assert.match(source, /\{state\.otherwise\}/);
  assert.match(source, /state\.kind === 'empty' && \([\s\S]*?<ListGroup label="Model rules">[\s\S]*?<ListRow/);
  assert.match(source, /state\.kind === 'offline' && \([\s\S]*?<ListGroup label="Model rules">/);
  assert.match(source, /from the rules file on the Record machine/);
});

test("the workers surface groups research and build workers with true counts and labelled figures", () => {
  const source = sourceOf("workers");
  assert.doesNotMatch(source, /<Empty\b/);
  assert.match(source, /<SectionHeader title="Workers" count=\{count\} \/>/);
  assert.match(source, /<SectionHeader title="Research workers" count=\{state\.research\.length\} \/>/);
  assert.match(source, /<SectionHeader title="Build workers" count=\{state\.build\.length\} \/>/);
  assert.match(source, /line=\{row\.detail\}/);
  assert.doesNotMatch(source, /Research · \$\{row\.line\}/);
  assert.match(source, /className="line-clamp-2 whitespace-normal break-words"/);
  assert.match(source, /state\.kind === 'empty' && \([\s\S]*?<ListGroup label="Workers">/);
  assert.match(source, /state\.kind === 'offline' && \([\s\S]*?<ListGroup label="Workers">/);
  assert.match(source, /from the workers folder on the Record machine/);
});

test("each settings surface lists its design fixes at the top in at most eight lines", () => {
  for (const name of ["schedules", "rules", "workers"]) {
    const lines = sourceOf(name).split("\n").slice(0, 12).filter((line) => line.startsWith("// Design:"));
    assert.ok(lines.length >= 1, name);
    assert.ok(lines.length <= 8, name);
  }
});
