import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { states } from "../src/gallery/work-data.ts";
import {
  WORK_EMPTY_ACTION,
  WORK_FILTER_LABELS,
  WORK_GROUP_APPROVALS,
  WORK_GROUP_JOBS,
  counts,
  filterOptions,
  jobTimeWords,
  needsYouCount,
  openingFilter,
  workSurface,
} from "../src/work-model.ts";
import type { Filter, JobRow } from "../src/work-model.ts";
import type { Approval } from "../src/work-api.ts";
import {
  SCHEDULE_EMPTY_ADD,
  SCHEDULE_EMPTY_BODY,
  SCHEDULE_EMPTY_TITLE,
  scheduleSurface,
} from "../src/schedule-model.ts";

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

function approval(id: string, jobId = `job-${id}`): Approval {
  return {
    id,
    jobId,
    jobTitle: `Job ${id}`,
    amountPence: 1200,
    reason: "Need a sample.",
    createdAt: "2026-12-24T09:00:00.000Z",
    expiresAt: "2026-12-25T09:00:00.000Z",
  };
}

function sourceOf(path: string): string {
  return readFileSync(new URL(path, import.meta.url), "utf8");
}

test("Work opens on Needs you when anything needs the owner, otherwise on Running", () => {
  const running = job({ id: "running", status: "running", startedAt: "2026-12-24T08:00:00.000Z" });
  const finished = job({ id: "finished", status: "passed", endedAt: "2026-12-24T08:30:00.000Z" });
  const stuck = job({ id: "stuck", status: "needs-you" });
  const waiting = approval("a1");

  assert.equal(openingFilter([], []), "running");
  assert.equal(openingFilter([running], []), "running");
  assert.equal(openingFilter([finished], []), "running");
  assert.equal(openingFilter([], [waiting]), "needs-you");
  assert.equal(openingFilter([stuck], []), "needs-you");
  assert.equal(openingFilter([stuck], [waiting]), "needs-you");
  assert.equal(openingFilter(null, []), "running");
  assert.equal(openingFilter([], null), "running");
});

test("Needs you counts each waiting job once, as an approval or as a job", () => {
  const jobs = [
    job({ id: "stuck-1", status: "needs-you" }),
    job({ id: "stuck-2", status: "needs-you" }),
    job({ id: "running", status: "running", startedAt: "2026-12-24T08:00:00.000Z" }),
    job({ id: "finished", status: "passed", endedAt: "2026-12-24T08:30:00.000Z" }),
  ];
  const approvals = [approval("a1", "stuck-1")];

  assert.equal(needsYouCount(jobs, approvals), 2);
  assert.equal(counts(jobs)["needs-you"], 2);

  const surface = workSurface({
    online: true,
    loading: false,
    error: null,
    jobs,
    approvals,
    filter: "needs-you",
  });
  assert.equal(surface.kind, "many");
  if (surface.kind !== "many") throw new Error("expected many");
  assert.equal(surface.approvals.length, 1);
  assert.deepEqual(surface.rows.map((row) => row.id), ["stuck-2"]);
  assert.equal(surface.approvals.length + surface.rows.length, needsYouCount(jobs, approvals));

  const onlyApproval = workSurface({
    online: true,
    loading: false,
    error: null,
    jobs: [],
    approvals: [approval("a1")],
    filter: "needs-you",
  });
  assert.equal(onlyApproval.kind, "one");
  if (onlyApproval.kind !== "one") throw new Error("expected one");
  assert.equal(onlyApproval.approvals.length, 1);
  assert.equal(onlyApproval.rows.length, 0);
  assert.equal(needsYouCount([], [approval("a1")]), 1);
});

test("the opening choice runs once and never replaces a filter while the person is looking", () => {
  const source = sourceOf("../src/screens/Work.tsx");
  assert.match(source, /if \(!opened\.current\) \{/);
  assert.match(source, /opened\.current = true;\s+setFilter\(openingFilter\(rows, waiting\)\);/);
  assert.match(source, /const pickFilter = \(next: Filter\) => \{\s+opened\.current = true;\s+setFilter\(next\);/);
  assert.match(source, /useEffect\(\(\) => \{ void load\(\); \}, \[\]\);/);
});

test("the three filter labels use non-breaking spaces so they never wrap at 320 px", () => {
  const options = filterOptions({ running: 3, "needs-you": 4, finished: 7 });
  assert.deepEqual(options.map((option) => option.value), ["running", "needs-you", "finished"]);
  for (const option of options) {
    assert.equal(option.label.includes(" "), false, option.label);
    assert.equal(option.label.replace(/\u00a0/g, " "), `${WORK_FILTER_LABELS[option.value]} ${({ running: 3, "needs-you": 4, finished: 7 })[option.value]}`);
  }
  assert.deepEqual(
    filterOptions(null).map((option) => option.label),
    ["Running", "Needs\u00a0you", "Finished"],
  );
  const source = sourceOf("../src/screens/Work.tsx");
  assert.match(source, /<Segmented label="Show" small value=\{filter\} onChange=\{pickFilter\} options=\{options\} \/>/);
});

test("Needs you draws approvals and the other waiting jobs under their own named headings", () => {
  assert.equal(WORK_GROUP_APPROVALS, "Approvals");
  assert.equal(WORK_GROUP_JOBS, "Jobs that need you");
  const source = sourceOf("../src/screens/Work.tsx");
  assert.match(source, /<SectionHeader title=\{WORK_GROUP_APPROVALS\} count=\{surface\.approvals\.length\} \/>/);
  assert.match(source, /<SectionHeader title=\{WORK_GROUP_JOBS\} count=\{surface\.rows\.length\} \/>/);
});

test("a running job card says what its time is", () => {
  assert.equal(jobTimeWords("running", 175 * 60 * 1000), "Running 2h 55m");
  assert.equal(jobTimeWords("stopping", 65 * 1000), "Stopping 1m 05s");
  assert.equal(jobTimeWords("queued", 5 * 1000), "Queued 5s");
  assert.equal(jobTimeWords("needs-you", 42 * 60 * 1000), "Waiting 42m 00s");
  const source = sourceOf("../src/work.tsx");
  assert.match(source, /jobTimeWords\(job\.status, elapsed\)/);
});

test("the empty schedules row says No schedules yet and offers a quiet Add", () => {
  const surface = scheduleSurface({
    online: true,
    loading: false,
    error: null,
    schedules: [],
    now: new Date("2026-12-24T12:00:00.000Z"),
  });
  assert.equal(surface.kind, "empty");
  if (surface.kind !== "empty") throw new Error("expected empty");
  assert.equal(surface.title, SCHEDULE_EMPTY_TITLE);
  assert.equal(surface.title, "No schedules yet");
  assert.equal(surface.body, SCHEDULE_EMPTY_BODY);
  assert.match(surface.body, /^[A-Z][^.!?]*\.$/);
  assert.equal(SCHEDULE_EMPTY_ADD, "Add");

  const source = sourceOf("../src/schedules.tsx");
  assert.doesNotMatch(source, /<Empty\b/);
  assert.match(source, /<Button look="quiet" onClick=\{\(\) => setAdding\(true\)\}>\{SCHEDULE_EMPTY_ADD\}<\/Button>/);
  assert.match(source, /<Button look="quiet" onClick=\{\(\) => setAdding\(true\)\}>Add a schedule<\/Button>/);
  assert.match(source, /SCHEDULE_EMPTY_ADD/);
});

test("the gallery Work states agree on their numbers and one has two jobs asking for a yes", () => {
  let fullDays = 0;
  for (const state of states) {
    const replies = Object.entries(state.replies);
    const running = replies.find(([key]) => key === "GET /api/jobs?filter=running")?.[1];
    const needs = replies.find(([key]) => key === "GET /api/jobs?filter=needs-you")?.[1];
    const finished = replies.find(([key]) => key === "GET /api/jobs?filter=finished")?.[1];
    const waiting = replies.find(([key]) => key === "GET /api/approvals")?.[1];
    if (
      !running || !needs || !finished || !waiting ||
      !("status" in running) || !("status" in needs) || !("status" in finished) ||
      running.status >= 400 || needs.status >= 400 || finished.status >= 400
    ) continue;
    const jobs = [
      ...((running.body as { jobs: JobRow[] }).jobs),
      ...((needs.body as { jobs: JobRow[] }).jobs),
      ...((finished.body as { jobs: JobRow[] }).jobs),
    ];
    const approvals = (waiting.body as { approvals: Approval[] }).approvals;
    const need = needsYouCount(jobs, approvals);
    if (state.state === "A full day") {
      assert.equal(need, 2);
      fullDays++;
      assert.match(state.note ?? "", /Two things need you: two jobs that each ask for your yes\./);
      assert.equal(openingFilter(jobs, approvals), "needs-you");
      assert.equal(counts(jobs).running, 3);
      assert.equal(counts(jobs).finished, 7);
      assert.match(state.note ?? "", /Three jobs are running, seven are finished and one of those stopped\./);
    }
    if (state.state === "One job running") {
      assert.equal(need, 0);
      assert.equal(counts(jobs).running, 1);
      assert.equal(counts(jobs).finished, 0);
      assert.equal(openingFilter(jobs, approvals), "running");
    }
    if (state.state === "A job over its budget") {
      assert.equal(need, 0);
      assert.equal(counts(jobs).running, 1);
      assert.equal(counts(jobs).finished, 0);
      assert.equal(openingFilter(jobs, approvals), "running");
    }
  }
  assert.equal(fullDays, 1);
  assert.equal(WORK_EMPTY_ACTION, "New job");
});

test("the Work filter model keeps all three named filters in reading order", () => {
  const names: Filter[] = ["running", "needs-you", "finished"];
  assert.deepEqual(filterOptions(null).map((option) => option.value), names);
});
