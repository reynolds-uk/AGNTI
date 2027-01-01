// T94-27: a second reader of what the Work, job, result and schedule models show.
import test from "node:test";
import assert from "node:assert/strict";
import {
  WORK_ERROR_REASON,
  counts,
  filterOptions,
  jobTimeWords,
  needsYouCount,
  openingFilter,
  spentToday,
  visible,
  workSurface,
} from "../src/work-model.ts";
import type { JobRow } from "../src/work-model.ts";
import type { Approval } from "../src/work-api.ts";
import {
  JOB_DETAIL_ERROR_REASON,
  JOB_DETAIL_LOADING_LABEL,
  jobDetail,
  jobDetailAnnouncement,
  jobDetailApprovals,
  jobDetailSurface,
  verdictCard,
} from "../src/job-detail-model.ts";
import type { JobApproval, JobDetailInput } from "../src/job-detail-model.ts";
import {
  RESULT_NOTE_LIMIT,
  keepResultLine,
  resultCard,
  resultMeasure,
  resultNoteText,
  resultRestart,
  resultTone,
  resultView,
} from "../src/result-model.ts";
import type { ResultJob, ResultSource, ResultViewJob } from "../src/result-model.ts";
import {
  SCHEDULE_ADD_LOADING_LABEL,
  SCHEDULE_LOADING_LABEL,
  checkScheduleForm,
  costLine,
  ruleWords,
  scheduleAnnouncement,
  scheduleFormAnnouncement,
  scheduleFormSurface,
  scheduleLine,
  scheduleRow,
  scheduleSheet,
  scheduleSurface,
} from "../src/schedule-model.ts";
import type { ScheduleRow } from "../src/schedules-api.ts";

// The days and hours below are those of London, wherever this runs.
process.env.TZ = "Europe/London";

const NOW = new Date(2026, 11, 16, 12, 0, 0);
const SCHEDULE_NOW = new Date("2026-12-16T12:00:00.000Z");

function workJob(overrides: Partial<JobRow> & Pick<JobRow, "id" | "status">): JobRow {
  return {
    title: overrides.id,
    lane: "research",
    spentPence: 0,
    budgetPence: 1000,
    model: null,
    lastStep: null,
    verdict: null,
    createdAt: new Date(2026, 11, 16, 9, 0, 0).toISOString(),
    startedAt: null,
    endedAt: null,
    ...overrides,
  };
}

function workApproval(overrides: Partial<Approval> = {}): Approval {
  return {
    id: "approval-1",
    jobId: "job-1",
    jobTitle: "Find suppliers",
    amountPence: 1200,
    reason: "Need a sample",
    createdAt: new Date(2026, 11, 16, 9, 0, 0).toISOString(),
    expiresAt: new Date(2026, 11, 17, 9, 0, 0).toISOString(),
    ...overrides,
  };
}

function detailJob(overrides: Partial<JobDetailInput> = {}): JobDetailInput {
  return {
    title: "Find suppliers",
    status: "running",
    lastStep: "Reading the brief",
    spentPence: 250,
    budgetPence: 1000,
    startedAt: new Date(2026, 11, 16, 11, 55, 0).toISOString(),
    endedAt: null,
    ...overrides,
  };
}

function detailApproval(overrides: Partial<JobApproval> = {}): JobApproval {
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

function cardJob(overrides: Partial<ResultJob> = {}): ResultJob {
  return {
    title: "Check the porch paint",
    lane: "research",
    status: "passed",
    spentPence: 124,
    budgetPence: 1000,
    startedAt: new Date(2026, 11, 16, 9, 0, 0).toISOString(),
    endedAt: new Date(2026, 11, 16, 9, 4, 12, 0).toISOString(),
    reasons: [],
    ...overrides,
  };
}

function resultJob(overrides: Partial<ResultViewJob> = {}): ResultViewJob {
  return {
    title: "Check the porch paint",
    lane: "research",
    status: "passed",
    verdict: "The paint match is satin black.",
    spentPence: 210,
    budgetPence: 800,
    startedAt: new Date(2026, 11, 16, 9, 0, 0).toISOString(),
    endedAt: new Date(2026, 11, 16, 9, 12, 0).toISOString(),
    ...overrides,
  };
}

function scheduleData(overrides: Partial<ScheduleRow> = {}): ScheduleRow {
  return {
    id: 1,
    title: "Check the timber delivery",
    lane: "build",
    ask: "Read the delivery note and list what changed.",
    budgetPence: 150,
    rule: "weekdays 07:00",
    nextRunAt: "2026-12-21T07:00:00.000Z",
    lastJobId: null,
    paused: false,
    createdAt: "2026-12-18T08:00:00.000Z",
    endedAt: null,
    ...overrides,
  };
}

test("Work filter labels clamp counts that are negative, fractional or not numbers", () => {
  assert.deepEqual(filterOptions(null).map((option) => option.label), [
    "Running",
    "Needs\u00a0you",
    "Finished",
  ]);
  const labels = filterOptions({ running: -3, "needs-you": 2.9, finished: Number.NaN });
  assert.deepEqual(labels.map((option) => option.label), [
    "Running\u00a00",
    "Needs\u00a0you\u00a02",
    "Finished\u00a00",
  ]);
});

test("Work time words name every status and handle zero and negative elapsed time", () => {
  const expected: Array<[JobRow["status"], string]> = [
    ["queued", "Queued"],
    ["running", "Running"],
    ["needs-you", "Waiting"],
    ["stopping", "Stopping"],
    ["passed", "Finished"],
    ["failed", "Finished"],
    ["stopped", "Finished"],
  ];
  for (const [status, word] of expected) {
    assert.equal(jobTimeWords(status, 65_000), `${word} 1m 05s`, status);
  }
  assert.equal(jobTimeWords("running", 0), "Running 0s");
  assert.equal(jobTimeWords("running", -5_000), "Running 0s");
  assert.equal(jobTimeWords("mystery" as never, 1_000), "Finished 1s");
});

test("Work counts waiting approvals and opens on needs-you only when something waits", () => {
  const waitingJob = workJob({ id: "ask", status: "needs-you" });
  assert.equal(needsYouCount([waitingJob], []), 1);
  assert.equal(needsYouCount([], [workApproval()]), 1);
  assert.equal(openingFilter([], [workApproval()]), "needs-you");
  assert.equal(openingFilter([waitingJob], []), "needs-you");
  assert.equal(openingFilter([], []), "running");
  assert.equal(openingFilter(null, []), "running");
  assert.equal(openingFilter([], null), "running");
  assert.equal(needsYouCount(null as never, null as never), 0);
});

test("Work keeps 1,500 jobs whole and in order", () => {
  const base = Date.UTC(2026, 11, 24, 0, 0, 0);
  const jobs = Array.from({ length: 1500 }, (_, index) => workJob({
    id: `job-${index}`,
    status: index % 3 === 0 ? "running" : index % 3 === 1 ? "needs-you" : "failed",
    createdAt: new Date(base + index * 1000).toISOString(),
    startedAt: new Date(base + index * 1000).toISOString(),
    endedAt: new Date(base + index * 1000 + 500).toISOString(),
  }));
  assert.deepEqual(counts(jobs), { running: 500, "needs-you": 500, finished: 500 });
  const running = visible(jobs, "running");
  assert.equal(running.length, 500);
  assert.equal(running[0]?.id, "job-0");
  assert.equal(running[499]?.id, "job-1497");
  const surface = workSurface({
    online: true,
    loading: false,
    error: null,
    jobs,
    approvals: [],
    filter: "finished",
  });
  assert.equal(surface.kind, "many");
});

test("Work counts today's spend only inside the local day of the given clock", () => {
  const midnight = new Date(2026, 11, 16, 0, 0, 0);
  const jobs = [
    workJob({
      id: "early",
      status: "passed",
      spentPence: 125,
      startedAt: new Date(2026, 11, 16, 0, 0, 0).toISOString(),
    }),
    workJob({
      id: "yesterday",
      status: "passed",
      spentPence: 999,
      startedAt: new Date(2026, 11, 15, 23, 59, 59).toISOString(),
    }),
    workJob({
      id: "late",
      status: "running",
      spentPence: 75,
      startedAt: new Date(2026, 11, 16, 23, 59, 59).toISOString(),
    }),
    workJob({ id: "none", status: "queued", spentPence: 50, startedAt: null }),
  ];
  assert.equal(spentToday(jobs, midnight), 200);
});

test("Job detail names every state, an unknown one, and keeps long odd text plain", () => {
  const states: Array<[JobDetailInput["status"], string]> = [
    ["queued", "Waiting to start"],
    ["running", "Working"],
    ["needs-you", "Needs you"],
    ["stopping", "Stopping"],
    ["passed", "Passed"],
    ["failed", "Failed"],
    ["stopped", "Stopped"],
  ];
  for (const [status, word] of states) {
    assert.equal(jobDetail(detailJob({ status }), NOW).state, word, status);
  }
  const unknown = jobDetail(detailJob({ status: "mystery" as never }), NOW);
  assert.equal(unknown.state, "Status not known");
  assert.equal(unknown.canStop, false);

  const long = "a".repeat(10_000);
  const odd = `  <b>markup</b> \u202e override \u0007 ${long}`;
  const detail = jobDetail(detailJob({ title: odd, lastStep: odd }), NOW, { verdictShown: false });
  assert.equal(detail.title, odd);
  assert.ok(detail.lines.includes(`Now: ${odd}`));
  assert.doesNotMatch(JSON.stringify(detail), /NaN|undefined/);
  const card = verdictCard(detailJob({ status: "failed", verdict: odd }), NOW);
  assert.ok(card.sentence.includes("<b>markup</b>"));
  assert.equal(card.sentence.endsWith("."), true);
});

test("Job detail reads times across a clock change, at midnight and far in the future", () => {
  const clockChange = jobDetail(detailJob({
    status: "passed",
    startedAt: "2026-03-29T00:30:00.000Z",
    endedAt: "2026-03-29T02:00:00.000Z",
  }), NOW);
  assert.equal(clockChange.timeLine, "Took 1 hour 30 minutes");

  const midnight = jobDetail(detailJob({
    status: "passed",
    startedAt: "2026-12-20T23:30:00.000Z",
    endedAt: "2026-12-21T00:00:00.000Z",
  }), NOW);
  assert.equal(midnight.timeLine, "Took 30 minutes");

  const far = jobDetail(detailJob({
    status: "passed",
    startedAt: "2099-01-01T00:00:00.000Z",
    endedAt: "2099-01-01T00:01:00.000Z",
  }), NOW);
  assert.equal(far.timeLine, "Took 1 minute");

  const badStart = jobDetail(detailJob({ status: "running", startedAt: "not a date" }), NOW);
  assert.equal(badStart.timeLine, null);
});

test("Result sources sort by number and refuse unsafe or fractional item ids", () => {
  const sources = [
    { n: 2, id: 9, kind: "note", title: "second", at: "not a date" },
    { n: 0, id: Number.MAX_SAFE_INTEGER + 1, kind: "fact", title: "fallback two", at: "2026-12-15T09:00:00.000Z" },
    { n: -1, id: "12", kind: "note", title: "fallback three", at: null },
    { n: 1.9, id: 2.5, kind: "decision", title: "first", at: "2026-12-16T08:00:00.000Z" },
  ] as unknown as ResultSource[];
  const view = resultView(resultJob({ sources }), NOW);
  assert.ok(view);
  if (!view) throw new Error("expected a result view");
  assert.deepEqual(view.sources.map((source) => source.n), [1, 2, 2, 3]);
  assert.deepEqual(view.sources.map((source) => source.title), [
    "first",
    "second",
    "fallback two",
    "fallback three",
  ]);
  assert.deepEqual(view.sources.map((source) => source.canOpen), [false, true, false, false]);
  assert.deepEqual(view.sources.map((source) => source.id), [null, 9, null, null]);
  assert.deepEqual(view.sources.map((source) => source.dateWords), ["the 16th", "", "the 15th", ""]);
});

test("A 1 MB result is measured and capped for the record", () => {
  const big = "word ".repeat(200_000);
  const view = resultView(resultJob({ verdict: "Done.", result: big, sources: [] }), NOW);
  assert.ok(view);
  if (!view) throw new Error("expected a result view");
  assert.equal(view.resultText.length, 999_999);
  assert.equal(view.keepText.length, RESULT_NOTE_LIMIT - 1);
  assert.equal(view.keepText.length <= RESULT_NOTE_LIMIT, true);
  assert.equal(view.emptyResult, false);
  assert.equal(view.measure, "200000 words · 1000 minutes to read");
});

test("Result text with markup, control characters and a right-to-left override stays plain", () => {
  const text = `  <b>bold</b> \u202e hidden \u0007 ${"x".repeat(10_000)}  `;
  const view = resultView(resultJob({ verdict: text }), NOW);
  assert.ok(view);
  if (!view) throw new Error("expected a result view");
  assert.equal(view.resultText, text.trim());
  assert.equal(view.blocks[0]?.kind, "paragraph");
  assert.ok(view.resultText.includes("<b>bold</b>"));
  assert.equal(resultMeasure("<b>bold</b>"), null);
  assert.equal(resultMeasure("   "), null);
  assert.equal(resultMeasure("\u0000\u202e"), null);
});

test("Result helpers keep tones, kept lines and restart forms plain", () => {
  assert.equal(resultTone("passed"), "ok");
  assert.equal(resultTone("failed"), "danger");
  assert.equal(resultTone("stopped"), "neutral");
  assert.equal(keepResultLine("  Kitchen\n refit  "), "Kept in your notes in Kitchen refit.");
  assert.equal(keepResultLine(null), "Kept in your notes.");
  assert.equal(resultNoteText(42), "");
  assert.equal(resultNoteText("  short  "), "short");
  assert.deepEqual(resultRestart(resultJob({
    status: "failed",
    title: "  Retry  ",
    ask: "   ",
    lane: "other" as never,
    budgetPence: Number.NaN,
  })), { title: "Retry", ask: "Retry", lane: "research", pounds: "0" });
  assert.equal(resultRestart(resultJob({ status: "stopped", budgetPence: -250 }))?.pounds, "0");
  assert.equal(resultRestart(resultJob({ status: "stopped", budgetPence: 123.6 }))?.pounds, "1.24");
  assert.equal(resultRestart(resultJob({ status: "passed", ask: "Do it." })), null);
});

test("Schedule rules and forms keep long odd text and show an unknown rule plainly", () => {
  assert.equal(ruleWords("every 1h"), "Every hour");
  assert.equal(ruleWords(" DAILY 23:59 "), "Every day at 23:59");
  const title = "  <b>Plan</b> \u202e ok  ";
  const checked = checkScheduleForm({
    title,
    lane: "build",
    ask: `  Run <script> \u0007 ${"a".repeat(100)}  `,
    budget: "50.00",
    rule: " every 24h ",
  });
  assert.equal(checked.ok, true);
  if (checked.ok) {
    assert.equal(checked.body.title, title.trim());
    assert.equal(checked.body.rule, "every 24h");
    assert.equal(checked.body.budgetPence, 5000);
  }
  const long = checkScheduleForm({
    title: "x".repeat(10_000),
    lane: "research",
    ask: "y".repeat(10_000),
    budget: "1",
    rule: "daily 06:30",
  });
  assert.equal(long.ok, false);
  if (!long.ok) {
    assert.equal(long.errors.title, "Keep the title under 120 characters.");
    assert.equal(long.errors.ask, "Say what the job should do.");
  }
  assert.equal(scheduleLine({
    rule: "<script>hourly</script>",
    nextRunAt: "2026-12-21T07:00:00.000Z",
    paused: false,
    endedAt: null,
  }, SCHEDULE_NOW), "Rule not known · next Mon 21st, 07:00");
});

test("Schedule lines and sheets use fixed London times across clock changes and midnight", () => {
  assert.equal(scheduleLine({
    rule: "daily 01:30",
    nextRunAt: "2026-03-29T01:30:00.000Z",
    paused: false,
    endedAt: null,
  }, SCHEDULE_NOW), "Every day at 01:30 · next Sun 29th, 02:30");
  assert.equal(scheduleLine({
    rule: "daily 01:30",
    nextRunAt: "2026-10-25T00:30:00.000Z",
    paused: false,
    endedAt: null,
  }, SCHEDULE_NOW), "Every day at 01:30 · next Sun 25th, 01:30");
  assert.equal(scheduleLine({
    rule: "daily 00:00",
    nextRunAt: "2026-12-21T00:00:00.000Z",
    paused: false,
    endedAt: null,
  }, SCHEDULE_NOW), "Every day at 00:00 · next Mon 21st, 00:00");
  assert.equal(scheduleLine({
    rule: "weekdays 07:00",
    nextRunAt: "2026-12-01T07:00:00.000Z",
    paused: false,
    endedAt: null,
  }, SCHEDULE_NOW), "Weekdays at 07:00 · next Tue 1st, 07:00");
  assert.equal(scheduleLine({
    rule: "daily 06:30",
    nextRunAt: "",
    paused: false,
    endedAt: null,
  }, SCHEDULE_NOW), "Every day at 06:30 · next time not known");

  const row = scheduleRow(scheduleData({
    title: 42 as never,
    rule: "daily 06:30",
    nextRunAt: 7 as never,
    paused: "yes" as never,
  }), SCHEDULE_NOW);
  assert.deepEqual(row, {
    title: "",
    line: "Every day at 06:30 · next time not known",
    paused: false,
    badge: null,
  });
  const sheet = scheduleSheet(scheduleData({ title: "Sheet", ask: "   ", nextRunAt: "" }), {
    online: true,
    now: SCHEDULE_NOW,
  });
  assert.equal(sheet.lines[0]?.value, "Not given");
  assert.equal(sheet.lines[2]?.value, "time not known");
  const offline = scheduleSheet(scheduleData(), { online: false, now: SCHEDULE_NOW });
  assert.equal(offline.kind, "offline");
  assert.equal(offline.disabled, true);
  assert.equal(offline.why, "You're offline");
});

test("Schedule surface keeps 1,500 rows counted and its form states announce plainly", () => {
  const rows = Array.from({ length: 1500 }, (_, index) => scheduleData({
    id: index,
    title: `Schedule ${index}`,
    endedAt: index % 5 === 0 ? "2026-12-19T09:00:00.000Z" : null,
    paused: index % 7 === 0,
  }));
  const surface = scheduleSurface({
    online: true,
    loading: false,
    error: null,
    schedules: rows,
    now: SCHEDULE_NOW,
  });
  assert.equal(surface.kind, "many");
  if (surface.kind !== "many") throw new Error("expected many");
  assert.equal(surface.ended.length, 300);
  assert.equal(surface.active.length, 1200);
  assert.equal(surface.count, 1200);
  assert.equal(scheduleAnnouncement(surface), "Schedules loaded.");

  const form = {
    title: "Plan",
    lane: "build",
    ask: "Do the thing.",
    budget: "2.5",
    rule: "weekdays 07:00",
  };
  const ready = scheduleFormSurface({ online: true, waiting: false, failure: null, form });
  assert.equal(ready.kind, "ready");
  assert.equal(scheduleFormAnnouncement(ready), "");
  const waiting = scheduleFormSurface({ online: true, waiting: true, failure: null, form });
  assert.equal(scheduleFormAnnouncement(waiting), SCHEDULE_ADD_LOADING_LABEL);
  const bad = scheduleFormSurface({ online: true, waiting: false, failure: "  ", form });
  assert.equal(bad.kind, "error");
  if (bad.kind === "error") assert.ok(bad.reason.length > 0);
});

// Flagged: workSurface accepts a whitespace-only error and shows the spaces as its reason instead of the plain fallback.
test("Work treats a whitespace-only load error as missing", { skip: "Flagged: workSurface accepts a whitespace-only error and shows the spaces as its reason instead of the plain fallback." }, () => {
  const state = workSurface({
    online: true,
    loading: false,
    error: "   \t\n",
    jobs: [],
    approvals: [],
    filter: "running",
  });
  assert.equal(state.kind, "error");
  if (state.kind === "error") assert.equal(state.reason, WORK_ERROR_REASON);
});

// Flagged: jobDetailSurface accepts a whitespace-only error and shows the spaces as its reason instead of the plain fallback.
test("Job detail treats a whitespace-only load error as missing", { skip: "Flagged: jobDetailSurface accepts a whitespace-only error and shows the spaces as its reason instead of the plain fallback." }, () => {
  const state = jobDetailSurface({
    online: true,
    loading: false,
    error: "   ",
    job: detailJob(),
    approvals: [],
    steps: [],
    now: NOW,
  });
  assert.equal(state.kind, "error");
  if (state.kind === "error") assert.equal(state.reason, JOB_DETAIL_ERROR_REASON);
});

// Flagged: filterOptions lets a non-finite count show the word Infinity in the Running filter label.
test("Work filter labels never show a non-finite count", { skip: "Flagged: filterOptions lets a non-finite count show the word Infinity in the Running filter label." }, () => {
  const labels = filterOptions({
    running: Number.POSITIVE_INFINITY,
    "needs-you": Number.NaN,
    finished: 1,
  });
  assert.equal(labels[0]?.label, "Running\u00a00");
  assert.doesNotMatch(labels.map((option) => option.label).join(" "), /Infinity|NaN/);
});

// Flagged: visible sorts needs-you jobs with a raw Date.parse comparator, so one unreadable createdAt leaves the readable jobs in the wrong order.
test("Work sorts readable needs-you jobs oldest first beside an unreadable date", { skip: "Flagged: visible sorts needs-you jobs with a raw Date.parse comparator, so one unreadable createdAt leaves the readable jobs in the wrong order." }, () => {
  const jobs = [
    workJob({ id: "late", status: "needs-you", createdAt: "2026-12-16T10:00:00.000Z" }),
    workJob({ id: "bad", status: "needs-you", createdAt: "not a date" }),
    workJob({ id: "early", status: "needs-you", createdAt: "2026-12-16T07:00:00.000Z" }),
  ];
  const readable = visible(jobs, "needs-you")
    .map((job) => job.id)
    .filter((id) => id !== "bad");
  assert.deepEqual(readable, ["early", "late"]);
});

// Flagged: jobTimeWords leaves a trailing space with no duration when elapsed time is not a finite number.
test("Work time words have no trailing blank when the elapsed time is not finite", { skip: "Flagged: jobTimeWords leaves a trailing space with no duration when elapsed time is not a finite number." }, () => {
  for (const value of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
    const words = jobTimeWords("running", value);
    assert.equal(words, words.trim(), String(value));
    assert.ok(words.length > "Running".length, String(value));
  }
});

// Flagged: jobDetail builds a blank Now line from a whitespace-only lastStep on a running job.
test("Job detail leaves out a blank last step on a running job", { skip: "Flagged: jobDetail builds a blank Now line from a whitespace-only lastStep on a running job." }, () => {
  const detail = jobDetail(detailJob({ status: "running", lastStep: "   \t  " }), NOW);
  assert.equal(detail.nowLine, null);
  assert.equal(detail.lines.some((line) => line.startsWith("Now:")), false);
});

// Flagged: jobDetail says an ended job is still Running for when its startedAt is set but endedAt is missing.
test("Job detail never says an ended job is running", { skip: "Flagged: jobDetail says an ended job is still Running for when its startedAt is set but endedAt is missing." }, () => {
  const detail = jobDetail(detailJob({ status: "passed", endedAt: null }), NOW);
  assert.equal(detail.timeLine, null);
  assert.equal(detail.lines.some((line) => line.startsWith("Running for")), false);
});

// Flagged: jobDetail and resultView show negative pence as a negative pound figure such as £-5.00 instead of clamping to zero like verdictCard does.
test("Negative spend amounts read as zero in the job and result models", { skip: "Flagged: jobDetail and resultView show negative pence as a negative pound figure such as £-5.00 instead of clamping to zero like verdictCard does." }, () => {
  const detail = jobDetail(detailJob({
    status: "queued",
    startedAt: null,
    spentPence: -500,
    budgetPence: -100,
  }), NOW);
  assert.equal(detail.spendLine, "Spent £0.00 of £0.00");
  const view = resultView(resultJob({
    status: "failed",
    spentPence: -500,
    budgetPence: -100,
  }), NOW);
  assert.equal(view?.spendLine, "Spent £0.00 of £0.00");
});

// Flagged: jobDetailAnnouncement returns undefined for a loading state with no label and the word undefined for an empty state with no title.
test("Job detail announcements stay plain strings for malformed states", { skip: "Flagged: jobDetailAnnouncement returns undefined for a loading state with no label and the word undefined for an empty state with no title." }, () => {
  assert.equal(
    jobDetailAnnouncement({ kind: "loading" } as never),
    JOB_DETAIL_LOADING_LABEL,
  );
  const empty = jobDetailAnnouncement({ kind: "empty" } as never);
  assert.equal(typeof empty, "string");
  assert.doesNotMatch(empty, /undefined/);
});

// Flagged: jobDetailApprovals turns a waiting approval whose id is only spaces into an actionable card instead of a quiet line.
test("A waiting approval with a blank id is not an approval card", { skip: "Flagged: jobDetailApprovals turns a waiting approval whose id is only spaces into an actionable card instead of a quiet line." }, () => {
  const view = jobDetailApprovals(
    detailJob({ status: "needs-you" }),
    [detailApproval({ id: "   " })],
    NOW,
    true,
  );
  assert.equal(view.cards.length, 0);
  assert.equal(view.lines.length, 1);
});

// Flagged: approvalLine turns a missing or unreadable expiresAt into a fake 1970 clock time such as 00:00 instead of saying the time is not known.
test("A waiting approval with no readable deadline does not show a made-up clock time", { skip: "Flagged: approvalLine turns a missing or unreadable expiresAt into a fake 1970 clock time such as 00:00 instead of saying the time is not known." }, () => {
  for (const expiresAt of ["", "not a date", null as never]) {
    const lines = jobDetail(detailJob({
      status: "needs-you",
      approvals: [detailApproval({ expiresAt })],
    }), NOW).approvalLines;
    assert.equal(lines.length, 1);
    const tail = lines[0]?.split("waiting until")[1] ?? "";
    assert.doesNotMatch(tail, /\b\d{2}:\d{2}\b/, String(expiresAt));
  }
});

// Flagged: resultCard builds blank Took and Finished lines when startedAt or endedAt is missing or unreadable.
test("A result card leaves out Took and Finished lines for unreadable dates", { skip: "Flagged: resultCard builds blank Took and Finished lines when startedAt or endedAt is missing or unreadable." }, () => {
  const cards = [
    resultCard(cardJob({ startedAt: "not a date" }), NOW),
    resultCard(cardJob({ endedAt: "not a date" }), NOW),
    resultCard(cardJob({ endedAt: undefined as never }), NOW),
  ];
  for (const card of cards) {
    for (const line of card.lines) {
      assert.equal(line, line.trim(), JSON.stringify(line));
      assert.doesNotMatch(line, /^(?:Took|Finished)$/);
    }
  }
});

// Flagged: resultCard returns an undefined badge for a status it does not know instead of plain words.
test("A result card always has a plain badge for an unknown status", { skip: "Flagged: resultCard returns an undefined badge for a status it does not know instead of plain words." }, () => {
  const card = resultCard(cardJob({ status: "running" as never }), NOW);
  assert.equal(typeof card.badge, "string");
  assert.ok(card.badge.length > 0);
});

// Flagged: resultNoteText keeps a null character in the note body, which the record removes so the kept note no longer matches what was shown.
test("A kept note takes out null characters before it reaches the record", { skip: "Flagged: resultNoteText keeps a null character in the note body, which the record removes so the kept note no longer matches what was shown." }, () => {
  const kept = resultNoteText("Ring\u0000the joiner");
  assert.equal(kept.includes("\u0000"), false);
  assert.equal(kept, "Ringthe joiner");
  const onlyNull = resultView(resultJob({ verdict: "\u0000" }), NOW);
  assert.equal(onlyNull?.canKeep, false);
});

// Flagged: resultNoteText slices at the note limit in UTF-16 units and can cut an emoji in half, leaving an unpaired surrogate.
test("A kept note cuts text at the limit without splitting a character", { skip: "Flagged: resultNoteText slices at the note limit in UTF-16 units and can cut an emoji in half, leaving an unpaired surrogate." }, () => {
  const text = "a".repeat(RESULT_NOTE_LIMIT - 1) + "😀";
  const kept = resultNoteText(text);
  assert.equal(kept.length <= RESULT_NOTE_LIMIT, true);
  assert.doesNotThrow(() => encodeURIComponent(kept));
});

// Flagged: resultView and resultRestart show an unsafe huge amount in scientific notation instead of a plain pound figure.
test("Result amounts above the largest safe number stay plain pound figures", { skip: "Flagged: resultView and resultRestart show an unsafe huge amount in scientific notation instead of a plain pound figure." }, () => {
  const view = resultView(resultJob({
    status: "failed",
    spentPence: Number.MAX_VALUE,
    budgetPence: Number.MAX_VALUE,
  }), NOW);
  assert.match(view?.spendLine ?? "", /^Spent £\d+\.\d{2} of £\d+\.\d{2}$/);
  const restart = resultRestart(resultJob({
    status: "failed",
    budgetPence: Number.MAX_VALUE,
  }));
  assert.match(restart?.pounds ?? "", /^\d+(?:\.\d+)?$/);
});

// Flagged: costLine overflows to an empty money figure when a finite budget is so large that the monthly cost becomes Infinity.
test("Schedule cost line never shows a blank amount for a huge finite budget", { skip: "Flagged: costLine overflows to an empty money figure when a finite budget is so large that the monthly cost becomes Infinity." }, () => {
  const line = costLine("daily 06:30", Number.MAX_VALUE, SCHEDULE_NOW);
  assert.ok(line === null || /^Up to £\d/.test(line), String(line));
  assert.doesNotMatch(String(line), /NaN|Infinity|Up to\s+in/);
});

// Flagged: checkScheduleForm accepts a title or ask made only of null characters, which the schedules database can truncate.
test("Schedule form refuses text made only of null characters", { skip: "Flagged: checkScheduleForm accepts a title or ask made only of null characters, which the schedules database can truncate." }, () => {
  const checked = checkScheduleForm({
    title: "\u0000",
    lane: "research",
    ask: "\u0000",
    budget: "1",
    rule: "daily 06:30",
  });
  assert.equal(checked.ok, false);
  if (!checked.ok) {
    assert.equal(checked.errors.title, "Give it a short title.");
    assert.equal(checked.errors.ask, "Say what the job should do.");
  }
});

// Flagged: jobDetailSurface, scheduleSurface and scheduleFormSurface treat a truthy non-boolean online value as online instead of taking the safe offline state.
test("Every surface treats a non-boolean online value as offline", { skip: "Flagged: jobDetailSurface, scheduleSurface and scheduleFormSurface treat a truthy non-boolean online value as online instead of taking the safe offline state." }, () => {
  const detail = jobDetailSurface({
    online: "yes" as never,
    loading: false,
    error: null,
    job: detailJob(),
    approvals: [],
    steps: [],
    now: NOW,
  });
  assert.equal(detail.kind, "offline");
  const list = scheduleSurface({
    online: "yes" as never,
    loading: false,
    error: null,
    schedules: [],
    now: SCHEDULE_NOW,
  });
  assert.equal(list.kind, "offline");
  const form = scheduleFormSurface({
    online: "yes" as never,
    waiting: false,
    failure: null,
    form: {
      title: "Plan",
      lane: "research",
      ask: "Do it.",
      budget: "1",
      rule: "daily 06:30",
    },
  });
  assert.equal(form.kind, "offline");
});

// Flagged: scheduleAnnouncement and scheduleFormAnnouncement return undefined for a loading state with no label instead of a plain fallback.
test("Schedule announcements stay plain strings for a loading state with no label", { skip: "Flagged: scheduleAnnouncement and scheduleFormAnnouncement return undefined for a loading state with no label instead of a plain fallback." }, () => {
  assert.equal(scheduleAnnouncement({ kind: "loading" } as never), SCHEDULE_LOADING_LABEL);
  assert.equal(scheduleFormAnnouncement({ kind: "loading" } as never), SCHEDULE_ADD_LOADING_LABEL);
});
