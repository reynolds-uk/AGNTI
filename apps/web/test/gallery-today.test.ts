import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { LOADED_AT, states } from "../src/gallery/today-data.ts";
import { fetchFromGallery } from "../src/gallery/fake-fetch.ts";
import { api } from "../src/api.ts";
import { listApprovals } from "../src/work-api.ts";
import type { Approval } from "../src/work-api.ts";
import { getActivity, getBrief, getToday } from "../src/today-api.ts";
import type { ActivityEvent, FetchLike, Today as TodayData } from "../src/today-api.ts";
import { ACTIVITY_GROUP_TITLE, ACTIVITY_SHOW_ALL, activityGroup, activityRows } from "../src/activity-model.ts";
import { getPacks } from "../src/packs-api.ts";
import type { PackSummary } from "../src/packs-model.ts";
import { firstDayFinished, firstDayProgress, firstDayRows } from "../src/first-day-model.ts";
import type { FirstDayFacts, FirstDayRow } from "../src/first-day-model.ts";
import {
  TODAY_BRIEF_LOADING_LABEL,
  TODAY_ERROR_TITLE,
  TODAY_LOADING_LABEL,
  TODAY_OFFLINE_BODY,
  TODAY_OFFLINE_TITLE,
  TODAY_OFFLINE_WHY,
  todayGroups,
  todayLines,
  todaySurface,
} from "../src/today-model.ts";
import type { TodayLine, TodaySurfaceState } from "../src/today-model.ts";
import type { JobRow } from "../src/work-model.ts";
import { briefView } from "../src/brief-model.ts";
import type { Brief } from "../src/brief-model.ts";

type GalleryState = (typeof states)[number];
type Replies = GalleryState["replies"];
type Reply = Replies[string];

const NOW = new Date("2026-12-26T08:00:00.000Z");

const STATE_NAMES = [
  "Loading",
  "First day, nothing done",
  "First day, one step done",
  "First day, all done",
  "Nothing needs you", "Quiet day", "Waiting for your yes",
  "The factory needs you",
  "Just marked one done", "Busy day", "Long titles", "Large amounts",
  "Back after two days", "Only promises", "Brief did not load", "Error", "Offline",
];

const EXPECTED_KINDS: Record<string, TodaySurfaceState["kind"]> = {
  Loading: "loading",
  "First day, nothing done": "empty",
  "First day, one step done": "empty",
  "First day, all done": "empty",
  "Nothing needs you": "empty",
  "Quiet day": "one",
  "Waiting for your yes": "one",
  "The factory needs you": "one",
  "Just marked one done": "one",
  "Busy day": "many",
  "Long titles": "many",
  "Large amounts": "many",
  "Back after two days": "empty",
  "Only promises": "many",
  "Brief did not load": "one",
  Error: "error",
  Offline: "offline",
};

const REPLY_KEYS = [
  "GET /api/today",
  "GET /api/brief",
  "GET /api/approvals",
  "GET /api/jobs?filter=running",
  "GET /api/jobs?filter=needs-you",
  "GET /api/jobs?filter=finished",
  "GET /api/activity",
  "GET /api/packs",
  "GET /api/factory",
];

const DONE_ACTION_KEY = "POST /api/records/611/done";
const ACTION_ITEM_FIELDS = [
  "id", "kind", "text", "origin", "passage", "importedAt", "retractedAt", "source",
];
const ACTION_FIELDS = ["item", "undoUntil"];

const TODAY_FIELDS = ["approvals", "needsYou", "failed", "running", "stuck", "commitments"];
const TODAY_APPROVAL_FIELDS = ["id", "jobTitle", "amountPence", "expiresAt"];
const TODAY_JOB_FIELDS = ["id", "title"];
const TODAY_FAILED_FIELDS = ["id", "title", "endedAt"];
const TODAY_STUCK_FIELDS = ["id", "title", "minutes"];
const TODAY_COMMITMENT_FIELDS = ["id", "text", "due"];
const BRIEF_FIELDS = ["headline", "sections", "madeAt"];
const BRIEF_SECTION_FIELDS = ["title", "lines"];
const APPROVALS_FIELDS = ["approvals"];
const APPROVAL_FIELDS = ["id", "jobId", "jobTitle", "amountPence", "reason", "createdAt", "expiresAt"];
const JOBS_FIELDS = ["jobs"];
const JOB_FIELDS = [
  "id",
  "title",
  "lane",
  "status",
  "spentPence",
  "budgetPence",
  "model",
  "lastStep",
  "verdict",
  "createdAt",
  "startedAt",
  "endedAt",
];
const PACKS_FIELDS = ["packs"];
const PACK_FIELDS = ["name", "files", "items", "lastImported"];

interface Loaded {
  online: boolean;
  loading: boolean;
  error: string | null;
  lines: TodayLine[] | null;
  startHereRows: FirstDayRow[];
  firstDay: { progress: string; finished: boolean };
  brief: Brief | null;
  briefLoading: boolean;
  briefError: string | null;
  today: TodayData | null;
  approvals: Approval[] | null;
  jobs: JobRow[] | null;
  activity: ActivityEvent[] | null;
  packs: PackSummary[] | null;
}

function stateNamed(name: string): GalleryState {
  const found = states.find((item) => item.state === name);
  if (!found) throw new Error(`missing today gallery state: ${name}`);
  return found;
}

function fetchLike(replies: Replies): FetchLike {
  return (url, init) => fetchFromGallery(replies, url, init);
}

function standIn(replies: Replies): typeof fetch {
  return ((input: RequestInfo | URL, init?: RequestInit) =>
    fetchFromGallery(replies, input, init)) as typeof fetch;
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

function messageOf(error: unknown): string {
  return error instanceof Error && error.message ? error.message : "Unknown error.";
}

async function loadFromReplies(replies: Replies, facts: FirstDayFacts = {}): Promise<Loaded> {
  const online = !Object.values(replies).some((reply) => "fail" in reply);
  const original = globalThis.fetch;
  globalThis.fetch = standIn(replies);
  const reads = fetchLike(replies);

  let approvals: Approval[] | null = null;
  let jobs: JobRow[] | null = null;
  let today: TodayData | null = null;
  let error: string | null = null;
  let brief: Brief | null = null;
  let briefError: string | null = null;
  let briefLoading = true;
  let activity: ActivityEvent[] | null = null;
  let packs: PackSummary[] | null = null;

  try {
    const loadBrief = getBrief(reads)
      .then((data) => {
        brief = data;
      })
      .catch((cause) => {
        briefError = messageOf(cause);
      })
      .finally(() => {
        briefLoading = false;
      });

    const load = Promise.all([
      listApprovals(reads),
      api.jobs("running"),
      api.jobs("needs-you"),
      api.jobs("finished"),
      getToday(reads),
    ])
      .then(([waiting, running, needsYou, finished, summary]) => {
        approvals = waiting;
        jobs = [...running.jobs, ...needsYou.jobs, ...finished.jobs];
        today = summary;
      })
      .catch((cause) => {
        error = messageOf(cause);
      });

    const loadActivity = getActivity(reads)
      .then((reply) => {
        activity = reply.events;
      })
      .catch(() => {
        // The screen leaves the group out when activity cannot be read.
      });

    const loadPacks = getPacks(reads)
      .then((list) => {
        packs = list;
      })
      .catch(() => {
        // The real screen leaves the count unknown when packs fail, so it stays omitted.
      });

    await Promise.all([loadBrief, load, loadActivity, loadPacks]);
  } finally {
    globalThis.fetch = original;
  }

  const packCount = packs === null ? null : packs.length;
  const startHereRows = firstDayRows({
    hasNotes: facts.hasNotes,
    hasAddedNotes: facts.hasAddedNotes,
    hasPacks: packCount === null ? facts.hasPacks : packCount > 0,
    hasQuestions: facts.hasQuestions,
    hasAsked: facts.hasAsked,
    hasPasskey: facts.hasPasskey,
  });
  const firstDay = {
    progress: firstDayProgress({
      hasNotes: facts.hasNotes,
      hasAddedNotes: facts.hasAddedNotes,
      hasPacks: packCount === null ? facts.hasPacks : packCount > 0,
      hasQuestions: facts.hasQuestions,
      hasAsked: facts.hasAsked,
      hasPasskey: facts.hasPasskey,
    }),
    finished: firstDayFinished({
      hasNotes: facts.hasNotes,
      hasAddedNotes: facts.hasAddedNotes,
      hasPacks: packCount === null ? facts.hasPacks : packCount > 0,
      hasQuestions: facts.hasQuestions,
      hasAsked: facts.hasAsked,
      hasPasskey: facts.hasPasskey,
    }),
  };
  const loading = (approvals === null || jobs === null || today === null) && !error;
  const lines = approvals !== null && jobs !== null && today !== null
    ? todayLines(
      {
        approvals,
        jobs,
        stuck: today.stuck,
        commitments: today.commitments.map((commitment) => ({
          ...commitment,
          due: commitment.due ?? null,
        })),
      },
      NOW,
    )
    : null;

  return {
    online,
    loading,
    error,
    lines,
    startHereRows,
    firstDay,
    brief,
    briefLoading,
    briefError,
    today,
    approvals,
    jobs,
    activity,
    packs,
  };
}

function surfaceFromLoaded(loaded: Loaded): TodaySurfaceState {
  return todaySurface({
    online: loaded.online,
    loading: loaded.loading,
    error: loaded.error,
    lines: loaded.lines,
    startHereRows: loaded.startHereRows,
    brief: loaded.brief,
    briefLoading: loaded.briefLoading,
    briefError: loaded.briefError,
  });
}

async function surfaceFor(state: GalleryState): Promise<TodaySurfaceState> {
  if (Object.values(state.replies).some((reply) => "wait" in reply)) {
    return todaySurface({
      online: true,
      loading: true,
      error: null,
      lines: null,
      startHereRows: firstDayRows({}),
      brief: null,
      briefLoading: true,
      briefError: null,
    });
  }
  return surfaceFromLoaded(await loadFromReplies(state.replies));
}

function isNullableString(value: unknown): boolean {
  return value === null || typeof value === "string";
}

function validateToday(body: unknown, label: string): void {
  exactKeys(body, TODAY_FIELDS, label);
  const record = body as Record<string, unknown>;
  for (const listName of ["approvals", "needsYou", "failed", "running", "stuck", "commitments"]) {
    assert.ok(Array.isArray(record[listName]), `${label}: ${listName}`);
  }
  for (const value of record.approvals as unknown[]) {
    exactKeys(value, TODAY_APPROVAL_FIELDS, label);
    const entry = value as Record<string, unknown>;
    assert.equal(typeof entry.id, "string", label);
    assert.equal(typeof entry.jobTitle, "string", label);
    assert.equal(typeof entry.amountPence, "number", label);
    assert.equal(typeof entry.expiresAt, "string", label);
  }
  for (const listName of ["needsYou", "running"]) {
    for (const value of record[listName] as unknown[]) {
      exactKeys(value, TODAY_JOB_FIELDS, label);
      const entry = value as Record<string, unknown>;
      assert.equal(typeof entry.id, "string", label);
      assert.equal(typeof entry.title, "string", label);
    }
  }
  for (const value of record.failed as unknown[]) {
    exactKeys(value, TODAY_FAILED_FIELDS, label);
    const entry = value as Record<string, unknown>;
    assert.equal(typeof entry.id, "string", label);
    assert.equal(typeof entry.title, "string", label);
    assert.equal(typeof entry.endedAt, "string", label);
  }
  for (const value of record.stuck as unknown[]) {
    exactKeys(value, TODAY_STUCK_FIELDS, label);
    const entry = value as Record<string, unknown>;
    assert.equal(typeof entry.id, "string", label);
    assert.equal(typeof entry.title, "string", label);
    assert.equal(typeof entry.minutes, "number", label);
  }
  for (const value of record.commitments as unknown[]) {
    exactKeys(value, TODAY_COMMITMENT_FIELDS, label);
    const entry = value as Record<string, unknown>;
    assert.equal(typeof entry.id, "number", label);
    assert.equal(typeof entry.text, "string", label);
    assert.ok(isNullableString(entry.due), label);
  }
}

function validateBrief(body: unknown, label: string): void {
  exactKeys(body, BRIEF_FIELDS, label);
  const record = body as Record<string, unknown>;
  assert.equal(typeof record.headline, "string", label);
  assert.equal(typeof record.madeAt, "string", label);
  assert.ok(Array.isArray(record.sections), label);
  for (const value of record.sections as unknown[]) {
    exactKeys(value, BRIEF_SECTION_FIELDS, label);
    const section = value as Record<string, unknown>;
    assert.equal(typeof section.title, "string", label);
    assert.ok(Array.isArray(section.lines), label);
    for (const line of section.lines as unknown[]) {
      assert.equal(typeof line, "string", label);
    }
  }
}

function validateApprovals(body: unknown, label: string): void {
  exactKeys(body, APPROVALS_FIELDS, label);
  const approvals = (body as { approvals: unknown }).approvals;
  assert.ok(Array.isArray(approvals), label);
  for (const value of approvals) {
    exactKeys(value, APPROVAL_FIELDS, label);
    const entry = value as Record<string, unknown>;
    assert.equal(typeof entry.id, "string", label);
    assert.equal(typeof entry.jobId, "string", label);
    assert.equal(typeof entry.jobTitle, "string", label);
    assert.equal(typeof entry.amountPence, "number", label);
    assert.equal(typeof entry.reason, "string", label);
    assert.equal(typeof entry.createdAt, "string", label);
    assert.equal(typeof entry.expiresAt, "string", label);
  }
}

function validateJobs(body: unknown, label: string): void {
  exactKeys(body, JOBS_FIELDS, label);
  const jobs = (body as { jobs: unknown }).jobs;
  assert.ok(Array.isArray(jobs), label);
  for (const value of jobs) {
    exactKeys(value, JOB_FIELDS, label);
    const entry = value as Record<string, unknown>;
    assert.equal(typeof entry.id, "string", label);
    assert.equal(typeof entry.title, "string", label);
    assert.ok(entry.lane === "research" || entry.lane === "build", label);
    assert.ok(
      typeof entry.status === "string" &&
        ["queued", "running", "needs-you", "passed", "failed", "stopping", "stopped"].includes(entry.status),
      label,
    );
    assert.equal(typeof entry.spentPence, "number", label);
    assert.equal(typeof entry.budgetPence, "number", label);
    assert.ok(isNullableString(entry.model), label);
    assert.ok(isNullableString(entry.lastStep), label);
    assert.ok(isNullableString(entry.verdict), label);
    assert.equal(typeof entry.createdAt, "string", label);
    assert.ok(isNullableString(entry.startedAt), label);
    assert.ok(isNullableString(entry.endedAt), label);
  }
}

const ACTIVITY_KINDS = [
  "added", "imported", "job-finished", "job-stopped", "approval-asked", "backup",
];

function validateActivity(body: unknown, label: string): void {
  exactKeys(body, ["events"], label);
  const events = (body as { events: unknown }).events;
  assert.ok(Array.isArray(events), label);
  for (const value of events) {
    exactKeys(value, ["at", "kind", "title", "project", "opens"], label);
    const entry = value as Record<string, unknown>;
    assert.ok(Number.isFinite(Date.parse(entry.at as string)), label);
    assert.ok(ACTIVITY_KINDS.includes(entry.kind as string), label);
    assert.equal(typeof entry.title, "string", label);
    assert.ok((entry.title as string).length > 0, label);
    assert.ok(isNullableString(entry.project), label);
    assert.ok(isNullableString(entry.opens), label);
    assert.doesNotMatch(entry.title as string, /!/, label);
  }
}


function validateFactory(body: unknown, label: string): void {
  assert.ok(typeof body === "object" && body !== null && !Array.isArray(body), label);
  const entry = body as Record<string, unknown>;
  assert.equal(typeof entry.on, "boolean", label);
  if (entry.on === false) {
    exactKeys(entry, ["on"], label);
    return;
  }
  if ("problem" in entry) {
    exactKeys(entry, ["on", "problem"], label);
    assert.equal(typeof entry.problem, "string", label);
    return;
  }
  exactKeys(entry, ["on", "status"], label);
  const status = entry.status as Record<string, unknown>;
  assert.ok(typeof status === "object" && status !== null && !Array.isArray(status), label);
  exactKeys(status, ["updatedAt", "loop", "today", "tasks", "needsYou"], label);
  assert.equal(typeof status.updatedAt, "string", label);
  assert.ok(["running", "paused", "stopped"].includes(status.loop as string), label);
  const today = status.today as Record<string, unknown>;
  assert.ok(typeof today === "object" && today !== null && !Array.isArray(today), label);
  exactKeys(today, ["passed", "failed"], label);
  assert.equal(typeof today.passed, "number", label);
  assert.equal(typeof today.failed, "number", label);
  assert.ok(Array.isArray(status.tasks), label);
  assert.ok(Array.isArray(status.needsYou), label);
  for (const need of status.needsYou as unknown[]) {
    exactKeys(need, ["task", "reason", "at"], label);
    const entryNeed = need as Record<string, unknown>;
    assert.equal(typeof entryNeed.task, "string", label);
    assert.equal(typeof entryNeed.reason, "string", label);
    assert.equal(typeof entryNeed.at, "string", label);
  }
}

function validatePacks(body: unknown, label: string): void {
  exactKeys(body, PACKS_FIELDS, label);
  const packs = (body as { packs: unknown }).packs;
  assert.ok(Array.isArray(packs), label);
  for (const value of packs) {
    exactKeys(value, PACK_FIELDS, label);
    const entry = value as Record<string, unknown>;
    assert.equal(typeof entry.name, "string", label);
    assert.equal(typeof entry.files, "number", label);
    assert.ok(typeof entry.files === "number" && entry.files >= 0, label);
    assert.equal(typeof entry.items, "number", label);
    assert.ok(typeof entry.items === "number" && entry.items >= 0, label);
    assert.equal(typeof entry.lastImported, "string", label);
  }
}

test("the today gallery lists the named states with plain notes and reply keys", () => {
  assert.equal(states.length, 17);
  assert.equal(states.every((state) => state.surface === "Today"), true);
  assert.deepEqual(states.map((state) => state.state), STATE_NAMES);
  for (const state of states) {
    assert.equal(typeof state.note, "string", state.state);
    assert.match(state.note ?? "", /^[A-Z].*\.$/, state.state);
    assert.doesNotMatch(state.note ?? "", /!/, state.state);
    const expected = state.state === "Just marked one done"
      ? [...REPLY_KEYS, DONE_ACTION_KEY].sort()
      : [...REPLY_KEYS].sort();
    assert.deepEqual(Object.keys(state.replies).sort(), expected, state.state);
  }
});

test("the loading state leaves every reader waiting and the model loading", async () => {
  const state = stateNamed("Loading");
  for (const reply of Object.values(state.replies)) {
    assert.equal("wait" in reply, true, state.state);
  }
  const reads = fetchLike(state.replies);
  assert.equal(await outcome(getToday(reads)), "pending");
  assert.equal(await outcome(getBrief(reads)), "pending");
  assert.equal(await outcome(listApprovals(reads)), "pending");
  assert.equal(await outcome(getPacks(reads)), "pending");

  const surface = await surfaceFor(state);
  assert.equal(surface.kind, "loading");
  if (surface.kind !== "loading") throw new Error("expected loading");
  assert.equal(surface.label, TODAY_LOADING_LABEL);
  assert.deepEqual(surface.brief, { kind: "loading", label: TODAY_BRIEF_LOADING_LABEL });
});

test("the first day nothing-done state is empty and shows Start here with no step done", async () => {
  const state = stateNamed("First day, nothing done");
  const loaded = await loadFromReplies(state.replies, state.firstDayFacts);
  assert.equal(loaded.error, null);
  assert.deepEqual(loaded.today, {
    approvals: [],
    needsYou: [],
    failed: [],
    running: [],
    stuck: [],
    commitments: [],
  });
  assert.deepEqual(loaded.approvals, []);
  assert.deepEqual(loaded.jobs, []);
  assert.deepEqual(loaded.packs, []);
  assert.deepEqual(loaded.brief?.sections, []);
  assert.deepEqual(loaded.lines, []);

  const surface = surfaceFromLoaded(loaded);
  assert.equal(surface.kind, "empty");
  if (surface.kind !== "empty") throw new Error("expected empty");
  assert.equal(surface.startHereRows.length, 4);
  assert.deepEqual(surface.startHereRows.map((row) => row.title), [
    "Add your first note",
    "Look around with the sample",
    "Ask a question",
    "Set up Face ID or Touch ID",
  ]);
  assert.equal(surface.startHereRows[0]?.go, "capture");
  assert.equal(surface.startHereRows[0]?.done, false);
  assert.equal(surface.startHereRows[0]?.next, true);
  assert.equal(surface.startHereRows[3]?.optional, true);
  assert.equal(surface.startHereRows.filter((row) => row.next).length, 1);
  assert.equal(loaded.firstDay?.progress, "0 of 3 first steps done");
  assert.equal(loaded.firstDay?.finished, false);
});

test("the first day one-step and all-done states count and finish the three steps", async () => {
  const one = stateNamed("First day, one step done");
  const loadedOne = await loadFromReplies(one.replies, one.firstDayFacts);
  assert.equal(loadedOne.error, null);
  assert.deepEqual(loadedOne.lines, []);
  assert.ok((loadedOne.packs?.length ?? 0) > 0);
  assert.deepEqual(loadedOne.startHereRows.map((row) => row.done), [false, true, false, false]);
  assert.equal(loadedOne.startHereRows[0]?.next, true);
  assert.equal(loadedOne.firstDay?.progress, "1 of 3 first steps done");
  assert.equal(loadedOne.firstDay?.finished, false);
  const surfaceOne = surfaceFromLoaded(loadedOne);
  assert.equal(surfaceOne.kind, "empty");
  if (surfaceOne.kind !== "empty") throw new Error("expected empty");
  assert.equal(surfaceOne.startHereRows[1]?.done, true);

  const all = stateNamed("First day, all done");
  const loadedAll = await loadFromReplies(all.replies, all.firstDayFacts);
  assert.equal(loadedAll.error, null);
  assert.deepEqual(loadedAll.lines, []);
  assert.ok((loadedAll.packs?.length ?? 0) > 0);
  assert.deepEqual(loadedAll.startHereRows.slice(0, 3).map((row) => row.done), [true, true, true]);
  assert.equal(loadedAll.firstDay?.progress, "3 of 3 first steps done");
  assert.equal(loadedAll.firstDay?.finished, true);
  const surfaceAll = surfaceFromLoaded(loadedAll);
  assert.equal(surfaceAll.kind, "empty");
  if (surfaceAll.kind !== "empty") throw new Error("expected empty");
  assert.equal(surfaceAll.startHereRows[0]?.done, true);
});

test("nothing needs you is empty with a pack loaded and no Start here row", async () => {
  const state = stateNamed("Nothing needs you");
  const loaded = await loadFromReplies(state.replies);
  assert.equal(loaded.error, null);
  assert.deepEqual(loaded.today, {
    approvals: [],
    needsYou: [],
    failed: [],
    running: [],
    stuck: [],
    commitments: [],
  });
  assert.ok((loaded.packs?.length ?? 0) > 0);
  assert.deepEqual(loaded.lines, []);
  assert.equal(loaded.startHereRows[1]?.done, true);
  assert.equal(loaded.startHereRows[0]?.next, true);

  const surface = surfaceFromLoaded(loaded);
  assert.equal(surface.kind, "empty");
  if (surface.kind !== "empty") throw new Error("expected empty");
  assert.deepEqual(surface.startHereRows, loaded.startHereRows);
});

test("a quiet day reads one promise due today and reaches the one state", async () => {
  const state = stateNamed("Quiet day");
  const loaded = await loadFromReplies(state.replies);
  assert.equal(loaded.error, null);
  assert.equal(loaded.today?.commitments.length, 1);
  assert.equal(loaded.approvals?.length, 0);
  assert.equal(loaded.jobs?.length, 0);
  assert.ok((loaded.packs?.length ?? 0) > 0);
  assert.ok((loaded.lines?.length ?? 0) === 1);
  assert.equal(loaded.lines?.[0]?.detail, "Due today");
  assert.equal(loaded.lines?.[0]?.group, "due");

  const surface = surfaceFromLoaded(loaded);
  assert.equal(surface.kind, "one");
  if (surface.kind !== "one") throw new Error("expected one");
  assert.equal(surface.lines.length, 1);
  assert.equal(surface.startHereRows[1]?.done, true);
  assert.equal(surface.startHereRows[0]?.next, true);
});

test("waiting for your yes shows one approval with its amount and no promises", async () => {
  const state = stateNamed("Waiting for your yes");
  const loaded = await loadFromReplies(state.replies);
  assert.equal(loaded.error, null);
  assert.equal(loaded.approvals?.length, 1);
  assert.equal(loaded.today?.needsYou.length, 1);
  assert.equal(loaded.today?.needsYou[0]?.id, loaded.approvals?.[0]?.jobId);
  assert.equal(loaded.today?.commitments.length, 0);

  const surface = surfaceFromLoaded(loaded);
  assert.equal(surface.kind, "one");
  if (surface.kind !== "one") throw new Error("expected one");
  assert.equal(surface.lines.length, 1);
  assert.equal(surface.lines[0]?.group, "yes");
  assert.equal(surface.lines[0]?.figure, "£125.00");
});

test("a busy day has three things needing you, two stuck jobs and five promises with one overdue", async () => {
  const state = stateNamed("Busy day");
  const loaded = await loadFromReplies(state.replies);
  assert.equal(loaded.error, null);
  assert.equal(loaded.approvals?.length, 3);
  assert.equal(loaded.today?.approvals.length, 3);
  assert.equal(loaded.today?.needsYou.length, 3);
  assert.equal(loaded.today?.stuck.length, 2);
  assert.equal(loaded.today?.commitments.length, 5);
  assert.equal(loaded.jobs?.filter((job) => job.status === "needs-you").length, 3);

  const needsYouJobs = loaded.jobs?.filter((job) => job.status === "needs-you") ?? [];
  for (const approval of loaded.approvals ?? []) {
    assert.ok(needsYouJobs.some((job) => job.id === approval.jobId), approval.jobId);
    assert.ok(needsYouJobs.some((job) => job.title === approval.jobTitle), approval.jobTitle);
  }
  for (const stuck of loaded.today?.stuck ?? []) {
    assert.ok(loaded.jobs?.some((job) => job.id === stuck.id && job.status === "running"), stuck.id);
  }

  const pad = (value: number) => String(value).padStart(2, "0");
  const todayKey = `${NOW.getFullYear()}-${pad(NOW.getMonth() + 1)}-${pad(NOW.getDate())}`;
  const overdue = (loaded.today?.commitments ?? []).filter(
    (commitment) => commitment.due !== null && commitment.due < todayKey,
  );
  assert.equal(overdue.length, 1);

  assert.ok((loaded.lines?.length ?? 0) > 1);
  const groups = todayGroups(loaded.lines ?? []);
  assert.deepEqual(groups.map((group) => group.title), [
    "Needs your yes",
    "Stuck",
    "Due",
    "Coming up",
    "No date",
  ]);
  assert.deepEqual(groups.map((group) => group.lines.length), [3, 2, 2, 2, 1]);
  assert.equal(groups[2]?.lines.some((line) => line.overdue), true);
  assert.equal(groups[2]?.lines.every((line) => line.overdue || line.detail === "Due today"), true);
  assert.equal(groups[3]?.lines.every((line) => line.detail?.startsWith("Due ") === true), true);
  assert.equal(groups[4]?.folded, true);
  assert.ok(groups[0]?.lines.some((line) => line.title.length > 40));
  const surface = surfaceFromLoaded(loaded);
  assert.equal(surface.kind, "many");
  if (surface.kind !== "many") throw new Error("expected many");
  assert.ok(surface.lines.length > 1);
  assert.equal(surface.startHereRows[1]?.done, true);
  assert.equal(surface.startHereRows[0]?.next, true);
});

test("every gallery brief headline naming things needing a yes matches its Needs your yes group", async () => {
  const numbers: Record<string, number> = {
    one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  };
  for (const state of states) {
    const reply = state.replies["GET /api/brief"];
    if (!reply || !("status" in reply) || reply.status >= 400) continue;
    const headline = (reply.body as { headline?: unknown }).headline;
    if (typeof headline !== "string") continue;
    const match = /\b(one|two|three|four|five|six|seven|eight|nine|ten|\d+)\s+things?\b.*\byes\b/i.exec(headline);
    if (!match) continue;
    const raw = match[1].toLowerCase();
    const expected = /^\d+$/.test(raw) ? Number(raw) : numbers[raw];
    const loaded = await loadFromReplies(state.replies);
    const group = todayGroups(loaded.lines ?? []).find((entry) => entry.title === "Needs your yes");
    assert.equal(group?.lines.length ?? 0, expected, `${state.state}: ${headline}`);
  }
});

test("long titles state has long job and promise names that wrap", async () => {
  const state = stateNamed("Long titles");
  const loaded = await loadFromReplies(state.replies);
  assert.equal(loaded.error, null);
  assert.ok((loaded.lines ?? []).some((line) => line.group === "yes" && line.title.length > 60));
  assert.ok((loaded.lines ?? []).some((line) => line.group === "stuck" && line.title.length > 60));
  assert.ok((loaded.lines ?? []).some((line) => line.group === "due" && line.title.length > 60));
  const surface = surfaceFromLoaded(loaded);
  assert.equal(surface.kind, "many");
});

test("large amounts state shows a very large approval figure and a long stuck time", async () => {
  const state = stateNamed("Large amounts");
  const loaded = await loadFromReplies(state.replies);
  assert.equal(loaded.error, null);
  const lines = loaded.lines ?? [];
  assert.ok(lines.some((line) => line.group === "yes" && line.figure === "£1250000.00"));
  assert.ok(lines.some((line) => line.group === "stuck" && line.detail === "Running for 8 days"));
  const surface = surfaceFromLoaded(loaded);
  assert.equal(surface.kind, "many");
});

test("an only-promises day shows no approvals or stuck group and one overdue promise", async () => {
  const state = stateNamed("Only promises");
  const loaded = await loadFromReplies(state.replies);
  assert.equal(loaded.error, null);
  assert.equal(loaded.approvals?.length, 0);
  assert.equal(loaded.today?.stuck.length, 0);
  assert.equal(loaded.today?.commitments.length, 2);
  assert.ok((loaded.packs?.length ?? 0) > 0);

  const lines = loaded.lines ?? [];
  assert.equal(lines.length, 2);
  const groups = todayGroups(lines);
  assert.deepEqual(groups.map((group) => group.title), ["Due"]);
  assert.equal(groups[0]?.lines.filter((line) => line.overdue).length, 1);
  assert.equal(surfaceFromLoaded(loaded).kind, "many");
});

test("brief did not load keeps the lists working while the brief shows its error and retry", async () => {
  const state = stateNamed("Brief did not load");
  const loaded = await loadFromReplies(state.replies);
  assert.equal(loaded.error, null);
  assert.ok((loaded.lines?.length ?? 0) > 0);
  assert.equal(typeof loaded.briefError, "string");
  assert.ok((loaded.briefError ?? "").length > 0);
  assert.equal(loaded.brief, null);

  const surface = surfaceFromLoaded(loaded);
  assert.equal(surface.kind, "one");
  if (surface.kind !== "one") throw new Error("expected one");
  assert.equal(surface.brief.kind, "error");
  if (surface.brief.kind !== "error") throw new Error("expected a brief error");
  assert.equal(surface.brief.title, "The brief did not load");
  assert.ok(surface.brief.reason.length > 0);
});

test("just marked one done has a promise to act on, its done reply and the action in Since you last looked", async () => {
  const state = stateNamed("Just marked one done");
  const loaded = await loadFromReplies(state.replies);
  assert.equal(loaded.error, null);
  assert.equal(loaded.today?.commitments.length, 1);
  assert.equal(loaded.today?.commitments[0]?.id, 611);
  assert.equal(loaded.brief?.headline, "Nothing needs you this morning.");
  const activity = activityRows(loaded.activity ?? []);
  assert.ok(activity.some((row) => row.title.includes("Marked done: Send the signed quote")));

  const action = state.replies[DONE_ACTION_KEY];
  assert.ok(action && "status" in action);
  if (!action || !("status" in action)) throw new Error("expected the done reply");
  assert.equal(action.status, 201);
  const body = action.body as { item: { kind: string; text: string }; undoUntil: string };
  assert.equal(body.item.kind, "fact");
  assert.match(body.item.text, /^Marked done: /);
  assert.ok(Number.isFinite(Date.parse(body.undoUntil)));

  const path = fileURLToPath(new URL("../src/gallery/today-entries.tsx", import.meta.url));
  const source = readFileSync(path, "utf8");
  assert.match(source, /Just marked one done/);
  assert.match(source, /PROMISE_DONE_LABEL/);
  assert.match(source, /aria-label/);
});

test("back after two days shows five changes with plain times and Show all for the rest", async () => {
  const state = stateNamed("Back after two days");
  const loaded = await loadFromReplies(state.replies);
  assert.equal(loaded.error, null);
  assert.deepEqual(loaded.lines, []);
  assert.equal(loaded.activity?.length, 8);

  const group = activityGroup(loaded.activity ?? []);
  assert.ok(group !== null);
  assert.equal(group.title, ACTIVITY_GROUP_TITLE);
  assert.equal(group.rows.length, 5);
  assert.equal(group.total, 8);
  assert.equal(group.more, 3);
  assert.equal(ACTIVITY_SHOW_ALL, "Show all");
  for (const row of group.rows) {
    assert.match(row.detail, /\b\d{1,2}:\d{2}\b/, row.detail);
    assert.ok(row.words.startsWith(row.title));
  }
  assert.equal(activityRows(loaded.activity ?? []).length, 8);
  assert.equal(activityGroup([]), null);
});

test("the error replies reach the error state with plain server words", async () => {
  const state = stateNamed("Error");
  for (const reply of Object.values(state.replies)) {
    assert.equal("status" in reply, true, state.state);
    if (!("status" in reply)) throw new Error("expected status reply");
    assert.ok(reply.status >= 400);
  }

  const loaded = await loadFromReplies(state.replies);
  assert.equal(loaded.today, null);
  assert.equal(loaded.jobs, null);
  assert.equal(loaded.approvals, null);
  assert.ok(typeof loaded.error === "string" && loaded.error.length > 0);
  assert.doesNotMatch(loaded.error ?? "", /!/);
  assert.ok(typeof loaded.briefError === "string" && loaded.briefError.length > 0);

  const surface = surfaceFromLoaded(loaded);
  assert.equal(surface.kind, "error");
  if (surface.kind !== "error") throw new Error("expected error");
  assert.equal(surface.title, TODAY_ERROR_TITLE);
  assert.equal(surface.reason, loaded.error);
  assert.equal(surface.brief.kind, "error");
});

test("the offline replies fail and reach the offline state", async () => {
  const state = stateNamed("Offline");
  for (const reply of Object.values(state.replies)) {
    assert.equal("fail" in reply, true, state.state);
  }
  const reads = fetchLike(state.replies);
  await assert.rejects(getToday(reads), (error: unknown) =>
    error instanceof TypeError && error.message === "Failed to fetch");
  await assert.rejects(getBrief(reads), (error: unknown) =>
    error instanceof TypeError && error.message === "Failed to fetch");

  const loaded = await loadFromReplies(state.replies);
  assert.equal(loaded.online, false);
  assert.ok(typeof loaded.error === "string" && loaded.error.length > 0);

  const surface = surfaceFromLoaded(loaded);
  assert.equal(surface.kind, "offline");
  if (surface.kind !== "offline") throw new Error("expected offline");
  assert.equal(surface.title, TODAY_OFFLINE_TITLE);
  assert.equal(surface.body, TODAY_OFFLINE_BODY);
  assert.equal(surface.why, TODAY_OFFLINE_WHY);
  assert.equal(surface.why, "You're offline");
});

test("every reply holds only fields its reader knows and every field it needs", () => {
  for (const state of states) {
    for (const [key, reply] of Object.entries(state.replies)) {
      const label = `${state.state}: ${key}`;
      if ("wait" in reply || "fail" in reply) continue;
      assert.equal(typeof reply.status, "number", label);
      if (reply.status >= 400) {
        exactKeys(reply.body, ["error"], label);
        const error = (reply.body as { error: unknown }).error;
        assert.equal(typeof error, "string", label);
        assert.ok(error.length > 0, label);
        continue;
      }
      assert.equal(reply.status, key === DONE_ACTION_KEY ? 201 : 200, label);
      switch (key) {
        case "GET /api/today":
          validateToday(reply.body, label);
          break;
        case "GET /api/brief":
          validateBrief(reply.body, label);
          break;
        case "GET /api/approvals":
          validateApprovals(reply.body, label);
          break;
        case "GET /api/jobs?filter=running":
        case "GET /api/jobs?filter=needs-you":
        case "GET /api/jobs?filter=finished":
          validateJobs(reply.body, label);
          break;
        case "GET /api/activity":
          validateActivity(reply.body, label);
          break;
        case "GET /api/packs":
          validatePacks(reply.body, label);
          break;
        case "GET /api/factory":
          validateFactory(reply.body, label);
          break;
        case DONE_ACTION_KEY: {
          exactKeys(reply.body, ACTION_FIELDS, label);
          const body = reply.body as Record<string, unknown>;
          assert.equal(typeof body.undoUntil, "string", label);
          assert.ok(Number.isFinite(Date.parse(body.undoUntil as string)), label);
          exactKeys(body.item, ACTION_ITEM_FIELDS, label);
          const item = body.item as Record<string, unknown>;
          assert.equal(typeof item.id, "number", label);
          assert.equal(item.kind, "fact", label);
          assert.equal(typeof item.text, "string", label);
          assert.equal(item.retractedAt, null, label);
          break;
        }
        default:
          assert.fail(`unexpected reply key: ${key}`);
      }
    }
  }
});

// Signed out and nothing found cannot happen here: signing out leaves for the Sign in surface, and Today has no search.
test("the gallery covers every kind of state, one lead, unique names, the replies each screen asks for and a different picture for every state", async () => {
  const names = states.map((state) => state.state);
  assert.equal(new Set(names).size, names.length);

  const leads = states.filter((state) => state.lead === true);
  assert.equal(leads.length, 1);
  assert.equal(leads[0]?.state, "Busy day");

  const kinds = new Set(Object.values(EXPECTED_KINDS));
  for (const kind of ["loading", "empty", "one", "many", "error", "offline"]) {
    assert.ok(kinds.has(kind as TodaySurfaceState["kind"]), kind);
  }
  for (const special of [
    "Nothing needs you",
    "Waiting for your yes",
    "The factory needs you",
    "Just marked one done",
    "Long titles",
    "Large amounts",
    "Back after two days",
    "Only promises",
    "Brief did not load",
  ]) {
    assert.ok(names.includes(special), special);
  }

  const busy = await loadFromReplies(stateNamed("Busy day").replies);
  assert.ok((busy.lines?.length ?? 0) >= 8, "many items must be enough to scroll on a phone");

  const todaySource = readFileSync(
    new URL("../src/screens/Today.tsx", import.meta.url),
    "utf8",
  );
  assert.match(todaySource, /<ErrorState[\s\S]*?onRetry=\{\(\) => void load\(\)\}/);

  for (const state of states) {
    const expected = state.state === "Just marked one done"
      ? [...REPLY_KEYS, DONE_ACTION_KEY].sort()
      : [...REPLY_KEYS].sort();
    assert.deepEqual(Object.keys(state.replies).sort(), expected, state.state);
  }

  for (const state of states) {
    const surface = await surfaceFor(state);
    assert.equal(surface.kind, EXPECTED_KINDS[state.state], state.state);
  }

  const pictures = states.map((state) => JSON.stringify(
    Object.entries(state.replies)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, reply]) => [key, "status" in reply ? [reply.status, reply.body] : reply]),
  ));
  assert.equal(new Set(pictures).size, states.length);
});

test("the today gallery keeps its own clock so every state stays on its made-up day", () => {
  const entriesPath = fileURLToPath(new URL("../src/gallery/today-entries.tsx", import.meta.url));
  const entriesSource = readFileSync(entriesPath, "utf8");
  const dataPath = fileURLToPath(new URL("../src/gallery/today-data.ts", import.meta.url));
  const dataSource = readFileSync(dataPath, "utf8");
  assert.doesNotMatch(entriesSource, /\bnew Date\(\s*\)/);
  assert.match(entriesSource, /<Today[\s\S]*?now=\{LOADED_AT\}/);
  assert.match(dataSource, /export const LOADED_AT = new Date\(/);
  assert.equal(LOADED_AT instanceof Date, true);
  assert.equal(Number.isFinite(LOADED_AT.getTime()), true);

  const todaySource = readFileSync(
    new URL("../src/screens/Today.tsx", import.meta.url),
    "utf8",
  );
  assert.match(todaySource, /now\?: Date/);

  const busy = stateNamed("Busy day");
  const reply = busy.replies["GET /api/brief"];
  assert.ok(reply && "status" in reply && reply.status === 200);
  const brief = reply.body as Brief;
  assert.equal(brief.madeAt, LOADED_AT.toISOString());
  assert.equal(briefView(brief, LOADED_AT).stale, false);
});

test("every made-up date is an ISO string near the 20th of December 2026 and the words are plain British English", async () => {
  const from = Date.parse("2026-12-14T00:00:00.000Z");
  const to = Date.parse("2026-12-27T00:00:00.000Z");
  const iso = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
  const checkIso = (value: string, label: string) => {
    assert.match(value, iso, label);
    const time = Date.parse(value);
    assert.equal(Number.isFinite(time), true, label);
    assert.ok(time >= from && time <= to, label);
  };

  for (const state of states) {
    if (state.state === "Loading" || state.state === "Offline") continue;
    const loaded = await loadFromReplies(state.replies);
    const label = state.state;
    assert.ok(loaded.error === null || label === "Error", label);
    if (label === "Error") continue;

    for (const approval of loaded.approvals ?? []) {
      checkIso(approval.createdAt, `${label}: ${approval.id} created`);
      checkIso(approval.expiresAt, `${label}: ${approval.id} expires`);
      assert.ok(Date.parse(approval.expiresAt) > NOW.getTime(), label);
      assert.doesNotMatch(approval.reason, /!/, label);
    }
    for (const job of loaded.jobs ?? []) {
      checkIso(job.createdAt, `${label}: ${job.id} created`);
      if (job.startedAt !== null) checkIso(job.startedAt, `${label}: ${job.id} started`);
      if (job.endedAt !== null) checkIso(job.endedAt, `${label}: ${job.id} ended`);
      assert.doesNotMatch(job.title, /!/, label);
    }
    for (const commitment of loaded.today?.commitments ?? []) {
      if (commitment.due !== null) {
        assert.match(commitment.due, /^\d{4}-\d{2}-\d{2}$/, label);
        const [year, month, day] = commitment.due.split("-").map(Number);
        const date = new Date(year, month - 1, day);
        assert.equal(date.getFullYear(), year, label);
        assert.equal(date.getMonth(), month - 1, label);
        assert.equal(date.getDate(), day, label);
        const dueTime = Date.parse(commitment.due);
        assert.ok(dueTime >= from && dueTime <= to, label);
      }
      assert.doesNotMatch(commitment.text, /!/, label);
    }
    for (const failed of loaded.today?.failed ?? []) {
      checkIso(failed.endedAt, `${label}: ${failed.id} ended`);
    }
    if (loaded.brief !== null) {
      checkIso(loaded.brief.madeAt, `${label}: brief made`);
      assert.doesNotMatch(loaded.brief.headline, /!/, label);
      for (const section of loaded.brief.sections) {
        assert.doesNotMatch(section.title, /!/, label);
        for (const line of section.lines) assert.doesNotMatch(line, /!/, label);
      }
    }
    for (const event of loaded.activity ?? []) {
      checkIso(event.at, `${label}: ${event.title} at`);
      assert.doesNotMatch(event.title, /!/, label);
    }
    for (const pack of loaded.packs ?? []) {
      checkIso(pack.lastImported, `${label}: ${pack.name} imported`);
      assert.doesNotMatch(pack.name, /!/, label);
    }
  }
});
