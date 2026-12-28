import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { states } from "../src/gallery/today-data.ts";
import { fetchFromGallery } from "../src/gallery/fake-fetch.ts";
import { api } from "../src/api.ts";
import { listApprovals } from "../src/work-api.ts";
import type { Approval } from "../src/work-api.ts";
import { getActivity, getBrief, getToday } from "../src/today-api.ts";
import type { ActivityEvent, FetchLike, Today as TodayData } from "../src/today-api.ts";
import { ACTIVITY_GROUP_TITLE, ACTIVITY_SHOW_ALL, activityGroup, activityRows } from "../src/activity-model.ts";
import { getPacks } from "../src/packs-api.ts";
import type { PackSummary } from "../src/packs-model.ts";
import { firstDayRows } from "../src/first-day-model.ts";
import type { FirstDayRow } from "../src/first-day-model.ts";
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
import type { Brief } from "../src/brief-model.ts";

type GalleryState = (typeof states)[number];
type Replies = GalleryState["replies"];
type Reply = Replies[string];

const STATE_NAMES = [
  "Loading", "First day", "Quiet day", "Just marked one done", "Busy day",
  "Back after two days", "Only promises", "Error", "Offline",
];

const REPLY_KEYS = [
  "GET /api/today",
  "GET /api/brief",
  "GET /api/approvals",
  "GET /api/jobs?filter=running",
  "GET /api/jobs?filter=needs-you",
  "GET /api/jobs?filter=finished",
  "GET /api/activity",
  "GET /api/packs",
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

async function loadFromReplies(replies: Replies): Promise<Loaded> {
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
    hasPacks: packCount === null ? undefined : packCount > 0,
  });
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
      new Date(),
    )
    : null;

  return {
    online,
    loading,
    error,
    lines,
    startHereRows,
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

test("the today gallery lists the nine named states with plain notes and reply keys", () => {
  assert.equal(states.length, 9);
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

test("the first day replies are empty and show the Start here row", async () => {
  const state = stateNamed("First day");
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
  assert.deepEqual(loaded.approvals, []);
  assert.deepEqual(loaded.jobs, []);
  assert.deepEqual(loaded.packs, []);
  assert.deepEqual(loaded.brief?.sections, []);
  assert.deepEqual(loaded.lines, []);

  const surface = surfaceFromLoaded(loaded);
  assert.equal(surface.kind, "empty");
  if (surface.kind !== "empty") throw new Error("expected empty");
  assert.equal(surface.startHereRows.length, 1);
  assert.equal(surface.startHereRows[0].key, "sample-pack");
  assert.equal(surface.startHereRows[0].title, "Load the sample pack");
  assert.equal(surface.startHereRows[0].go, "packs");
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
  assert.deepEqual(surface.startHereRows, []);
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
  const now = new Date();
  const todayKey = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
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
  assert.deepEqual(surface.startHereRows, []);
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

test("every made-up date is valid, relative to today and written in plain British words", async () => {
  for (const name of ["First day", "Quiet day", "Just marked one done", "Busy day", "Only promises"]) {
    const state = stateNamed(name);
    const loaded = await loadFromReplies(state.replies);
    assert.equal(loaded.error, null, name);

    const nowMs = Date.now();
    for (const approval of loaded.approvals ?? []) {
      assert.ok(Number.isFinite(Date.parse(approval.createdAt)), name);
      assert.ok(Number.isFinite(Date.parse(approval.expiresAt)), name);
      assert.ok(Date.parse(approval.expiresAt) > nowMs, name);
      assert.doesNotMatch(approval.reason, /!/, name);
    }
    for (const job of loaded.jobs ?? []) {
      assert.ok(Number.isFinite(Date.parse(job.createdAt)), name);
      if (job.startedAt !== null) assert.ok(Number.isFinite(Date.parse(job.startedAt)), name);
      if (job.endedAt !== null) assert.ok(Number.isFinite(Date.parse(job.endedAt)), name);
      assert.doesNotMatch(job.title, /!/, name);
    }
    for (const commitment of loaded.today?.commitments ?? []) {
      if (commitment.due !== null) {
        assert.match(commitment.due, /^\d{4}-\d{2}-\d{2}$/, name);
        const [year, month, day] = commitment.due.split("-").map(Number);
        const date = new Date(year, month - 1, day);
        assert.equal(date.getFullYear(), year, name);
        assert.equal(date.getMonth(), month - 1, name);
        assert.equal(date.getDate(), day, name);
      }
      assert.doesNotMatch(commitment.text, /!/, name);
    }
    for (const failed of loaded.today?.failed ?? []) {
      assert.ok(Number.isFinite(Date.parse(failed.endedAt)), name);
    }
    if (loaded.brief !== null) {
      assert.ok(Number.isFinite(Date.parse(loaded.brief.madeAt)), name);
      assert.doesNotMatch(loaded.brief.headline, /!/, name);
      for (const section of loaded.brief.sections) {
        assert.doesNotMatch(section.title, /!/, name);
        for (const line of section.lines) assert.doesNotMatch(line, /!/, name);
      }
    }
    for (const pack of loaded.packs ?? []) {
      assert.ok(Number.isFinite(Date.parse(pack.lastImported)), name);
    }
  }
});
