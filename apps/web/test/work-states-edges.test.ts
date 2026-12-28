import test from "node:test";
import assert from "node:assert/strict";
import {
  WORK_BAD_DATA_REASON,
  WORK_EMPTY,
  WORK_EMPTY_ACTION,
  WORK_ERROR_REASON,
  WORK_ERROR_TITLE,
  WORK_LOADING_LABEL,
  WORK_OFFLINE_BODY,
  WORK_OFFLINE_TITLE,
  WORK_OFFLINE_WHY,
  WORK_RETRY_LABEL,
  counts,
  inFilter,
  spentToday,
  visible,
  workAnnouncement,
  workSurface,
} from "../src/work-model.ts";
import type { Filter, JobRow, WorkSurfaceInput, WorkSurfaceState } from "../src/work-model.ts";
import type { Approval } from "../src/work-api.ts";

const now = new Date(2026, 11, 24, 12, 0, 0);
const todayStart = new Date(2026, 11, 24, 9, 0, 0).toISOString();

function job(overrides: Partial<JobRow> & Pick<JobRow, "id" | "status">): JobRow {
  return {
    title: overrides.id,
    lane: "research",
    spentPence: 0,
    budgetPence: 1000,
    model: null,
    lastStep: null,
    verdict: null,
    createdAt: "2026-12-24T09:00:00.000Z",
    startedAt: null,
    endedAt: null,
    ...overrides,
  };
}

function approval(overrides: Partial<Approval> = {}): Approval {
  return {
    id: "approval-1",
    jobId: "job-1",
    jobTitle: "Find suppliers",
    amountPence: 1200,
    reason: "Need a sample",
    createdAt: "2026-12-24T09:00:00.000Z",
    expiresAt: "2026-12-25T09:00:00.000Z",
    ...overrides,
  };
}

function input(overrides: Partial<WorkSurfaceInput> = {}): WorkSurfaceInput {
  return {
    online: true,
    loading: false,
    error: null,
    jobs: [],
    approvals: [],
    filter: "running",
    ...overrides,
  };
}

function running(id: string, startedAt = "2026-12-24T08:00:00.000Z"): JobRow {
  return job({ id, status: "running", startedAt });
}

test("empty input is the empty state for every filter with zero counts and zero spend", () => {
  for (const filter of ["running", "needs-you", "finished"] as Filter[]) {
    const state = workSurface(input({ filter, jobs: [], approvals: [] }));
    assert.equal(state.kind, "empty", filter);
    if (state.kind !== "empty") throw new Error("expected empty");
    assert.equal(state.filter, filter);
    assert.equal(state.title, WORK_EMPTY[filter].title);
    assert.equal(state.body, WORK_EMPTY[filter].body);
    assert.equal(state.action, WORK_EMPTY_ACTION);
    assert.equal(workAnnouncement(state), `${WORK_EMPTY[filter].title}.`);
  }
  assert.deepEqual(visible([], "running"), []);
  assert.deepEqual(counts([]), { running: 0, "needs-you": 0, finished: 0 });
  assert.equal(spentToday([], now), 0);
});

test("the largest allowed job title and budget and one past each are kept whole", () => {
  const cases = [
    { title: "t".repeat(120), budgetPence: 5000 },
    { title: "t".repeat(121), budgetPence: 5001 },
  ];
  for (const change of cases) {
    const row = job({ id: "limit", status: "running", ...change });
    const state = workSurface(input({ jobs: [row] }));
    assert.equal(state.kind, "one");
    if (state.kind !== "one") throw new Error("expected one");
    assert.equal(state.rows[0].title, change.title);
    assert.equal(state.rows[0].budgetPence, change.budgetPence);
  }
});

test("a null or non-object surface input is refused with a plain TypeError", () => {
  for (const bad of [null, undefined, [], 0, "work"]) {
    assert.throws(() => workSurface(bad as unknown as WorkSurfaceInput), TypeError);
  }
});

// Fault: a jobs or approvals value that was not an array threw when the surface read it; it now answers with a plain error the Try again control can show.
test("wrong list shapes give a plain error state instead of throwing", () => {
  const shapes: unknown[] = [{}, "jobs", 7, true];
  for (const bad of shapes) {
    const jobsBad = workSurface(input({ jobs: bad as JobRow[] }));
    assert.equal(jobsBad.kind, "error", String(bad));
    if (jobsBad.kind !== "error") throw new Error("expected error");
    assert.equal(jobsBad.title, WORK_ERROR_TITLE);
    assert.equal(jobsBad.reason, WORK_BAD_DATA_REASON);
    assert.equal(workAnnouncement(jobsBad), "");

    const approvalsBad = workSurface(input({ approvals: bad as Approval[] }));
    assert.equal(approvalsBad.kind, "error", String(bad));
    if (approvalsBad.kind !== "error") throw new Error("expected error");
    assert.equal(approvalsBad.title, WORK_ERROR_TITLE);
    assert.equal(approvalsBad.reason, WORK_BAD_DATA_REASON);
  }

  const offline = workSurface(input({ online: false, jobs: {} as JobRow[] }));
  assert.equal(offline.kind, "offline");
  const failed = workSurface(input({ error: "Network is down.", jobs: {} as JobRow[] }));
  assert.equal(failed.kind, "error");
  if (failed.kind !== "error") throw new Error("expected error");
  assert.equal(failed.reason, "Network is down.");
});

// Fault: a null or non-record entry in a jobs or approvals list threw; it is now skipped while valid rows stay.
test("wrong entry shapes inside lists are skipped without throwing", () => {
  const entries = [null, undefined, [], 42, "job", true];
  const state = workSurface({
    ...input(),
    jobs: entries as unknown as JobRow[],
    approvals: entries as unknown as Approval[],
  });
  assert.equal(state.kind, "empty");
  if (state.kind !== "empty") throw new Error("expected empty");
  assert.equal(state.filter, "running");

  assert.deepEqual(visible(entries as unknown as JobRow[], "running"), []);
  assert.deepEqual(
    visible([job({ id: "ask", status: "needs-you" }), null as unknown as JobRow], "needs-you").map((row) => row.id),
    ["ask"],
  );
  assert.deepEqual(counts(entries as unknown as JobRow[]), { running: 0, "needs-you": 0, finished: 0 });
  assert.equal(spentToday(entries as unknown as JobRow[], now), 0);
  assert.equal(inFilter(null as unknown as JobRow, "running"), false);

  const kept = workSurface(input({
    jobs: [null, running("good"), 42] as unknown as JobRow[],
  }));
  assert.equal(kept.kind, "one");
  if (kept.kind !== "one") throw new Error("expected one");
  assert.equal(kept.rows[0].id, "good");
});

// Fault: missing job and approval fields came back as undefined or wrong types; they now become plain empty text, zero numbers and null optional fields.
test("missing fields in a job and an approval become plain safe values", () => {
  const bareJob = { id: "bare", status: "running" } as unknown as JobRow;
  const state = workSurface(input({ jobs: [bareJob] }));
  assert.equal(state.kind, "one");
  if (state.kind !== "one") throw new Error("expected one");
  assert.deepEqual(state.rows[0], {
    id: "bare",
    title: "",
    lane: "research",
    status: "running",
    spentPence: 0,
    budgetPence: 0,
    model: null,
    lastStep: null,
    verdict: null,
    createdAt: "",
    startedAt: null,
    endedAt: null,
  });

  const bareApproval = { id: "a1", jobId: "bare" } as unknown as Approval;
  const waiting = workSurface(input({
    filter: "needs-you",
    jobs: [],
    approvals: [bareApproval],
  }));
  assert.equal(waiting.kind, "one");
  if (waiting.kind !== "one") throw new Error("expected one");
  assert.deepEqual(waiting.approvals[0], {
    id: "a1",
    jobId: "bare",
    jobTitle: "",
    amountPence: 0,
    reason: "",
    createdAt: "",
    expiresAt: "",
  });
});

test("a job with an empty or missing title is still shown with safe empty title words", () => {
  const blank = job({ id: "blank", status: "running", title: "" });
  const missing = { id: "missing", status: "running" } as unknown as JobRow;
  const state = workSurface(input({ jobs: [blank, missing] }));
  assert.equal(state.kind, "many");
  if (state.kind !== "many") throw new Error("expected many");
  assert.deepEqual(state.rows.map((row) => row.title), ["", ""]);
  assert.ok(state.rows.every((row) => typeof row.title === "string"));
});

// Fault: wrong field types in a job from the record were passed through as objects, numbers and non-text values; they now become safe text, number and null values.
test("wrong field types in a job are read as safe text, numbers and nulls", () => {
  const odd = {
    id: 7,
    title: { words: "no" },
    lane: ["build"],
    status: "running",
    spentPence: "250",
    budgetPence: Number.POSITIVE_INFINITY,
    model: 12,
    lastStep: false,
    verdict: ["ok"],
    createdAt: 99,
    startedAt: 123,
    endedAt: {},
  } as unknown as JobRow;
  const state = workSurface(input({ jobs: [odd] }));
  assert.equal(state.kind, "one");
  if (state.kind !== "one") throw new Error("expected one");
  assert.deepEqual(state.rows[0], {
    id: "",
    title: "",
    lane: "research",
    status: "running",
    spentPence: 0,
    budgetPence: 0,
    model: null,
    lastStep: null,
    verdict: null,
    createdAt: "",
    startedAt: null,
    endedAt: null,
  });
  assert.equal(spentToday([odd], now), 0);
  assert.equal(visible([odd], "running").length, 1);
  assert.deepEqual(counts([odd]), { running: 1, "needs-you": 0, finished: 0 });
});

test("wrong surface input field types fall back to the conservative state and filter", () => {
  const noOnline = workSurface({
    loading: false,
    error: null,
    jobs: [],
    approvals: [],
    filter: "running",
  } as unknown as WorkSurfaceInput);
  assert.equal(noOnline.kind, "offline");
  const stringOnline = workSurface(input({ online: "yes" as unknown as boolean }));
  assert.equal(stringOnline.kind, "offline");

  const missing = workSurface({
    online: true,
    jobs: [],
    approvals: [],
  } as unknown as WorkSurfaceInput);
  assert.equal(missing.kind, "empty");
  if (missing.kind !== "empty") throw new Error("expected empty");
  assert.equal(missing.filter, "running");

  const badFilter = workSurface(input({ filter: 42 as unknown as Filter }));
  assert.equal(badFilter.kind, "empty");
  if (badFilter.kind !== "empty") throw new Error("expected empty");
  assert.equal(badFilter.filter, "running");

  const loading = workSurface(input({ jobs: [running("r1")], loading: "yes" as unknown as boolean }));
  assert.equal(loading.kind, "loading");
  if (loading.kind !== "loading") throw new Error("expected loading");
  assert.equal(loading.label, WORK_LOADING_LABEL);
});

// Fault: filter names such as toString and __proto__ were looked up on the object prototype and produced a blank state or matched jobs; unknown filters now fall back to running and match nothing.
test("filter names such as toString and __proto__ fall back to running with plain words", () => {
  const names: unknown[] = ["toString", "__proto__", "constructor", "hasOwnProperty", "valueOf"];
  for (const name of names) {
    const state = workSurface(input({ filter: name as Filter }));
    assert.equal(state.kind, "empty", String(name));
    if (state.kind !== "empty") throw new Error("expected empty");
    assert.equal(state.filter, "running");
    assert.equal(state.title, WORK_EMPTY.running.title);
    assert.equal(state.body, WORK_EMPTY.running.body);
    assert.equal(state.action, WORK_EMPTY_ACTION);
  }
  const ask = job({ id: "ask", status: "needs-you" });
  assert.equal(inFilter(ask, "__proto__" as Filter), false);
  assert.equal(inFilter(ask, "toString" as Filter), false);
  assert.deepEqual(visible([ask], "__proto__" as Filter), []);
  assert.deepEqual(visible([ask], "toString" as Filter), []);
});

test("quotes, emoji and non-English letters pass through rows and approvals unchanged", () => {
  const title = '  "Café" — 日本語 🚀  ';
  const reason = "  It's «urgent» — 中文 🙂  ";
  const row = job({ id: "text", status: "running", title });
  const ask = approval({ id: "a1", jobTitle: title, reason });

  const waitingState = workSurface(input({
    filter: "needs-you",
    jobs: [row],
    approvals: [ask],
  }));
  assert.equal(waitingState.kind, "one");
  if (waitingState.kind !== "one") throw new Error("expected one");
  assert.equal(waitingState.approvals[0].jobTitle, title);
  assert.equal(waitingState.approvals[0].reason, reason);

  const runningState = workSurface(input({ jobs: [row] }));
  assert.equal(runningState.kind, "one");
  if (runningState.kind !== "one") throw new Error("expected one");
  assert.equal(runningState.rows[0].title, title);
});

test("repeated calls give the same answer and never change the input", () => {
  const jobs = [
    job({ id: "ask", status: "needs-you", title: 'Café "quote" 🚀' }),
    running("run-2", "2026-12-24T10:00:00.000Z"),
    running("run-1", "2026-12-24T08:00:00.000Z"),
  ];
  const approvals = [approval({ id: "a1", jobId: "ask" })];
  const sample = input({ filter: "needs-you", jobs, approvals });
  const snapshot = structuredClone(sample);
  const first = workSurface(sample);
  const second = workSurface(sample);
  assert.deepEqual(first, second);
  assert.deepEqual(sample, snapshot);
  assert.deepEqual(visible(jobs, "running"), visible(jobs, "running"));
  assert.equal(spentToday(jobs, now), spentToday(jobs, now));
});

// Fault: an empty or non-string error reason came back blank or not text; it now falls back to a plain sentence.
test("every error path gives a plain non-empty reason and leaves the live region to alerts", () => {
  const reason = "The Record machine did not answer.";
  const explicit = workSurface(input({
    error: reason,
    loading: true,
    jobs: null,
    approvals: null,
  }));
  assert.equal(explicit.kind, "error");
  if (explicit.kind !== "error") throw new Error("expected error");
  assert.equal(explicit.title, WORK_ERROR_TITLE);
  assert.equal(explicit.reason, reason);
  assert.equal(workAnnouncement(explicit), "");

  for (const bad of ["", 42, {}, [], false]) {
    const state = workSurface({
      ...input({ jobs: [], approvals: [] }),
      error: bad as unknown as string | null,
    });
    assert.equal(state.kind, "error", String(bad));
    if (state.kind !== "error") throw new Error("expected error");
    assert.equal(state.title, WORK_ERROR_TITLE);
    assert.equal(state.reason, WORK_ERROR_REASON);
    assert.equal(WORK_ERROR_REASON, "The Record machine did not answer.");
    assert.match(state.reason, /^[A-Z][^!?]*\.$/);
  }

  const overJobs = workSurface(input({ error: reason, jobs: [running("r1")] }));
  assert.equal(overJobs.kind, "error");
  const offline = workSurface(input({ online: false, error: reason }));
  assert.equal(offline.kind, "offline");

  const missing = workSurface({
    online: true,
    loading: false,
    jobs: [],
    approvals: [],
    filter: "running",
  } as unknown as WorkSurfaceInput);
  assert.equal(missing.kind, "empty");
});

// Fault: an unknown or missing state kind made workAnnouncement return undefined or throw; it now returns the empty announcement.
test("workAnnouncement gives an empty plain string for malformed or unknown states", () => {
  for (const bad of [null, undefined, [], 42, "empty", {}, { kind: "unknown" }]) {
    assert.equal(workAnnouncement(bad as unknown as WorkSurfaceState), "");
  }
  const loading = workAnnouncement({ kind: "loading" } as unknown as WorkSurfaceState);
  assert.equal(loading, WORK_LOADING_LABEL);
  const empty = workAnnouncement({
    kind: "empty",
    filter: "running",
    title: "",
    body: "",
    action: "",
  });
  assert.equal(empty, "");
  const emptyTitle = workAnnouncement({
    kind: "empty",
    filter: "running",
    title: "Nothing running",
    body: "",
    action: "",
  });
  assert.equal(emptyTitle, "Nothing running.");
});

test("offline while a job is running is the offline state, not one or many", () => {
  const state = workSurface(input({
    online: false,
    filter: "running",
    jobs: [running("r1"), running("r2", "2026-12-24T10:00:00.000Z")],
    approvals: [approval()],
  }));
  assert.equal(state.kind, "offline");
  if (state.kind !== "offline") throw new Error("expected offline");
  assert.equal(state.title, WORK_OFFLINE_TITLE);
  assert.equal(state.body, WORK_OFFLINE_BODY);
  assert.equal(state.why, WORK_OFFLINE_WHY);
  assert.equal(WORK_RETRY_LABEL, "Try again");
  assert.equal(workAnnouncement(state), "You're offline.");
  assert.doesNotMatch(`${state.title}. ${state.body}`, /!/);
});

test("a job that finishes between two reads moves out of running and into finished", () => {
  const jobStart = job({
    id: "finish-me",
    status: "running",
    startedAt: "2026-12-24T08:00:00.000Z",
  });
  const first = workSurface(input({ filter: "running", jobs: [jobStart] }));
  assert.equal(first.kind, "one");
  if (first.kind !== "one") throw new Error("expected one");
  assert.equal(first.rows[0].id, "finish-me");

  const finished = {
    ...jobStart,
    status: "passed" as const,
    endedAt: "2026-12-24T08:30:00.000Z",
  };
  const second = workSurface(input({ filter: "running", jobs: [finished] }));
  assert.equal(second.kind, "empty");
  const third = workSurface(input({ filter: "finished", jobs: [finished] }));
  assert.equal(third.kind, "one");
  if (third.kind !== "one") throw new Error("expected one");
  assert.equal(third.rows[0].id, "finish-me");
  assert.equal(third.rows[0].status, "passed");
  assert.equal(third.rows[0].endedAt, "2026-12-24T08:30:00.000Z");

  assert.equal(first.kind, "one");
  if (first.kind !== "one") throw new Error("expected one");
  assert.equal(first.rows[0].status, "running");
});

test("a list of 500 jobs stays whole, counted and in visible order", () => {
  const jobs: JobRow[] = [];
  for (let index = 0; index < 500; index++) {
    const status: JobRow["status"] = index < 250
      ? "running"
      : index < 350
        ? "needs-you"
        : "passed";
    const startedAt = status === "running"
      ? new Date(Date.UTC(2026, 11, 24, 0, 0, index)).toISOString()
      : null;
    const createdAt = new Date(Date.UTC(2026, 11, 24, 1, 0, index)).toISOString();
    const endedAt = status === "passed"
      ? new Date(Date.UTC(2026, 11, 24, 2, 0, index)).toISOString()
      : null;
    jobs.push(job({ id: `job-${index}`, status, startedAt, createdAt, endedAt }));
  }

  assert.deepEqual(counts(jobs), { running: 250, "needs-you": 100, finished: 150 });

  const runningState = workSurface(input({ filter: "running", jobs }));
  assert.equal(runningState.kind, "many");
  if (runningState.kind !== "many") throw new Error("expected many");
  assert.equal(runningState.rows.length, 250);
  assert.equal(runningState.rows[0].id, "job-0");
  assert.equal(runningState.rows[249].id, "job-249");
  for (let index = 1; index < runningState.rows.length; index++) {
    const previous = Date.parse(runningState.rows[index - 1].startedAt ?? "");
    const current = Date.parse(runningState.rows[index].startedAt ?? "");
    assert.ok(previous <= current);
  }

  const finishedState = workSurface(input({ filter: "finished", jobs }));
  assert.equal(finishedState.kind, "many");
  if (finishedState.kind !== "many") throw new Error("expected many");
  assert.equal(finishedState.rows.length, 150);
  assert.equal(finishedState.rows[0].id, "job-499");
  assert.equal(finishedState.rows[149].id, "job-350");

  const waitingState = workSurface(input({ filter: "needs-you", jobs }));
  assert.equal(waitingState.kind, "many");
  if (waitingState.kind !== "many") throw new Error("expected many");
  assert.equal(waitingState.rows.length, 100);
  assert.equal(visible(jobs, "running").length, 250);
  assert.equal(jobs.length, 500);
});

test("spend of zero and spend over the budget are kept and today's total counts them", () => {
  const zero = job({
    id: "zero",
    status: "running",
    spentPence: 0,
    budgetPence: 1000,
    startedAt: todayStart,
  });
  const over = job({
    id: "over",
    status: "running",
    spentPence: 1500,
    budgetPence: 1000,
    startedAt: todayStart,
  });
  const state = workSurface(input({ jobs: [zero, over] }));
  assert.equal(state.kind, "many");
  if (state.kind !== "many") throw new Error("expected many");
  assert.deepEqual(
    state.rows.map((row) => [row.id, row.spentPence, row.budgetPence]),
    [
      ["zero", 0, 1000],
      ["over", 1500, 1000],
    ],
  );
  assert.equal(spentToday([zero, over], now), 1500);

  const atLimit = job({
    id: "limit",
    status: "running",
    spentPence: 1000,
    budgetPence: 1000,
    startedAt: todayStart,
  });
  assert.equal(spentToday([zero, atLimit], now), 1000);
});

// Fault: a non-number spendPence made spentToday return a string or NaN; it now uses zero for wrong numbers and ignores an invalid clock.
test("spentToday ignores wrong field types and an invalid clock without throwing", () => {
  const badSpend = {
    ...job({ id: "bad", status: "passed", startedAt: todayStart }),
    spentPence: "250",
  } as unknown as JobRow;
  const nanSpend = {
    ...job({ id: "nan", status: "passed", startedAt: todayStart }),
    spentPence: Number.NaN,
  } as unknown as JobRow;
  const good = job({
    id: "good",
    status: "passed",
    startedAt: todayStart,
    spentPence: 40,
  });
  assert.equal(spentToday([badSpend, nanSpend, good], now), 40);
  assert.equal(typeof spentToday([badSpend, nanSpend, good], now), "number");
  assert.equal(spentToday([good], new Date(Number.NaN)), 0);
  assert.equal(spentToday([good], null as unknown as Date), 0);
});

test("the surface moves from every state to every other state", () => {
  const makers: Record<WorkSurfaceState["kind"], WorkSurfaceInput> = {
    offline: input({ online: false }),
    loading: input({ loading: true }),
    error: input({ error: "The Record machine did not answer." }),
    empty: input({ jobs: [], approvals: [] }),
    one: input({ jobs: [running("r1")] }),
    many: input({
      jobs: [running("r1"), running("r2", "2026-12-24T10:00:00.000Z")],
    }),
  };
  const kinds = Object.keys(makers) as Array<WorkSurfaceState["kind"]>;
  assert.deepEqual(kinds.slice().sort(), ["empty", "error", "loading", "many", "offline", "one"]);

  for (const from of kinds) {
    const fromState = workSurface(makers[from]);
    assert.equal(fromState.kind, from, `from ${from}`);
    for (const to of kinds) {
      const state = workSurface(makers[to]);
      assert.equal(state.kind, to, `${from} to ${to}`);
      assert.equal(typeof workAnnouncement(state), "string");
    }
  }
});
