import { test } from "node:test";
import assert from "node:assert/strict";
import {
  JOB_DETAIL_ERROR_REASON,
  JOB_DETAIL_OFFLINE_BODY,
  JOB_DETAIL_OFFLINE_TITLE,
  JOB_DETAIL_OFFLINE_WHY,
  jobDetail,
  jobDetailAnnouncement,
  jobDetailSurface,
} from "../src/job-detail-model.ts";
import type { JobApproval, JobDetailInput, JobDetailSurfaceInput } from "../src/job-detail-model.ts";
import { stepLines, stepsSurface } from "../src/job-steps-model.ts";
import type { Step } from "../src/job-steps-model.ts";

// The days and hours below are those of London, wherever this runs.
process.env.TZ = "Europe/London";

const now = new Date(2026, 11, 16, 12, 0, 0);
const startedAt = new Date(now.getTime() - 4 * 60_000 - 12_000).toISOString();
const stepAt = new Date(now.getTime() - 60_000).toISOString();
const olderAt = new Date(now.getTime() - 120_000).toISOString();

function job(overrides: Partial<JobDetailInput> = {}): JobDetailInput {
  return {
    title: "Find suppliers",
    status: "running",
    lastStep: "Reading the brief",
    spentPence: 250,
    budgetPence: 1000,
    startedAt,
    endedAt: null,
    ...overrides,
  };
}

function approval(overrides: Partial<JobApproval> = {}): JobApproval {
  return {
    id: "a1",
    jobId: "j1",
    kind: "spend",
    amountPence: 200,
    reason: "Buy samples",
    state: "waiting",
    createdAt: new Date(2026, 11, 16, 6, 31, 0).toISOString(),
    expiresAt: new Date(2026, 11, 16, 7, 31, 0).toISOString(),
    answeredAt: null,
    answeredHow: null,
    ...overrides,
  };
}

function surfaceInput(overrides: Partial<JobDetailSurfaceInput> = {}): JobDetailSurfaceInput {
  return {
    online: true,
    loading: false,
    error: null,
    job: job(),
    approvals: null,
    steps: null,
    now,
    ...overrides,
  };
}

test("empty steps and approvals give the empty state while an empty job has plain values", () => {
  const detail = jobDetail({
    title: "",
    status: "queued",
    lastStep: null,
    spentPence: 0,
    budgetPence: 0,
    startedAt: null,
    endedAt: null,
  }, now);
  assert.deepEqual(detail, {
    title: "",
    state: "Waiting to start",
    lines: ["Spent £0.00 of £0.00"],
    approvalLines: [],
    canStop: true,
    canRedirect: false,
    spentShare: 0,
    nowLine: null,
    timeLine: null,
    spendLine: "Spent £0.00 of £0.00",
    resultLines: [],
  });
  assert.deepEqual(stepLines([], now), []);
  assert.equal(stepsSurface({ steps: [], now }).kind, "empty");
  assert.equal(jobDetailSurface(surfaceInput({ approvals: [], steps: [] })).kind, "empty");
});

test("50 steps is the largest list without an earlier line and 51 adds one more", () => {
  const base = Date.UTC(2026, 11, 16, 8, 0, 0);
  const make = (count: number) => Array.from({ length: count }, (_, i) => ({
    at: new Date(base - i * 60_000).toISOString(),
    line: `Step ${i + 1}`,
  }));

  const fifty = stepLines(make(50), now);
  assert.equal(fifty.length, 50);
  assert.equal(fifty.at(-1)?.line, "Step 50");

  const fiftyOne = stepLines(make(51), now);
  assert.equal(fiftyOne.length, 51);
  assert.deepEqual(fiftyOne.at(-1), {
    key: "earlier",
    time: "",
    line: "and 1 earlier step",
  });
});

test("a job with 0, 1 and 2,000 steps has the empty, one and many states", () => {
  const none = jobDetailSurface(surfaceInput({ approvals: [], steps: [] }));
  assert.equal(none.kind, "empty");

  const single = jobDetailSurface(surfaceInput({
    approvals: [],
    steps: [{ at: stepAt, line: "Started" }],
  }));
  assert.equal(single.kind, "one");
  if (single.kind === "one") {
    assert.equal(single.steps.length, 1);
    assert.equal(single.steps[0].line, "Started");
  }

  const manySteps = Array.from({ length: 2000 }, (_, i) => ({
    at: new Date(now.getTime() - (i + 1) * 1000).toISOString(),
    line: `Step ${i + 1}`,
  }));
  const many = jobDetailSurface(surfaceInput({ approvals: [], steps: manySteps }));
  assert.equal(many.kind, "many");
  if (many.kind === "many") {
    assert.equal(many.steps.length, 51);
    assert.equal(many.steps[0].line, "Step 1");
    assert.equal(many.steps[49].line, "Step 50");
    assert.equal(many.steps[50].line, "and 1950 earlier steps");
  }
});

test("a step with no text keeps an empty string and a missing text field stays undefined", () => {
  const [empty] = stepLines([{ at: "2026-12-16T06:31:00Z", line: "" }], now);
  assert.equal(empty.line, "");
  assert.equal(empty.time, "06:31");

  const [missing] = stepLines([{ at: "2026-12-16T06:31:00Z" } as never], now);
  assert.equal(missing.line, undefined);
});

// Fault: a null or turned-away step time used to read as 1970 or throw on a symbol value.
test("a step whose time is not a date shows a dash for every wrong time shape", () => {
  const values: unknown[] = ["not a date", "", null, 42, {}, Symbol("time")];
  const steps = values.map((value, i) => ({ at: value, line: `Bad ${i}` })) as unknown as Step[];
  const out = stepLines(steps, now);
  assert.equal(out.length, values.length);
  for (const [i, item] of out.entries()) {
    assert.equal(item.time, "—");
    assert.equal(item.line, `Bad ${i}`);
    assert.equal(typeof item.key, "string");
  }
});

// Fault: prototype names were read as states and unknown approval states gave undefined.
test("toString, __proto__ and constructor are not read as states", () => {
  for (const name of ["toString", "__proto__", "constructor"]) {
    const detail = jobDetail(job({ status: name as never }), now);
    assert.equal(detail.state, "Status not known");
    assert.equal(detail.canStop, false);
    assert.equal(detail.canRedirect, false);

    const withApproval = jobDetail(job({ approvals: [approval({ state: name as never })] }), now);
    assert.equal(withApproval.approvalLines.length, 1);
    assert.equal(typeof withApproval.approvalLines[0], "string");
    assert.match(withApproval.approvalLines[0], /^£2\.00 /);
    assert.doesNotMatch(withApproval.approvalLines[0], /function|\[object/);
  }
});

// Fault: an unknown job status used to give an undefined state label.
test("a verdict the app does not know gets a plain state and no controls", () => {
  const unknown = job({ status: "unknown-verdict" as never });
  const detail = jobDetail(unknown, now);
  assert.equal(detail.state, "Status not known");
  assert.equal(detail.canStop, false);
  assert.equal(detail.canRedirect, false);

  const surface = jobDetailSurface(surfaceInput({ job: unknown, approvals: [], steps: [] }));
  assert.equal(surface.detail.state, "Status not known");
});

// Fault: malformed job fields used to throw, leak prototype values or show NaN.
test("wrong field types give plain values and never throw or show NaN", () => {
  const input = {
    title: 42,
    status: 7,
    lastStep: 99,
    spentPence: "250",
    budgetPence: null,
    startedAt: {},
    endedAt: 12,
    approvals: { nope: true },
  } as unknown as JobDetailInput;
  const detail = jobDetail(input, now);
  assert.equal(detail.title, "");
  assert.equal(detail.state, "Status not known");
  assert.equal(detail.spentShare, 0);
  assert.deepEqual(detail.lines, ["Spent £0.00 of £0.00"]);
  assert.deepEqual(detail.approvalLines, []);
  assert.doesNotMatch(JSON.stringify(detail), /NaN/);
});

// Fault: missing start, end and money fields used to show epoch times and £NaN.
test("missing job fields behave like nulls and leave out unreadable times", () => {
  const running = jobDetail({ status: "running" } as never, now);
  assert.equal(running.title, "");
  assert.equal(running.state, "Working");
  assert.deepEqual(running.lines, ["Spent £0.00 of £0.00"]);
  assert.equal(running.spentShare, 0);
  assert.deepEqual(running.approvalLines, []);
  assert.equal(running.canStop, true);
  assert.equal(running.canRedirect, true);

  const empty = jobDetail({} as never, now);
  assert.equal(empty.title, "");
  assert.equal(empty.state, "Status not known");
  assert.deepEqual(empty.lines, ["Spent £0.00 of £0.00"]);
});

test("quotes, emoji and non-English letters are kept exactly", () => {
  const title = `  "Find" — café 🚀 日本語  `;
  const last = `It's “£2” — Привет 👋🏽`;
  const line = `  ‘Saved’ — こんにちは 🧪  `;

  const detail = jobDetail(job({ title, lastStep: last }), now, { verdictShown: false });
  assert.equal(detail.title, title);
  assert.ok(detail.lines.includes(`Now: ${last}`));

  const out = stepLines([{ at: "2026-12-16T06:31:00Z", line }], now);
  assert.equal(out[0].line, line);
});

test("a job stopped while waiting for approval keeps the waiting approval line", () => {
  const waiting = approval();
  const stopped = job({ status: "stopped", endedAt: now.toISOString(), approvals: [waiting] });
  const detail = jobDetail(stopped, now);
  assert.equal(detail.state, "Stopped");
  assert.equal(detail.canStop, false);
  assert.equal(detail.canRedirect, false);
  assert.deepEqual(detail.approvalLines, [
    "£2.00 asked at 06:31 · waiting until 07:31",
  ]);

  const surface = jobDetailSurface(surfaceInput({
    job: stopped,
    approvals: [waiting],
    steps: [],
  }));
  assert.equal(surface.kind, "one");
  if (surface.kind === "one") assert.deepEqual(surface.approvals, detail.approvalLines);
});

test("offline wins even when the loaded lists have wrong shapes and error is missing", () => {
  const input = {
    online: false,
    loading: false,
    job: job(),
    approvals: {},
    steps: "not a list",
    now,
  } as unknown as JobDetailSurfaceInput;
  const state = jobDetailSurface(input);
  assert.equal(state.kind, "offline");
  if (state.kind !== "offline") throw new Error("expected offline");
  assert.equal(state.title, JOB_DETAIL_OFFLINE_TITLE);
  assert.equal(state.body, JOB_DETAIL_OFFLINE_BODY);
  assert.equal(state.why, JOB_DETAIL_OFFLINE_WHY);
  assert.equal(state.detail.title, "Find suppliers");
  assert.equal(jobDetailAnnouncement(state), "You're offline.");
});

// Fault: a missing error field used to throw while the detail was being checked.
test("the error state uses the plain reason fallback for empty or wrong error values", () => {
  const empty = jobDetailSurface(surfaceInput({ error: "" }));
  assert.equal(empty.kind, "error");
  if (empty.kind === "error") assert.equal(empty.reason, JOB_DETAIL_ERROR_REASON);

  const wrong = jobDetailSurface(surfaceInput({ error: 42 as never }));
  assert.equal(wrong.kind, "error");
  if (wrong.kind === "error") assert.equal(wrong.reason, JOB_DETAIL_ERROR_REASON);

  const reason = "The Record machine did not answer.";
  const text = jobDetailSurface(surfaceInput({ error: reason }));
  assert.equal(text.kind, "error");
  if (text.kind === "error") assert.equal(text.reason, reason);

  const missing = {
    online: true,
    loading: false,
    job: job(),
    approvals: [],
    steps: [],
    now,
  } as unknown as JobDetailSurfaceInput;
  assert.equal(jobDetailSurface(missing).kind, "empty");
});

// Fault: missing list fields and wrong list shapes used to throw instead of loading or empty.
test("missing or wrong-shaped lists load or fall back to no items", () => {
  const missing = {
    online: true,
    loading: false,
    error: null,
    job: job(),
    now,
  } as unknown as JobDetailSurfaceInput;
  assert.equal(jobDetailSurface(missing).kind, "loading");

  for (const field of ["approvals", "steps"] as const) {
    const absent = { ...surfaceInput({ approvals: [], steps: [] }), [field]: undefined };
    assert.equal(jobDetailSurface(absent as unknown as JobDetailSurfaceInput).kind, "loading", field);
    const nil = { ...surfaceInput({ approvals: [], steps: [] }), [field]: null };
    assert.equal(jobDetailSurface(nil as unknown as JobDetailSurfaceInput).kind, "loading", field);
  }

  const badApprovals = jobDetailSurface(surfaceInput({
    approvals: { length: 1 } as never,
    steps: [],
  }));
  assert.equal(badApprovals.kind, "empty");

  const badSteps = jobDetailSurface(surfaceInput({
    approvals: [],
    steps: "not a list" as never,
  }));
  assert.equal(badSteps.kind, "empty");
});

// Fault: malformed approval entries used to throw while sorting or formatting them.
test("malformed approval entries become plain lines and a non-list approvals field is ignored", () => {
  const detail = jobDetail(job({
    approvals: [
      null,
      42,
      { state: "approved" },
      { amountPence: "bad", state: "waiting" },
    ] as never,
  }), now);
  assert.equal(detail.approvalLines.length, 4);
  for (const line of detail.approvalLines) {
    assert.equal(typeof line, "string");
    assert.ok(line.length > 0);
    assert.doesNotMatch(line, /NaN|undefined|\[object/);
  }

  const nonList = jobDetail(job({ approvals: { 0: approval() } as never }), now);
  assert.deepEqual(nonList.approvalLines, []);

  const surface = jobDetailSurface(surfaceInput({
    approvals: [null] as never,
    steps: [],
  }));
  assert.equal(surface.kind, "one");
  if (surface.kind === "one") {
    assert.equal(surface.approvals.length, 1);
    assert.equal(typeof surface.approvals[0], "string");
  }
});

// Fault: null or missing step entries used to throw while their fields were read.
test("malformed step entries become plain lines without throwing", () => {
  const entries = [null, undefined, {}, 42, "text", Symbol("step")] as unknown as Step[];
  const out = stepLines(entries, now);
  assert.equal(out.length, entries.length);
  for (const item of out) {
    assert.equal(typeof item.key, "string");
    assert.equal(typeof item.time, "string");
    assert.ok(item.line === undefined || typeof item.line === "string");
  }

  const surface = jobDetailSurface(surfaceInput({
    approvals: [],
    steps: [null] as never,
  }));
  assert.equal(surface.kind, "one");
  if (surface.kind === "one") {
    assert.equal(surface.steps.length, 1);
    assert.equal(surface.steps[0].time, "—");
  }
});

// Fault: a now that is not a date used to throw in both models.
test("a missing or invalid now never throws or shows NaN in either model", () => {
  const running = job({ startedAt: new Date(now.getTime() - 60_000).toISOString() });
  const invalid = jobDetail(running, new Date("not a date"));
  assert.deepEqual(invalid.lines, [
    "Running for less than a minute",
    "Spent £2.50 of £10.00",
  ]);

  const missing = jobDetail(running, null as never);
  assert.ok(!missing.lines.join(" ").includes("NaN"));

  const out = stepLines([{ at: "2026-12-16T06:31:00Z", line: "Started" }], null as never);
  assert.equal(out[0].time, "Wed 16th, 06:31");

  const nonDate = stepsSurface({
    steps: [{ at: "2026-12-16T06:31:00Z", line: "Started" }],
    now: 123 as never,
  });
  assert.equal(nonDate.kind, "one");
});

test("repeated calls give equal answers and leave their inputs alone", () => {
  const approvals = [
    approval({ id: "b", createdAt: new Date(2026, 11, 16, 8, 0, 0).toISOString() }),
    approval(),
  ];
  const input = job({ approvals });
  const snapshot = structuredClone(input);
  const first = jobDetail(input, now);
  const second = jobDetail(input, now);
  assert.deepEqual(first, second);
  assert.deepEqual(input, snapshot);

  const surfaceIn = surfaceInput({
    approvals,
    steps: [{ at: stepAt, line: "One" }],
  });
  const surfaceSnap = structuredClone(surfaceIn);
  assert.deepEqual(jobDetailSurface(surfaceIn), jobDetailSurface(surfaceIn));
  assert.deepEqual(surfaceIn, surfaceSnap);

  const steps = [
    { at: olderAt, line: "Old" },
    { at: stepAt, line: "New" },
    { at: "bad", line: "Bad" },
  ];
  const stepsSnap = structuredClone(steps);
  assert.deepEqual(stepLines(steps, now), stepLines(steps, now));
  assert.deepEqual(steps, stepsSnap);
});

// Fault: an unknown announcement kind used to return undefined instead of plain words.
test("every announcement kind is plain and an unknown kind is empty", () => {
  const loading = jobDetailSurface(surfaceInput({ loading: true, approvals: [], steps: [] }));
  const offline = jobDetailSurface(surfaceInput({ online: false }));
  const error = jobDetailSurface(surfaceInput({ error: "Network down." }));
  const empty = jobDetailSurface(surfaceInput({ approvals: [], steps: [] }));
  const one = jobDetailSurface(surfaceInput({
    approvals: [],
    steps: [{ at: stepAt, line: "One" }],
  }));
  const many = jobDetailSurface(surfaceInput({
    approvals: [],
    steps: [
      { at: olderAt, line: "Old" },
      { at: stepAt, line: "New" },
    ],
  }));

  assert.equal(jobDetailAnnouncement(loading), "Loading steps");
  assert.equal(jobDetailAnnouncement(offline), "You're offline.");
  assert.equal(jobDetailAnnouncement(error), "");
  assert.equal(jobDetailAnnouncement(empty), "No steps yet.");
  assert.equal(jobDetailAnnouncement(one), "Steps loaded.");
  assert.equal(jobDetailAnnouncement(many), "Steps loaded.");
  assert.equal(jobDetailAnnouncement({ kind: "other" } as never), "");
  assert.equal(jobDetailAnnouncement(null as never), "");
});

test("a null or non-object job or step list is refused with a TypeError", () => {
  assert.throws(() => jobDetail(null as never, now), TypeError);
  assert.throws(() => jobDetail([] as never, now), TypeError);
  assert.throws(() => stepLines(null as never, now), TypeError);
  assert.throws(() => stepLines({ length: 0 } as never, now), TypeError);
  assert.throws(() => jobDetailSurface(null as never), TypeError);
});
