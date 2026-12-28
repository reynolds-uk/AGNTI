import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { filters, states } from "../src/gallery/work-data.ts";
import { fetchFromGallery } from "../src/gallery/fake-fetch.ts";
import { api } from "../src/api.ts";
import { listApprovals } from "../src/work-api.ts";
import type { FetchLike } from "../src/work-api.ts";
import { listSchedules } from "../src/schedules-api.ts";
import { money } from "../src/dates.ts";
import { spendSummary } from "../src/spend-model.ts";
import { counts, needsYouCount, openingFilter, spentToday, workSurface } from "../src/work-model.ts";
import type { JobRow, WorkSurfaceInput, WorkSurfaceState } from "../src/work-model.ts";
import type { Approval } from "../src/work-api.ts";

type GalleryState = (typeof states)[number];
type Replies = GalleryState["replies"];
type Reply = Replies[string];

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

const APPROVAL_FIELDS = [
  "id",
  "jobId",
  "jobTitle",
  "amountPence",
  "reason",
  "createdAt",
  "expiresAt",
];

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

const NOW = new Date("2026-12-26T08:00:00.000Z");
const REPLY_KEYS = [
  "GET /api/jobs?filter=running",
  "GET /api/jobs?filter=needs-you",
  "GET /api/jobs?filter=finished",
  "GET /api/approvals",
  "GET /api/schedules",
  "GET /api/spend",
];

const SPEND_FIELDS = ["monthPence", "jobs", "from", "top", "ceilingPence"];
const SPEND_JOB_FIELDS = ["id", "title", "spentPence"];

const EXPECTED_KINDS: Record<string, WorkSurfaceState["kind"]> = {
  Loading: "loading",
  "Nothing yet": "empty",
  "Nothing waits on you": "empty",
  "Nothing finished yet": "empty",
  "One job running": "one",
  "Waiting for your yes": "one",
  "A job over its budget": "one",
  "Spending, no limit": "one",
  "Spending, near the limit": "one",
  "Many jobs": "many",
  "Finished jobs": "many",
  "Long titles": "one",
  "Large amounts": "one",
  "A full day": "many",
  Error: "error",
  Offline: "offline",
};

function stateNamed(name: string): GalleryState {
  const found = states.find((item) => item.state === name);
  if (!found) throw new Error(`missing work gallery state: ${name}`);
  return found;
}

function standIn(replies: Replies): FetchLike {
  return (url, init) => fetchFromGallery(replies, url, init);
}

async function outcome(promise: Promise<unknown>): Promise<string> {
  return Promise.race([
    promise.then(() => "settled", () => "rejected"),
    Promise.resolve("pending"),
  ]);
}

interface Loaded {
  jobs: JobRow[] | null;
  approvals: Approval[] | null;
  error: string | null;
}

async function readState(replies: Replies): Promise<Loaded> {
  const fetchFn = standIn(replies);
  const original = globalThis.fetch;
  globalThis.fetch = fetchFn as typeof fetch;
  try {
    const [running, needsYou, finished, waiting] = await Promise.all([
      api.jobs("running"),
      api.jobs("needs-you"),
      api.jobs("finished"),
      listApprovals(fetchFn),
    ]);
    await listSchedules(fetchFn);
    return {
      jobs: [...running.jobs, ...needsYou.jobs, ...finished.jobs],
      approvals: waiting,
      error: null,
    };
  } catch (error) {
    return {
      jobs: null,
      approvals: null,
      error: error instanceof Error && error.message ? error.message : "Unknown error.",
    };
  } finally {
    globalThis.fetch = original;
  }
}

async function loadedFor(name: string): Promise<{ jobs: JobRow[]; approvals: Approval[] }> {
  const loaded = await readState(stateNamed(name).replies);
  assert.equal(loaded.error, null, name);
  assert.ok(loaded.jobs !== null, name);
  assert.ok(loaded.approvals !== null, name);
  return { jobs: loaded.jobs, approvals: loaded.approvals };
}

async function surfaceFor(state: GalleryState): Promise<WorkSurfaceState> {
  const replies = state.replies;
  if (Object.values(replies).some((reply) => "wait" in reply)) {
    return workSurface({
      online: true,
      loading: true,
      error: null,
      jobs: null,
      approvals: null,
      filter: "running",
    });
  }
  const online = !Object.values(replies).some((reply) => "fail" in reply);
  const loaded = await readState(replies);
  const filter = filters[state.state] ?? openingFilter(loaded.jobs, loaded.approvals);
  const input: WorkSurfaceInput = {
    online,
    loading: false,
    error: loaded.error,
    jobs: loaded.jobs,
    approvals: loaded.approvals,
    filter,
  };
  return workSurface(input);
}

function exactKeys(value: unknown, expected: string[], label: string): void {
  assert.ok(typeof value === "object" && value !== null && !Array.isArray(value), label);
  assert.deepEqual(
    Object.keys(value as Record<string, unknown>).sort(),
    [...expected].sort(),
    label,
  );
}

test("the work gallery lists the named states with plain notes and reply keys", () => {
  assert.ok(states.length >= 14);
  assert.equal(states.every((state) => state.surface === "Work"), true);
  const names = states.map((state) => state.state);
  for (const required of Object.keys(EXPECTED_KINDS)) {
    assert.ok(names.includes(required), required);
  }
  for (const state of states) {
    assert.ok(typeof state.note === "string" && state.note.length > 0, state.state);
    assert.doesNotMatch(state.note ?? "", /!/, state.state);
    const keys = Object.keys(state.replies);
    assert.ok(keys.length >= 4, state.state);
    for (const key of keys) {
      assert.match(key, /^GET \/api\//, key);
    }
  }
});

test("the loading state leaves the readers waiting and the model loading", async () => {
  const state = stateNamed("Loading");
  for (const reply of Object.values(state.replies)) {
    assert.equal("wait" in reply, true, state.state);
  }

  assert.equal(await outcome(listApprovals(standIn(state.replies))), "pending");

  const surface = await surfaceFor(state);
  assert.equal(surface.kind, "loading");
  if (surface.kind !== "loading") throw new Error("expected loading");
  assert.equal(surface.label, "Loading jobs");
});

test("nothing yet parses empty lists and reaches the empty state", async () => {
  const loaded = await loadedFor("Nothing yet");
  assert.deepEqual(loaded.jobs, []);
  assert.deepEqual(loaded.approvals, []);

  const surface = await surfaceFor(stateNamed("Nothing yet"));
  assert.equal(surface.kind, "empty");
  if (surface.kind !== "empty") throw new Error("expected empty");
  assert.equal(surface.filter, "running");
});

test("one job running shows one running job with spend so far", async () => {
  const loaded = await loadedFor("One job running");
  assert.equal(loaded.jobs.length, 1);
  const only = loaded.jobs[0];
  assert.equal(only.status, "running");
  assert.ok(only.spentPence > 0);
  assert.ok(only.spentPence < only.budgetPence);
  assert.ok(only.lastStep && only.lastStep.length > 0);
  assert.deepEqual(loaded.approvals, []);

  const surface = await surfaceFor(stateNamed("One job running"));
  assert.equal(surface.kind, "one");
  if (surface.kind !== "one") throw new Error("expected one");
  assert.equal(surface.rows.length, 1);
  assert.equal(surface.rows[0].id, only.id);
  assert.ok(spentToday(loaded.jobs, NOW) > 0);
});

test("a full day has two approvals, three running jobs, six verdicts and one stopped job", async () => {
  const loaded = await loadedFor("A full day");
  const running = loaded.jobs.filter((job) => job.status === "running");
  const waiting = loaded.jobs.filter((job) => job.status === "needs-you");
  const finished = loaded.jobs.filter((job) => job.status === "passed" || job.status === "failed");
  const stopped = loaded.jobs.filter((job) => job.status === "stopped");

  assert.equal(loaded.approvals.length, 2);
  assert.equal(waiting.length, 2);
  assert.equal(running.length, 3);
  assert.equal(finished.length, 6);
  assert.equal(stopped.length, 1);

  for (const approval of loaded.approvals) {
    assert.ok(approval.jobTitle.length > 0);
    assert.ok(approval.amountPence > 0);
    assert.ok(approval.reason.length > 0);
    assert.ok(Date.parse(approval.expiresAt) > NOW.getTime());
    assert.ok(waiting.some((job) => job.id === approval.jobId));
  }
  for (const job of running) {
    assert.ok(job.startedAt !== null);
    assert.equal(job.endedAt, null);
    assert.ok(job.spentPence > 0);
    assert.ok(job.budgetPence > 0);
    assert.ok(job.lastStep && job.lastStep.length > 0);
  }
  for (const job of finished) {
    assert.ok(job.verdict && job.verdict.length > 0);
    assert.ok(job.spentPence > 0);
    assert.ok(job.budgetPence > 0);
    assert.ok(job.startedAt !== null);
    assert.ok(job.endedAt !== null);
  }
  assert.equal(stopped[0].endedAt !== null, true);
  assert.equal(stopped[0].verdict, null);

  assert.deepEqual(counts(loaded.jobs), { running: 3, "needs-you": 2, finished: 7 });
  assert.equal(needsYouCount(loaded.jobs, loaded.approvals), 2, "each waiting job counts once");
  assert.ok(spentToday(loaded.jobs, NOW) > 0);

  const surface = await surfaceFor(stateNamed("A full day"));
  assert.equal(surface.kind, "many");
  if (surface.kind !== "many") throw new Error("expected many");
  assert.equal(surface.filter, "needs-you");
  assert.equal(surface.approvals.length, 2);
  assert.equal(surface.rows.length, 0, "both jobs are shown as the approvals they ask for");
  assert.equal(surface.filter, openingFilter(loaded.jobs, loaded.approvals));

  const runningSurface = workSurface({
    online: true,
    loading: false,
    error: null,
    jobs: loaded.jobs,
    approvals: loaded.approvals,
    filter: "running",
  });
  assert.equal(runningSurface.kind, "many");
  if (runningSurface.kind !== "many") throw new Error("expected many");
  assert.equal(runningSurface.rows.length, 3);
});

test("a job over its budget reaches the one state with spend above the limit", async () => {
  const loaded = await loadedFor("A job over its budget");
  assert.equal(loaded.jobs.length, 1);
  const over = loaded.jobs[0];
  assert.equal(over.status, "running");
  assert.ok(over.budgetPence > 0);
  assert.ok(over.spentPence > over.budgetPence);
  assert.deepEqual(loaded.approvals, []);

  const surface = await surfaceFor(stateNamed("A job over its budget"));
  assert.equal(surface.kind, "one");
  if (surface.kind !== "one") throw new Error("expected one");
  assert.ok(surface.rows[0].spentPence > surface.rows[0].budgetPence);
});

test("the error replies reach the error state with plain server words", async () => {
  const state = stateNamed("Error");
  for (const reply of Object.values(state.replies)) {
    assert.equal("status" in reply, true, state.state);
    if (!("status" in reply)) throw new Error("expected a status reply");
    assert.ok(reply.status >= 400);
    exactKeys(reply.body, ["error"], `${state.state} error body`);
    const words = (reply.body as { error: unknown }).error;
    assert.equal(typeof words, "string");
    assert.ok(typeof words === "string" && words.length > 0);
  }

  const loaded = await readState(state.replies);
  assert.equal(loaded.jobs, null);
  assert.equal(loaded.approvals, null);
  assert.ok(typeof loaded.error === "string" && loaded.error.length > 0);
  assert.doesNotMatch(loaded.error ?? "", /!/);

  const surface = await surfaceFor(state);
  assert.equal(surface.kind, "error");
  if (surface.kind !== "error") throw new Error("expected error");
  assert.equal(surface.reason, loaded.error);
  assert.equal(surface.title, "Couldn't load jobs");
});

test("the offline replies fail and reach the offline state", async () => {
  const state = stateNamed("Offline");
  for (const reply of Object.values(state.replies)) {
    assert.equal("fail" in reply, true, state.state);
  }

  const loaded = await readState(state.replies);
  assert.equal(loaded.jobs, null);
  assert.equal(loaded.approvals, null);
  assert.ok(typeof loaded.error === "string" && loaded.error.length > 0);

  const surface = await surfaceFor(state);
  assert.equal(surface.kind, "offline");
  if (surface.kind !== "offline") throw new Error("expected offline");
  assert.equal(surface.why, "You're offline");
  assert.match(surface.body, /online/);
});

test("every reply holds only fields its reader knows and every field it needs", () => {
  for (const state of states) {
    for (const [key, reply] of Object.entries(state.replies)) {
      const label = `${state.state}: ${key}`;
      if ("wait" in reply || "fail" in reply) continue;
      assert.equal(typeof reply.status, "number", label);
      if (reply.status >= 400) {
        exactKeys(reply.body, ["error"], label);
        assert.equal(typeof (reply.body as { error: unknown }).error, "string", label);
        continue;
      }
      if (key.startsWith("GET /api/jobs?filter=")) {
        exactKeys(reply.body, ["jobs"], label);
        const jobs = (reply.body as { jobs: unknown }).jobs;
        assert.ok(Array.isArray(jobs), label);
        for (const job of jobs) exactKeys(job, JOB_FIELDS, label);
      } else if (key === "GET /api/approvals") {
        exactKeys(reply.body, ["approvals"], label);
        const approvals = (reply.body as { approvals: unknown }).approvals;
        assert.ok(Array.isArray(approvals), label);
        for (const approval of approvals) exactKeys(approval, APPROVAL_FIELDS, label);
      } else if (key === "GET /api/schedules") {
        exactKeys(reply.body, ["schedules"], label);
        const schedules = (reply.body as { schedules: unknown }).schedules;
        assert.ok(Array.isArray(schedules), label);
        for (const schedule of schedules) exactKeys(schedule, SCHEDULE_FIELDS, label);
      } else if (key === "GET /api/spend") {
        exactKeys(reply.body, SPEND_FIELDS, label);
        const spend = reply.body as Record<string, unknown>;
        assert.equal(typeof spend.monthPence, "number", label);
        assert.ok(Number.isSafeInteger(spend.monthPence) && (spend.monthPence as number) >= 0, label);
        assert.equal(typeof spend.jobs, "number", label);
        assert.ok(Number.isSafeInteger(spend.jobs) && (spend.jobs as number) >= 0, label);
        assert.equal(typeof spend.from, "string", label);
        assert.match(spend.from as string, /^\d{4}-\d{2}-\d{2}$/, label);
        assert.ok(spend.ceilingPence === null || (
          typeof spend.ceilingPence === "number" &&
          Number.isSafeInteger(spend.ceilingPence) &&
          spend.ceilingPence >= 0
        ), label);
        assert.ok(Array.isArray(spend.top) && spend.top.length <= 3, label);
        for (const job of spend.top as unknown[]) {
          exactKeys(job, SPEND_JOB_FIELDS, label);
          const row = job as Record<string, unknown>;
          assert.equal(typeof row.id, "string", label);
          assert.equal(typeof row.title, "string", label);
          assert.equal(typeof row.spentPence, "number", label);
          assert.ok(Number.isSafeInteger(row.spentPence) && (row.spentPence as number) >= 0, label);
        }
      } else {
        assert.fail(`unexpected reply key: ${key}`);
      }
    }
  }
});

test("every state passes through the readers and model to the state it is named for", async () => {
  for (const state of states) {
    assert.ok(Object.hasOwn(EXPECTED_KINDS, state.state), state.state);
    const surface = await surfaceFor(state);
    assert.equal(surface.kind, EXPECTED_KINDS[state.state], state.state);
  }
});

// Signed out and nothing found cannot happen on Work: signing out leaves for the Sign in surface, and Work has no search.
test("the gallery covers every kind of state, one lead, unique names, the replies each screen asks for and a different picture for every state", async () => {
  const names = states.map((state) => state.state);
  assert.equal(new Set(names).size, names.length);

  const leads = states.filter((state) => state.lead === true);
  assert.equal(leads.length, 1);
  assert.equal(leads[0]?.state, "A full day");

  const kinds = new Set(Object.values(EXPECTED_KINDS));
  for (const kind of ["loading", "empty", "one", "many", "error", "offline"]) {
    assert.ok(kinds.has(kind as WorkSurfaceState["kind"]), kind);
  }
  for (const special of [
    "Nothing waits on you",
    "Nothing finished yet",
    "Waiting for your yes",
    "A job over its budget",
    "Many jobs",
    "Finished jobs",
    "Long titles",
    "Large amounts",
  ]) {
    assert.ok(names.includes(special), special);
  }

  const many = await loadedFor("Many jobs");
  assert.ok(many.jobs.length >= 8, "many jobs must be enough to scroll on a phone");

  const long = await loadedFor("Long titles");
  assert.ok(long.jobs.some((job) => job.title.length > 60), "a long job title must wrap");
  assert.ok(long.approvals.some((approval) => approval.jobTitle.length > 60), "a long approval title must wrap");

  const large = await loadedFor("Large amounts");
  assert.ok(
    large.approvals.some((approval) => approval.amountPence >= 100000000),
    "an approval must show a very large amount in pounds",
  );

  for (const state of states) {
    assert.match(state.note ?? "", /^[A-Z].*\.$/, state.state);
    assert.doesNotMatch(state.note ?? "", /!/, state.state);
    assert.deepEqual(Object.keys(state.replies).sort(), [...REPLY_KEYS].sort(), state.state);
  }

  for (const state of states) {
    const surface = await surfaceFor(state);
    assert.equal(surface.kind, EXPECTED_KINDS[state.state], state.state);
  }

  const pictures = states.map((state) => JSON.stringify({
    filter: filters[state.state] ?? null,
    replies: Object.entries(state.replies)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, reply]) => [key, "status" in reply ? [reply.status, reply.body] : reply]),
  }));
  assert.equal(new Set(pictures).size, states.length);
});

test("both spending states draw today's spend beside the month's in one line", async () => {
  for (const name of ["Spending, no limit", "Spending, near the limit"]) {
    const state = stateNamed(name);
    const loaded = await loadedFor(name);
    const reply = state.replies["GET /api/spend"];
    assert.ok(reply && "status" in reply, name);
    const today = spentToday(loaded.jobs, NOW);
    assert.ok(today > 0, name);
    const summary = spendSummary(reply.body, today);
    assert.ok(summary, name);
    assert.equal(
      summary.line,
      name === "Spending, near the limit"
        ? `Spent ${money(today)} today, ${money(4200)} this month, of ${money(5000)}`
        : `Spent ${money(today)} today, ${money(320)} this month`,
    );
  }
});

test("the work gallery gives Work its own fixed clock so its spending states always draw", () => {
  const path = fileURLToPath(new URL("../src/gallery/work-entries.tsx", import.meta.url));
  const entries = readFileSync(path, "utf8");
  assert.match(entries, /<Work now=\{NOW\}/);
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
    if (state.state === "Loading" || state.state === "Offline" || state.state === "Error") continue;
    const loaded = await loadedFor(state.state);
    const label = state.state;
    for (const job of loaded.jobs) {
      checkIso(job.createdAt, `${label}: ${job.id} created`);
      if (job.startedAt !== null) checkIso(job.startedAt, `${label}: ${job.id} started`);
      if (job.endedAt !== null) checkIso(job.endedAt, `${label}: ${job.id} ended`);
      assert.doesNotMatch(job.title, /!/, label);
      if (job.lastStep !== null) assert.doesNotMatch(job.lastStep, /!/, label);
      if (job.verdict !== null) assert.doesNotMatch(job.verdict, /!/, label);
    }
    for (const approval of loaded.approvals) {
      checkIso(approval.createdAt, `${label}: ${approval.id} created`);
      checkIso(approval.expiresAt, `${label}: ${approval.id} expires`);
      assert.ok(Date.parse(approval.expiresAt) > NOW.getTime(), label);
      assert.doesNotMatch(approval.reason, /!/, label);
      assert.doesNotMatch(approval.jobTitle, /!/, label);
    }
  }
});
