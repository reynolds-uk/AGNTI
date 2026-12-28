// Design pass for a job's detail sheet and its steps: one line for each of the twelve rules.
// 1. Spacing comes only from the 4 px scale through existing spacing classes; no arbitrary bracket values and no inline style: met already.
// 2. Type comes only from existing type classes; body text is never under 16 px on a phone: changed the detail lines, approval lines, errors and steps body to text-md through the design-system Empty and ErrorState; times and labels keep their smaller classes.
// 3. Radius and border come from tokens; colour comes from tokens only in Light and Dark, with no hex or named colour: met already through the design-system components and token colours.
// 4. Every control has rest, hover, pressed, keyboard focus, disabled with a screen-reader reason, and waiting where it can wait: changed Stop, Redirect and Send to be disabled with the offline reason and gave the sent button its disabled reason; the design-system Button, textarea and Dialog already had every state, and Stop, Redirect, Send and Try again show waiting at once.
// 5. Every surface state is designed and none is blank: changed by adding jobDetailSurface and stepsSurface and drawing loading skeleton, empty with Check again as the next step, one item, many items, error with Try again, and offline with its notice and disabled controls.
// 6. Touch targets are at least 44 px and nothing is closer than 8 px to another target: met already through Button, the Sheet close button, the sheet footer and the 8 px gaps.
// 7. Real controls only, reachable in reading order; Enter and Space act; Esc closes a sheet and focus returns; the sheet traps focus: met already through Sheet, Dialog, Button and the textarea.
// 8. Every control has a name, status changes are announced through a live region, and lists are lists: changed by adding the job detail live region from jobDetailAnnouncement and a redirect send live region; lists and labels were already there.
// 9. On a desk the surface uses the width as its neighbours do; on a phone it respects the safe areas: changed by adding the bottom safe-area spacer to the phone sheet when it has no footer; desk width comes from Sheet.
// 10. Feedback within 100 ms of a tap shows pressed or waiting before the network answers: changed loading to draw the skeleton at once instead of after the 150 ms delay, and retry, Stop, Redirect and Send set their waiting state at once.
// 11. Motion only through the existing motion classes, and none when reduced motion is asked for: met already; the skeleton stops under reduced motion and no new animation was added.
// 12. Plain sentence-case words, no jargon or exclamation marks, the same word for the same thing, dates through dates.ts: changed by adding plain loading, error, empty, offline and sent words with Check again and Try again; dates stay in the model through dates.ts.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  JOB_DETAIL_EMPTY_ACTION,
  JOB_DETAIL_EMPTY_BODY,
  JOB_DETAIL_EMPTY_TITLE,
  JOB_DETAIL_ERROR_REASON,
  JOB_DETAIL_ERROR_TITLE,
  JOB_DETAIL_LOADING_LABEL,
  JOB_DETAIL_OFFLINE_BODY,
  JOB_DETAIL_OFFLINE_TITLE,
  JOB_DETAIL_OFFLINE_WHY,
  JOB_DETAIL_RETRY_LABEL,
  JOB_DETAIL_TITLE,
  jobDetailAnnouncement,
  jobDetailSheetTitle,
  jobDetailSurface,
} from "../src/job-detail-model.ts";
import type { JobApproval, JobDetailInput, JobDetailSurfaceInput } from "../src/job-detail-model.ts";
import {
  STEPS_EMPTY_ACTION,
  STEPS_EMPTY_BODY,
  STEPS_EMPTY_TITLE,
  stepsSurface,
} from "../src/job-steps-model.ts";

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
    createdAt: new Date(now.getTime() - 10 * 60_000).toISOString(),
    expiresAt: new Date(now.getTime() + 50 * 60_000).toISOString(),
    answeredAt: null,
    answeredHow: null,
    ...overrides,
  };
}

function input(overrides: Partial<JobDetailSurfaceInput> = {}): JobDetailSurfaceInput {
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

test("no loaded steps yet while online is the loading state with its skeleton label", () => {
  const beforeStart = jobDetailSurface(input());
  assert.equal(beforeStart.kind, "loading");
  if (beforeStart.kind !== "loading") throw new Error("expected loading");
  assert.equal(beforeStart.label, JOB_DETAIL_LOADING_LABEL);
  assert.equal(JOB_DETAIL_LOADING_LABEL, "Loading steps");
  assert.equal(beforeStart.detail.title, "Find suppliers");
  assert.equal(jobDetailAnnouncement(beforeStart), JOB_DETAIL_LOADING_LABEL);

  const loading = jobDetailSurface(input({ loading: true, approvals: [], steps: [] }));
  assert.equal(loading.kind, "loading");
  if (loading.kind !== "loading") throw new Error("expected loading");
  assert.equal(loading.label, JOB_DETAIL_LOADING_LABEL);
});

test("a failed load is the error state with the plain reason, even while loading", () => {
  const reason = "The Record machine did not answer.";
  const state = jobDetailSurface(input({ error: reason, loading: true }));

  assert.equal(state.kind, "error");
  if (state.kind !== "error") throw new Error("expected error");
  assert.equal(state.title, JOB_DETAIL_ERROR_TITLE);
  assert.equal(JOB_DETAIL_ERROR_TITLE, "Couldn't load the steps");
  assert.equal(state.reason, reason);
  assert.equal(jobDetailAnnouncement(state), "");
  assert.doesNotMatch(`${state.title}. ${state.reason}`, /!/);

  const fallback = jobDetailSurface(input({ error: "", approvals: [], steps: [] }));
  assert.equal(fallback.kind, "error");
  if (fallback.kind !== "error") throw new Error("expected error");
  assert.equal(fallback.reason, JOB_DETAIL_ERROR_REASON);
  assert.match(fallback.reason, /^[A-Z][^.!?]*\.$/);
});

test("no steps or approvals is the empty state with one sentence and Check again", () => {
  const state = jobDetailSurface(input({ approvals: [], steps: [] }));

  assert.equal(state.kind, "empty");
  if (state.kind !== "empty") throw new Error("expected empty");
  assert.equal(state.title, JOB_DETAIL_EMPTY_TITLE);
  assert.equal(state.body, JOB_DETAIL_EMPTY_BODY);
  assert.equal(state.action, JOB_DETAIL_EMPTY_ACTION);
  assert.equal(JOB_DETAIL_EMPTY_TITLE, "No steps yet");
  assert.equal(JOB_DETAIL_EMPTY_ACTION, "Check again");
  assert.equal(JOB_DETAIL_EMPTY_BODY, STEPS_EMPTY_BODY);
  assert.equal(JOB_DETAIL_EMPTY_ACTION, STEPS_EMPTY_ACTION);
  assert.equal(JOB_DETAIL_EMPTY_TITLE, STEPS_EMPTY_TITLE);
  assert.match(state.body, /^[A-Z][^.!?]*\.$/);
  assert.doesNotMatch(`${state.title}. ${state.body}`, /!/);
  assert.equal(jobDetailAnnouncement(state), "No steps yet.");
  assert.equal(JOB_DETAIL_RETRY_LABEL, "Try again");
});

test("one step or one approval is the one-item state", () => {
  const stepState = jobDetailSurface(input({
    approvals: [],
    steps: [{ at: stepAt, line: "Read the brief" }],
  }));
  assert.equal(stepState.kind, "one");
  if (stepState.kind !== "one") throw new Error("expected one");
  assert.deepEqual(stepState.approvals, []);
  assert.equal(stepState.steps.length, 1);
  assert.equal(stepState.steps[0].line, "Read the brief");
  assert.equal(stepState.detail.title, "Find suppliers");
  assert.equal(jobDetailAnnouncement(stepState), "Steps loaded.");

  const approvalState = jobDetailSurface(input({ approvals: [approval()], steps: [] }));
  assert.equal(approvalState.kind, "one");
  if (approvalState.kind !== "one") throw new Error("expected one");
  assert.equal(approvalState.approvals.length, 1);
  assert.equal(approvalState.steps.length, 0);
});

test("two or more items are the many-items state with steps newest first", () => {
  const state = jobDetailSurface(input({
    approvals: [approval()],
    steps: [
      { at: olderAt, line: "Opened the brief" },
      { at: stepAt, line: "Read the brief" },
    ],
  }));

  assert.equal(state.kind, "many");
  if (state.kind !== "many") throw new Error("expected many");
  assert.equal(state.approvals.length, 1);
  assert.deepEqual(state.steps.map((line) => line.line), ["Read the brief", "Opened the brief"]);
  assert.equal(state.detail.approvalLines.length, 1);
  assert.equal(jobDetailAnnouncement(state), "Steps loaded.");
});

test("offline wins over every other state and says so with the disabled button's reason", () => {
  const cases: Partial<JobDetailSurfaceInput>[] = [
    { loading: true },
    { error: "Network is down." },
    { approvals: [], steps: [] },
    { approvals: [], steps: [{ at: stepAt, line: "Read the brief" }] },
    {
      approvals: [approval()],
      steps: [
        { at: olderAt, line: "Opened the brief" },
        { at: stepAt, line: "Read the brief" },
      ],
    },
  ];

  for (const change of cases) {
    const state = jobDetailSurface(input({ ...change, online: false }));
    assert.equal(state.kind, "offline");
    if (state.kind !== "offline") throw new Error("expected offline");
    assert.equal(state.title, JOB_DETAIL_OFFLINE_TITLE);
    assert.equal(state.body, JOB_DETAIL_OFFLINE_BODY);
    assert.equal(state.why, JOB_DETAIL_OFFLINE_WHY);
    assert.equal(state.title, "You're offline");
    assert.equal(state.why, "You're offline");
    assert.equal(state.detail.title, "Find suppliers");
    assert.match(state.body, /online/);
    assert.doesNotMatch(`${state.title}. ${state.body}`, /!/);
    assert.equal(jobDetailAnnouncement(state), "You're offline.");
  }
});

test("loading moves to each other state and back", () => {
  const loading = jobDetailSurface(input({ loading: true, approvals: [], steps: [] }));
  assert.equal(loading.kind, "loading");

  const cases: Array<[string, Partial<JobDetailSurfaceInput>, string]> = [
    ["error", { loading: false, error: "Network is down." }, "error"],
    ["empty", { loading: false, approvals: [], steps: [] }, "empty"],
    ["one", { loading: false, approvals: [], steps: [{ at: stepAt, line: "Read the brief" }] }, "one"],
    [
      "many",
      {
        loading: false,
        approvals: [],
        steps: [
          { at: olderAt, line: "Opened the brief" },
          { at: stepAt, line: "Read the brief" },
        ],
      },
      "many",
    ],
    ["offline", { loading: false, online: false }, "offline"],
  ];

  for (const [name, change, kind] of cases) {
    const state = jobDetailSurface(input(change));
    assert.equal(state.kind, kind, `${loading.kind} to ${name}`);
  }

  const backToLoading = jobDetailSurface(input({
    loading: true,
    approvals: [],
    steps: [{ at: stepAt, line: "Read the brief" }],
  }));
  assert.equal(backToLoading.kind, "loading");
});

test("a running job keeps the now line when an approval card takes the top box", () => {
  const runningWithApproval = job({ approvals: [approval()] });
  const withCard = jobDetailSurface(input({
    job: runningWithApproval,
    approvals: [approval()],
    steps: [],
    canAnswer: true,
  }));
  assert.equal(withCard.detail.nowLine, "Now: Reading the brief");
  assert.deepEqual(withCard.detail.lines, [
    "Now: Reading the brief",
    "Running for 4 minutes",
    "Spent £2.50 of £10.00",
  ]);

  const withoutCard = jobDetailSurface(input({
    job: runningWithApproval,
    approvals: [approval()],
    steps: [],
    canAnswer: false,
  }));
  assert.equal(withoutCard.detail.nowLine, null);
  assert.deepEqual(withoutCard.detail.lines, [
    "Running for 4 minutes",
    "Spent £2.50 of £10.00",
  ]);
});

test("the steps section is empty, one or many with the same empty words and next step", () => {
  const empty = stepsSurface({ steps: [], now });
  assert.deepEqual(empty, {
    kind: "empty",
    title: STEPS_EMPTY_TITLE,
    body: STEPS_EMPTY_BODY,
    action: STEPS_EMPTY_ACTION,
  });
  assert.match(empty.kind === "empty" ? empty.body : "", /^[A-Z][^.!?]*\.$/);

  const one = stepsSurface({ steps: [{ at: stepAt, line: "Started" }], now });
  assert.equal(one.kind, "one");
  if (one.kind !== "one") throw new Error("expected one");
  assert.equal(one.count, 1);
  assert.equal(one.lines.length, 1);

  const many = stepsSurface({
    steps: [
      { at: olderAt, line: "Opened the brief" },
      { at: stepAt, line: "Read the brief" },
      { at: new Date(now.getTime() - 180_000).toISOString(), line: "Started" },
    ],
    now,
  });
  assert.equal(many.kind, "many");
  if (many.kind !== "many") throw new Error("expected many");
  assert.equal(many.count, 3);
  assert.deepEqual(many.lines.map((line) => line.line), ["Read the brief", "Opened the brief", "Started"]);
});

test("the sheet title is the whole job title once read and Job while loading or unreadable", () => {
  assert.equal(JOB_DETAIL_TITLE, "Job");
  const longTitle = "Compare three quotes for repairing the garden wall, replacing the gate and repainting the shed";
  const loaded = jobDetailSurface(input({
    approvals: [],
    steps: [{ at: stepAt, line: "Read the brief" }],
    job: job({ title: longTitle }),
  }));
  assert.equal(jobDetailSheetTitle(loaded), longTitle);

  const empty = jobDetailSurface(input({ approvals: [], steps: [] }));
  assert.equal(jobDetailSheetTitle(empty), "Find suppliers");

  for (const state of [
    jobDetailSurface(input()),
    jobDetailSurface(input({ error: "The job's steps could not be loaded." })),
    jobDetailSurface(input({ online: false })),
  ]) {
    assert.equal(jobDetailSheetTitle(state), "Job", state.kind);
  }

  const untitled = jobDetailSurface(input({
    approvals: [],
    steps: [],
    job: job({ title: "   " }),
  }));
  assert.equal(jobDetailSheetTitle(untitled), "Job");
  assert.equal(jobDetailSheetTitle(null as never), "Job");
});

test("the sheet passes the job title to its heading, keeps the updated line and draws no second title heading", () => {
  const detail = readFileSync(fileURLToPath(new URL("../src/job-detail.tsx", import.meta.url)), "utf8");
  assert.match(detail, /<Sheet\s+open=\{open\}\s+title=\{sheetTitle\}/);
  assert.match(detail, /const sheetTitle = jobDetailSheetTitle\(surface\);/);
  assert.doesNotMatch(detail, /title="Job detail"/);
  assert.doesNotMatch(detail, /<h[1-6][^>]*>\{detail\.title\}<\/h[1-6]>/);
  assert.match(detail, /\{updated !== null && \(\s*<span className="text-sm text-text-tertiary">\{updated\}<\/span>\s*\)\}/);
});

test("the surface is pure and leaves its input unchanged", () => {
  const sample = input({
    approvals: [approval()],
    steps: [
      { at: olderAt, line: "Opened the brief" },
      { at: stepAt, line: "Read the brief" },
    ],
  });
  const snapshot = structuredClone(sample);
  const first = jobDetailSurface(sample);
  const second = jobDetailSurface(sample);
  assert.deepEqual(first, second);
  assert.deepEqual(sample, snapshot);
});
