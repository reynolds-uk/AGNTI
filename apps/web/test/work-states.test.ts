// Design pass for the Work screen: one line for each of the twelve rules.
// 1. Spacing comes only from the 4 px scale through existing spacing classes; no arbitrary px or rem values and no inline style: changed the budget bar from an inline width style to width classes and replaced the arbitrary grid template and button-selector variant with token classes and grid/flex.
// 2. Type comes only from existing type classes; body text is never under 16 px on a phone: changed result lines, reasons, the approval reason and note to text-md; lane, time, model and asked-at metadata keep their smaller classes.
// 3. Radius and border come from tokens; colour comes from tokens only in Light and Dark, with no hex or named colour: met already through the design-system components and token colours.
// 4. Every control has rest, hover, pressed, keyboard focus, disabled with a screen-reader reason, and waiting where it can wait: changed New job and Try again to be disabled with a reason offline, gave the approval reason toggle hover, pressed, focus and 44 px states, and gave disabled approval and Redirect controls a screen-reader reason; waiting rings and other design-system controls already had every state.
// 5. Every surface state is designed and none is blank: loading skeleton, empty with a next step, one item, many items, error with Try again, and offline: changed by adding workSurface and drawing every state from it, with one state for one job or approval, many for more, and New job as the empty next step.
// 6. Touch targets are at least 44 px and nothing is closer than 8 px to another target: changed the approval reason toggle to min-h-tap and min-w-tap; buttons, cards, segments and their gaps were already at least 44 px and 8 px apart.
// 7. Real controls only, reachable in reading order; Enter and Space act; Esc closes a sheet and focus returns; the sheet traps focus: met already through Button, the card title buttons, Segmented, Sheet and Dialog.
// 8. Every control has a name, status changes are announced through a live region, and lists are lists: changed by adding the workAnnouncement live region and an expanded state and name for the reason toggle; names and list labels were already there.
// 9. On a desk the surface uses the width as its neighbours do; on a phone it respects the safe areas: met already for Page width and phone safe-area padding; changed by adding the bottom safe-area spacer to the finished detail sheet on phones.
// 10. Feedback within 100 ms of a tap shows pressed or waiting before the network answers: changed loading to draw the skeleton at once instead of after a delay; approval answers and retry already set waiting or loading at once.
// 11. Motion only through the existing motion classes, and none when reduced motion is asked for: changed by using the existing duration-fast class on the reason toggle; no new animation was added and the existing motion tokens stop under reduced motion.
// 12. Plain sentence-case words, no jargon or exclamation marks, the same word for the same thing, dates through dates.ts: changed by adding plain loading, empty and offline words; dates stay in the model through dates.ts.

import test from "node:test";
import assert from "node:assert/strict";
import {
  WORK_EMPTY,
  WORK_EMPTY_ACTION,
  WORK_ERROR_TITLE,
  WORK_LOADING_LABEL,
  WORK_OFFLINE_BODY,
  WORK_OFFLINE_TITLE,
  WORK_OFFLINE_WHY,
  WORK_RETRY_LABEL,
  workAnnouncement,
  workSurface,
} from "../src/work-model.ts";
import type { Filter, JobRow, WorkSurfaceInput } from "../src/work-model.ts";
import type { Approval } from "../src/work-api.ts";

function job(overrides: Partial<JobRow> & Pick<JobRow, "id" | "status">): JobRow {
  return {
    title: overrides.id,
    lane: "research",
    spentPence: 0,
    budgetPence: 1000,
    model: null,
    lastStep: null,
    verdict: null,
    createdAt: "2026-12-16T09:00:00.000Z",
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
    createdAt: "2026-12-16T09:00:00.000Z",
    expiresAt: "2026-12-17T09:00:00.000Z",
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

function running(id: string, startedAt = "2026-12-16T08:00:00.000Z"): JobRow {
  return job({ id, status: "running", startedAt });
}

test("no jobs yet while online is loading, even before the loading flag is set", () => {
  const beforeStart = workSurface(input({ jobs: null, approvals: null }));
  assert.equal(beforeStart.kind, "loading");
  if (beforeStart.kind !== "loading") throw new Error("expected loading");
  assert.equal(beforeStart.label, WORK_LOADING_LABEL);
  assert.equal(WORK_LOADING_LABEL, "Loading jobs");

  const loading = workSurface(input({ loading: true }));
  assert.equal(loading.kind, "loading");
  if (loading.kind !== "loading") throw new Error("expected loading");
  assert.equal(loading.label, WORK_LOADING_LABEL);
});

test("a failed load is the error state with the plain reason, even while loading", () => {
  const reason = "The Record machine did not answer.";
  const state = workSurface(input({ error: reason, loading: true, jobs: null, approvals: null }));

  assert.equal(state.kind, "error");
  if (state.kind !== "error") throw new Error("expected error");
  assert.equal(state.title, WORK_ERROR_TITLE);
  assert.equal(WORK_ERROR_TITLE, "Couldn't load jobs");
  assert.equal(state.reason, reason);
  assert.doesNotMatch(`${state.title}. ${state.reason}`, /!/);
});

test("no items for a filter is the empty state with one sentence and New job as its next step", () => {
  const filters: Filter[] = ["running", "needs-you", "finished"];
  for (const filter of filters) {
    const state = workSurface(input({ filter }));
    assert.equal(state.kind, "empty", filter);
    if (state.kind !== "empty") throw new Error("expected empty");
    assert.equal(state.filter, filter);
    assert.equal(state.title, WORK_EMPTY[filter].title);
    assert.equal(state.body, WORK_EMPTY[filter].body);
    assert.equal(state.action, WORK_EMPTY_ACTION);
    assert.equal(WORK_EMPTY_ACTION, "New job");
    assert.match(state.body, /^[A-Z][^.!?]*\.$/);
    assert.doesNotMatch(`${state.title}. ${state.body}`, /!/);
  }

  const onlyApproval = workSurface(input({ filter: "running", approvals: [approval()] }));
  assert.equal(onlyApproval.kind, "empty");
});

test("one job or one waiting approval is the one-item state", () => {
  const only = running("run-1");
  const runningState = workSurface(input({ jobs: [only], approvals: [approval()] }));
  assert.equal(runningState.kind, "one");
  if (runningState.kind !== "one") throw new Error("expected one");
  assert.deepEqual(runningState.rows, [only]);
  assert.deepEqual(runningState.approvals, []);

  const waiting = approval({ id: "a1" });
  const needsState = workSurface(input({ filter: "needs-you", approvals: [waiting] }));
  assert.equal(needsState.kind, "one");
  if (needsState.kind !== "one") throw new Error("expected one");
  assert.deepEqual(needsState.rows, []);
  assert.deepEqual(needsState.approvals, [waiting]);

  const finished = job({ id: "done", status: "passed", endedAt: "2026-12-16T09:04:00.000Z" });
  const finishedState = workSurface(input({ filter: "finished", jobs: [finished] }));
  assert.equal(finishedState.kind, "one");
  if (finishedState.kind !== "one") throw new Error("expected one");
  assert.deepEqual(finishedState.rows, [finished]);
});

test("two or more items are the many-items state in visible order", () => {
  const jobs = [
    running("late", "2026-12-16T10:00:00.000Z"),
    job({ id: "queued", status: "queued", createdAt: "2026-12-16T07:00:00.000Z" }),
    running("early", "2026-12-16T08:00:00.000Z"),
  ];
  const state = workSurface(input({ jobs }));
  assert.equal(state.kind, "many");
  if (state.kind !== "many") throw new Error("expected many");
  assert.deepEqual(state.rows.map((row) => row.id), ["queued", "early", "late"]);

  const waitingJob = job({ id: "wait-job", status: "needs-you" });
  const other = job({ id: "other-job", status: "needs-you" });
  const both = workSurface(input({
    filter: "needs-you",
    jobs: [waitingJob, other],
    approvals: [approval({ id: "a1", jobId: "wait-job" })],
  }));
  assert.equal(both.kind, "many");
  if (both.kind !== "many") throw new Error("expected many");
  assert.deepEqual(both.rows.map((row) => row.id), ["other-job"], "a job shown as an approval is not shown again");
  assert.equal(both.approvals.length, 1);
});

test("offline wins over every other state and says so with the reason the buttons are disabled", () => {
  const cases: Partial<WorkSurfaceInput>[] = [
    { jobs: null, approvals: null, loading: true },
    { error: "Network is down." },
    { jobs: [], approvals: [] },
    { jobs: [running("run-1")] },
    { jobs: [running("run-1", "2026-12-16T08:00:00.000Z"), running("run-2", "2026-12-16T09:00:00.000Z")] },
    { filter: "needs-you", approvals: [approval()] },
  ];

  for (const change of cases) {
    const state = workSurface(input({ ...change, online: false }));
    assert.equal(state.kind, "offline");
    if (state.kind !== "offline") throw new Error("expected offline");
    assert.equal(state.title, WORK_OFFLINE_TITLE);
    assert.equal(state.body, WORK_OFFLINE_BODY);
    assert.equal(state.why, WORK_OFFLINE_WHY);
    assert.equal(state.title, "You're offline");
    assert.equal(state.why, "You're offline");
    assert.equal(WORK_RETRY_LABEL, "Try again");
    assert.match(state.body, /online/);
    assert.doesNotMatch(`${state.title}. ${state.body}`, /!/);
  }
});

test("loading moves to each other state and back", () => {
  const loading = workSurface(input({ loading: true }));
  assert.equal(loading.kind, "loading");

  const cases: Array<[string, Partial<WorkSurfaceInput>, string]> = [
    ["error", { loading: false, error: "Network is down." }, "error"],
    ["empty", { loading: false, jobs: [], approvals: [] }, "empty"],
    ["one", { loading: false, jobs: [running("run-1")], approvals: [] }, "one"],
    ["many", {
      loading: false,
      jobs: [running("run-1"), running("run-2", "2026-12-16T09:00:00.000Z")],
      approvals: [],
    }, "many"],
    ["offline", { loading: false, online: false }, "offline"],
  ];

  for (const [name, change, kind] of cases) {
    const state = workSurface(input(change));
    assert.equal(state.kind, kind, `${loading.kind} to ${name}`);
  }

  const backToLoading = workSurface(input({ loading: true, jobs: [running("run-1")] }));
  assert.equal(backToLoading.kind, "loading");
});

test("the live region announces loading, loaded, empty and offline, leaving errors to alerts", () => {
  assert.equal(workAnnouncement(workSurface(input({ loading: true }))), WORK_LOADING_LABEL);
  assert.equal(workAnnouncement(workSurface(input({ jobs: [running("run-1")] }))), "Jobs loaded.");
  assert.equal(
    workAnnouncement(workSurface(input({
      jobs: [running("run-1"), running("run-2", "2026-12-16T09:00:00.000Z")],
    }))),
    "Jobs loaded.",
  );
  assert.equal(workAnnouncement(workSurface(input())), "Nothing running.");
  assert.equal(
    workAnnouncement(workSurface(input({ filter: "needs-you" }))),
    "Nothing waits on you.",
  );
  assert.equal(
    workAnnouncement(workSurface(input({ filter: "finished" }))),
    "Nothing finished yet.",
  );
  assert.equal(workAnnouncement(workSurface(input({ online: false }))), "You're offline.");
  assert.equal(workAnnouncement(workSurface(input({ error: "No answer." }))), "");
});

test("a state never changes its input and carries no empty words", () => {
  const jobs = [
    job({ id: "wait-job", status: "needs-you", title: "Find suppliers" }),
    job({ id: "other-job", status: "needs-you", title: "Compare prices" }),
    running("run-1"),
  ];
  const approvals = [approval({ id: "a1", jobId: "wait-job" })];
  const snapshot = structuredClone({ jobs, approvals });
  const state = workSurface(input({ filter: "needs-you", jobs, approvals }));

  assert.equal(state.kind, "many");
  if (state.kind !== "many") throw new Error("expected many");
  assert.ok(state.rows.every((row) => row.title.length > 0));
  assert.ok(state.approvals.every((entry) => entry.jobTitle.length > 0));
  assert.deepEqual({ jobs, approvals }, snapshot);
});
