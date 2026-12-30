// Design pass for the schedules sheet, model rules and worker profiles: one line for each of the twelve rules.
// 1. Spacing comes only from the 4 px scale through existing spacing classes; no arbitrary bracket values and no inline style: met already.
// 2. Type comes only from existing type classes; body text is never under 16 px on a phone: changed the schedule cost line, action error and ended heading from text-sm to text-md, and the workers problem lines from text-sm to text-md.
// 3. Radius and border come from tokens; colour comes from tokens only in Light and Dark, with no hex or named colour: changed the schedule cost line from text-muted to token text-text-secondary; other colours were already tokens.
// 4. Every control has rest, hover, pressed, keyboard focus, disabled with a screen-reader reason, and waiting where it can wait: changed the schedule actions to carry a disabled reason while another change is being saved, made Add schedule disabled offline with its reason, and kept waiting rings on Add schedule, Pause, Resume and End.
// 5. Every surface state is designed and none is blank: loading skeleton, empty with a next step, one item, many items, error with Try again, and offline: changed by adding scheduleSurface, scheduleFormSurface, rulesSurface and workersSurface and drawing every state from them.
// 6. Touch targets are at least 44 px and nothing is closer than 8 px to another target: met already through the design-system Button, Field, Segmented, ListRow and ListGroup, with gap stacks of at least 8 px.
// 7. Real controls only, reachable in reading order; Enter and Space act; Esc closes a sheet and focus returns; the sheet traps focus: met already through Sheet, Dialog, Button, Field, ListRow and Segmented.
// 8. Every control has a name, status changes are announced through a live region, and lists are lists: changed by adding live-status announcements for loading, loaded, offline and saved changes, with the sheet's failure and action failures kept as alerts; list markup was already there.
// 9. On a desk the surface uses the width as its neighbours do; on a phone it respects the safe areas: met already through Sheet, its footer and the section layout on the Work screen and account sheet.
// 10. Feedback within 100 ms of a tap shows pressed or waiting before the network answers: changed loading to draw the skeleton at once instead of after a delay; schedule actions already set waiting and all design-system controls show pressed at once.
// 11. Motion only through the existing motion classes, and none when reduced motion is asked for: met already through the design-system waiting ring and transition classes; no new motion was added.
// 12. Plain sentence-case words, no jargon or exclamation marks, the same word for the same thing, dates through dates.ts: changed by adding plain loading, empty, error, offline and saved words; schedule dates stay in scheduleLine through dates.ts.

import test from "node:test";
import assert from "node:assert/strict";
import {
  SCHEDULE_ADD_ERROR_REASON,
  SCHEDULE_ADD_ERROR_TITLE,
  SCHEDULE_ADD_LOADING_LABEL,
  SCHEDULE_ADD_OFFLINE_BODY,
  SCHEDULE_ADD_OFFLINE_TITLE,
  SCHEDULE_ADD_OFFLINE_WHY,
  SCHEDULE_BUSY_WHY,
  SCHEDULE_EMPTY_ACTION,
  SCHEDULE_EMPTY_BODY,
  SCHEDULE_EMPTY_TITLE,
  SCHEDULE_ERROR_REASON,
  SCHEDULE_ERROR_TITLE,
  SCHEDULE_LOADING_LABEL,
  SCHEDULE_OFFLINE_BODY,
  SCHEDULE_OFFLINE_TITLE,
  SCHEDULE_OFFLINE_WHY,
  scheduleAnnouncement,
  scheduleFormAnnouncement,
  scheduleFormSurface,
  scheduleSurface,
} from "../src/schedule-model.ts";
import type { ScheduleForm, ScheduleSurfaceInput } from "../src/schedule-model.ts";
import type { ScheduleRow } from "../src/schedules-api.ts";
import {
  RULES_EMPTY_BODY,
  RULES_EMPTY_TITLE,
  RULES_ERROR_REASON,
  RULES_ERROR_TITLE,
  RULES_LOADING_LABEL,
  RULES_OFFLINE_BODY,
  RULES_OFFLINE_TITLE,
  RULES_OFFLINE_WHY,
  RULES_PROBLEM_TITLE,
  rulesAnnouncement,
  rulesSurface,
} from "../src/rules-model.ts";
import type { RulesSurfaceInput } from "../src/rules-model.ts";
import type { ModelRules } from "../src/rules-api.ts";
import {
  WORKERS_EMPTY_BODY,
  WORKERS_EMPTY_TITLE,
  WORKERS_ERROR_REASON,
  WORKERS_ERROR_TITLE,
  WORKERS_LOADING_LABEL,
  WORKERS_OFFLINE_BODY,
  WORKERS_OFFLINE_TITLE,
  WORKERS_OFFLINE_WHY,
  WORKERS_PROBLEM_REASON,
  WORKERS_PROBLEM_TITLE,
  workersAnnouncement,
  workersSurface,
} from "../src/profiles-model.ts";
import type { WorkersSurfaceInput } from "../src/profiles-model.ts";
import type { WorkerProfile } from "../../../packages/shared/src/worker-profile.ts";

// The days and hours below are those of London, wherever this runs.
process.env.TZ = "Europe/London";

const NOW = new Date("2026-12-23T12:00:00.000Z");

function schedule(overrides: Partial<ScheduleRow> & { id: number }): ScheduleRow {
  return {
    title: `Schedule ${overrides.id}`,
    lane: "research",
    ask: "Summarise what changed.",
    budgetPence: 250,
    rule: "daily 06:30",
    nextRunAt: "2026-12-24T06:30:00.000Z",
    lastJobId: null,
    createdAt: "2026-12-20T10:00:00.000Z",
    paused: false,
    endedAt: null,
    ...overrides,
  };
}

function scheduleInput(overrides: Partial<ScheduleSurfaceInput> = {}): ScheduleSurfaceInput {
  return {
    online: true,
    loading: false,
    error: null,
    schedules: null,
    now: NOW,
    ...overrides,
  };
}

function rule(lane: ModelRules["rules"][number]["lane"], model: string): ModelRules["rules"][number] {
  return { lane, maxPence: null, model };
}

function rulesInput(overrides: Partial<RulesSurfaceInput> = {}): RulesSurfaceInput {
  return {
    online: true,
    loading: false,
    error: null,
    rules: null,
    ...overrides,
  };
}

function profile(overrides: Partial<WorkerProfile> & {
  id: string;
  role: string;
  lane: "research" | "build";
}): WorkerProfile {
  return {
    profileVersion: 1,
    adapter: "local",
    model: "a-model",
    budgetPence: 250,
    timeLimitSeconds: 600,
    mayAskFor: [],
    ...overrides,
  };
}

function workersInput(overrides: Partial<WorkersSurfaceInput> = {}): WorkersSurfaceInput {
  return {
    online: true,
    loading: false,
    error: null,
    reply: null,
    ...overrides,
  };
}

function validForm(overrides: Partial<ScheduleForm> = {}): ScheduleForm {
  return {
    title: "Read the record",
    lane: "research",
    ask: "Summarise what changed.",
    budget: "2.50",
    rule: "daily 06:30",
    ...overrides,
  };
}

test("schedules loading is drawn before and during the request", () => {
  assert.deepEqual(scheduleSurface(scheduleInput()), {
    kind: "loading",
    label: SCHEDULE_LOADING_LABEL,
  });
  assert.deepEqual(scheduleSurface(scheduleInput({ loading: true })), {
    kind: "loading",
    label: SCHEDULE_LOADING_LABEL,
  });
  assert.equal(SCHEDULE_LOADING_LABEL, "Loading schedules");
});

test("schedules error carries the plain reason or its fallback", () => {
  const reason = "The Record machine did not answer.";
  assert.deepEqual(scheduleSurface(scheduleInput({ error: reason })), {
    kind: "error",
    title: SCHEDULE_ERROR_TITLE,
    reason,
  });
  assert.equal(SCHEDULE_ERROR_TITLE, "Couldn't load schedules");
  assert.equal(scheduleSurface(scheduleInput({ error: "   " })).kind, "error");
  const fallback = scheduleSurface(scheduleInput({ error: "   " }));
  if (fallback.kind !== "error") throw new Error("expected error");
  assert.equal(fallback.reason, SCHEDULE_ERROR_REASON);
  assert.doesNotMatch(`${SCHEDULE_ERROR_TITLE}. ${SCHEDULE_ERROR_REASON}`, /!/);
});

test("schedules empty has one sentence, a next step and no exclamation marks", () => {
  const state = scheduleSurface(scheduleInput({ schedules: [] }));
  assert.deepEqual(state, {
    kind: "empty",
    title: SCHEDULE_EMPTY_TITLE,
    body: SCHEDULE_EMPTY_BODY,
    action: SCHEDULE_EMPTY_ACTION,
    count: 0,
  });
  assert.match(SCHEDULE_EMPTY_BODY, /^[A-Z][^.!?]*\.$/);
  assert.doesNotMatch(`${SCHEDULE_EMPTY_TITLE}. ${SCHEDULE_EMPTY_BODY}`, /!/);
  assert.equal(SCHEDULE_EMPTY_ACTION, "Add a schedule");
});

test("schedules one item is the one state with its line", () => {
  const only = schedule({ id: 1, title: "Morning record", rule: "daily 06:30" });
  const state = scheduleSurface(scheduleInput({ schedules: [only] }));
  assert.equal(state.kind, "one");
  if (state.kind !== "one") throw new Error("expected one");
  assert.equal(state.count, 1);
  assert.equal(state.ended.length, 0);
  assert.equal(state.active.length, 1);
  assert.equal(state.active[0]?.title, "Morning record");
  assert.equal(state.active[0]?.line, "Every day at 06:30 · next Thu 24th, 06:30");
});

test("schedules many keep ended ones apart from the active count", () => {
  const active = schedule({ id: 2, title: "Weekday check", rule: "weekdays 07:00", paused: true });
  const ended = schedule({ id: 3, title: "Old check", rule: "every 2h", endedAt: "2026-12-22T09:00:00.000Z" });
  const state = scheduleSurface(scheduleInput({ schedules: [active, ended] }));
  assert.equal(state.kind, "many");
  if (state.kind !== "many") throw new Error("expected many");
  assert.equal(state.count, 1);
  assert.deepEqual(state.active.map((entry) => entry.title), ["Weekday check"]);
  assert.deepEqual(state.ended.map((entry) => entry.title), ["Old check"]);
  assert.equal(state.active[0]?.line, "Weekdays at 07:00");
  assert.equal(state.active[0]?.badge, "Paused");
  assert.equal(state.ended[0]?.line, "Every 2 hours · ended");
});

test("schedules offline wins and gives the disabled reason", () => {
  const states = [
    scheduleSurface(scheduleInput({ online: false })),
    scheduleSurface(scheduleInput({ online: false, loading: true })),
    scheduleSurface(scheduleInput({ online: false, error: "Network is down." })),
    scheduleSurface(scheduleInput({ online: false, schedules: [] })),
    scheduleSurface(scheduleInput({ online: false, schedules: [schedule({ id: 1 })] })),
    scheduleSurface(scheduleInput({ online: false, schedules: [schedule({ id: 1 }), schedule({ id: 2 })] })),
  ];
  for (const state of states) {
    assert.equal(state.kind, "offline");
    if (state.kind !== "offline") throw new Error("expected offline");
    assert.equal(state.title, SCHEDULE_OFFLINE_TITLE);
    assert.equal(state.body, SCHEDULE_OFFLINE_BODY);
    assert.equal(state.why, SCHEDULE_OFFLINE_WHY);
    assert.equal(state.why, "You're offline");
    assert.doesNotMatch(`${state.title}. ${state.body}`, /!/);
  }
});

test("schedules loading moves to each other state and back", () => {
  const loading = scheduleSurface(scheduleInput({ loading: true }));
  assert.equal(loading.kind, "loading");
  const cases: Array<[string, Partial<ScheduleSurfaceInput>, string]> = [
    ["error", { loading: false, error: "Network is down." }, "error"],
    ["empty", { loading: false, schedules: [] }, "empty"],
    ["one", { loading: false, schedules: [schedule({ id: 1 })] }, "one"],
    ["many", { loading: false, schedules: [schedule({ id: 1 }), schedule({ id: 2 })] }, "many"],
    ["offline", { loading: false, online: false }, "offline"],
  ];
  for (const [name, change, kind] of cases) {
    assert.equal(scheduleSurface(scheduleInput(change)).kind, kind, `loading to ${name}`);
  }
  assert.equal(scheduleSurface(scheduleInput({ loading: true, schedules: [schedule({ id: 1 })] })).kind, "loading");
});

test("schedules announcements cover loading, loaded, offline and leave errors to alerts", () => {
  assert.equal(scheduleAnnouncement(scheduleSurface(scheduleInput({ loading: true }))), SCHEDULE_LOADING_LABEL);
  assert.equal(scheduleAnnouncement(scheduleSurface(scheduleInput({ schedules: [] }))), "Schedules loaded.");
  assert.equal(scheduleAnnouncement(scheduleSurface(scheduleInput({ schedules: [schedule({ id: 1 })] }))), "Schedules loaded.");
  assert.equal(scheduleAnnouncement(scheduleSurface(scheduleInput({ online: false }))), "You're offline.");
  assert.equal(scheduleAnnouncement(scheduleSurface(scheduleInput({ error: "No answer." }))), "");
  assert.match(SCHEDULE_BUSY_WHY, /^[A-Z][^!?]*\.$/);
});

test("the add schedule sheet has offline, waiting, error, empty and ready states", () => {
  const offline = scheduleFormSurface({ online: false, waiting: false, failure: null, form: validForm() });
  assert.deepEqual(offline, {
    kind: "offline",
    title: SCHEDULE_ADD_OFFLINE_TITLE,
    body: SCHEDULE_ADD_OFFLINE_BODY,
    why: SCHEDULE_ADD_OFFLINE_WHY,
  });
  assert.equal(scheduleFormAnnouncement(offline), "You're offline.");

  const waiting = scheduleFormSurface({ online: true, waiting: true, failure: null, form: validForm() });
  assert.equal(waiting.kind, "loading");
  if (waiting.kind !== "loading") throw new Error("expected loading");
  assert.equal(waiting.label, SCHEDULE_ADD_LOADING_LABEL);
  assert.equal(scheduleFormAnnouncement(waiting), SCHEDULE_ADD_LOADING_LABEL);

  const failed = scheduleFormSurface({ online: true, waiting: false, failure: "Network is down.", form: validForm() });
  assert.equal(failed.kind, "error");
  if (failed.kind !== "error") throw new Error("expected error");
  assert.equal(failed.title, SCHEDULE_ADD_ERROR_TITLE);
  assert.equal(failed.reason, "Network is down.");
  assert.equal(scheduleFormAnnouncement(failed), "");

  const blankFailure = scheduleFormSurface({ online: true, waiting: false, failure: "  ", form: validForm() });
  assert.equal(blankFailure.kind, "error");
  if (blankFailure.kind === "error") assert.equal(blankFailure.reason, SCHEDULE_ADD_ERROR_REASON);

  const invalid = scheduleFormSurface({ online: true, waiting: false, failure: null, form: validForm({ title: "" }) });
  assert.equal(invalid.kind, "empty");
  if (invalid.kind === "empty") assert.equal(invalid.errors.title, "Give it a short title.");

  const ready = scheduleFormSurface({ online: true, waiting: false, failure: null, form: validForm() });
  assert.equal(ready.kind, "ready");
  if (ready.kind === "ready") assert.equal(ready.body.budgetPence, 250);

  for (const state of [offline, waiting, failed, invalid, ready]) {
    assert.equal(scheduleFormAnnouncement(state), state.kind === "loading" ? SCHEDULE_ADD_LOADING_LABEL
      : state.kind === "offline" ? "You're offline." : "");
  }
});

test("rules loading is drawn before and during the request", () => {
  assert.deepEqual(rulesSurface(rulesInput()), { kind: "loading", label: RULES_LOADING_LABEL });
  assert.deepEqual(rulesSurface(rulesInput({ loading: true })), { kind: "loading", label: RULES_LOADING_LABEL });
  assert.equal(RULES_LOADING_LABEL, "Loading model rules");
});

test("rules error carries fetch failures and rules file problems", () => {
  const reason = "The Record machine did not answer.";
  assert.deepEqual(rulesSurface(rulesInput({ error: reason })), {
    kind: "error",
    title: RULES_ERROR_TITLE,
    reason,
  });
  assert.equal(RULES_ERROR_TITLE, "Couldn't load the model rules");

  const blank = rulesSurface(rulesInput({ error: "   " }));
  assert.equal(blank.kind, "error");
  if (blank.kind === "error") assert.equal(blank.reason, RULES_ERROR_REASON);

  const problem = rulesSurface(rulesInput({
    rules: { set: false, rules: [], errors: ["Line 2: unknown lane", 'No model named "x"'] },
  }));
  assert.equal(problem.kind, "error");
  if (problem.kind !== "error") throw new Error("expected error");
  assert.equal(problem.title, RULES_PROBLEM_TITLE);
  assert.match(problem.reason, /rules file has a problem/);
  assert.match(problem.reason, /Line 2: unknown lane/);
  assert.match(problem.reason, /No model named "x"/);
  assert.doesNotMatch(problem.reason, /!/);
});

test("rules empty says the fallback sentence and the next step", () => {
  const state = rulesSurface(rulesInput({ rules: { set: false, rules: [], errors: [] } }));
  assert.deepEqual(state, { kind: "empty", title: RULES_EMPTY_TITLE, body: RULES_EMPTY_BODY });
  assert.equal(RULES_EMPTY_TITLE, "No model rules: each job uses the first allowed model.");
  assert.match(RULES_EMPTY_BODY, /^[A-Z][^.!?]*\.$/);
  assert.match(RULES_EMPTY_BODY, /Record machine/);
  assert.doesNotMatch(`${RULES_EMPTY_TITLE} ${RULES_EMPTY_BODY}`, /!/);
});

test("rules one and many show each rule as a sentence", () => {
  const one = rulesSurface(rulesInput({
    rules: { set: true, rules: [], errors: [] },
  }));
  assert.equal(one.kind, "one");
  if (one.kind !== "one") throw new Error("expected one");
  assert.deepEqual(one.lines, ["Otherwise: the first allowed model."]);

  const many = rulesSurface(rulesInput({
    rules: {
      set: true,
      rules: [rule("research", "small-model"), rule("build", "big-model")],
      errors: [],
    },
  }));
  assert.equal(many.kind, "many");
  if (many.kind !== "many") throw new Error("expected many");
  assert.deepEqual(many.lines, [
    "Research jobs use small-model",
    "Build jobs use big-model",
    "Otherwise: the first allowed model.",
  ]);
});

test("rules offline wins over loading, errors and loaded rules", () => {
  const states = [
    rulesSurface(rulesInput({ online: false })),
    rulesSurface(rulesInput({ online: false, loading: true })),
    rulesSurface(rulesInput({ online: false, error: "Network is down." })),
    rulesSurface(rulesInput({ online: false, rules: { set: false, rules: [], errors: [] } })),
    rulesSurface(rulesInput({ online: false, rules: { set: true, rules: [], errors: [] } })),
  ];
  for (const state of states) {
    assert.equal(state.kind, "offline");
    if (state.kind !== "offline") throw new Error("expected offline");
    assert.equal(state.title, RULES_OFFLINE_TITLE);
    assert.equal(state.body, RULES_OFFLINE_BODY);
    assert.equal(state.why, RULES_OFFLINE_WHY);
    assert.equal(state.why, "You're offline");
  }
});

test("rules loading moves to each other state and back", () => {
  const loading = rulesSurface(rulesInput({ loading: true }));
  assert.equal(loading.kind, "loading");
  const cases: Array<[string, Partial<RulesSurfaceInput>, string]> = [
    ["error", { loading: false, error: "Network is down." }, "error"],
    ["problem", { loading: false, rules: { set: true, rules: [], errors: ["bad line"] } }, "error"],
    ["empty", { loading: false, rules: { set: false, rules: [], errors: [] } }, "empty"],
    ["one", { loading: false, rules: { set: true, rules: [], errors: [] } }, "one"],
    ["many", { loading: false, rules: { set: true, rules: [rule("build", "big-model")], errors: [] } }, "many"],
    ["offline", { loading: false, online: false }, "offline"],
  ];
  for (const [name, change, kind] of cases) {
    assert.equal(rulesSurface(rulesInput(change)).kind, kind, `loading to ${name}`);
  }
  assert.equal(rulesSurface(rulesInput({ loading: true, rules: { set: true, rules: [], errors: [] } })).kind, "loading");
});

test("rules announcements cover loading, loaded, offline and leave errors to alerts", () => {
  assert.equal(rulesAnnouncement(rulesSurface(rulesInput({ loading: true }))), RULES_LOADING_LABEL);
  assert.equal(rulesAnnouncement(rulesSurface(rulesInput({ rules: { set: false, rules: [], errors: [] } }))), "Model rules loaded.");
  assert.equal(rulesAnnouncement(rulesSurface(rulesInput({ rules: { set: true, rules: [], errors: [] } }))), "Model rules loaded.");
  assert.equal(rulesAnnouncement(rulesSurface(rulesInput({ online: false }))), "You're offline.");
  assert.equal(rulesAnnouncement(rulesSurface(rulesInput({ error: "No answer." }))), "");
  assert.equal(rulesAnnouncement(rulesSurface(rulesInput({ rules: { set: true, rules: [], errors: ["bad line"] } }))), "");
});

test("workers loading is drawn before and during the request", () => {
  assert.deepEqual(workersSurface(workersInput()), { kind: "loading", label: WORKERS_LOADING_LABEL });
  assert.deepEqual(workersSurface(workersInput({ loading: true })), { kind: "loading", label: WORKERS_LOADING_LABEL });
  assert.equal(WORKERS_LOADING_LABEL, "Loading workers");
});

test("workers error carries a failed load and unreadable profiles", () => {
  const reason = "The Record machine did not answer.";
  assert.deepEqual(workersSurface(workersInput({ error: reason })), {
    kind: "error",
    title: WORKERS_ERROR_TITLE,
    reason,
  });
  assert.equal(WORKERS_ERROR_TITLE, "Couldn't load the workers");

  const blank = workersSurface(workersInput({ error: "   " }));
  assert.equal(blank.kind, "error");
  if (blank.kind === "error") assert.equal(blank.reason, WORKERS_ERROR_REASON);

  const problem = workersSurface(workersInput({
    reply: { profiles: [], errors: ["role is required"] },
  }));
  assert.equal(problem.kind, "error");
  if (problem.kind !== "error") throw new Error("expected error");
  assert.equal(problem.title, WORKERS_PROBLEM_TITLE);
  assert.equal(problem.reason, "Not loaded: role is required");
  assert.doesNotMatch(problem.reason, /!/);

  const emptyProblem = workersSurface(workersInput({ reply: { profiles: [], errors: [" "] } }));
  assert.equal(emptyProblem.kind, "error");
  if (emptyProblem.kind === "error") assert.equal(emptyProblem.reason, "Not loaded:");
  assert.equal(WORKERS_PROBLEM_REASON, "A worker profile could not be read.");
});

test("workers empty has one sentence and a next step", () => {
  const state = workersSurface(workersInput({ reply: { profiles: [], errors: [] } }));
  assert.deepEqual(state, { kind: "empty", title: WORKERS_EMPTY_TITLE, body: WORKERS_EMPTY_BODY });
  assert.equal(WORKERS_EMPTY_TITLE, "No workers set up.");
  assert.match(WORKERS_EMPTY_BODY, /^[A-Z][^.!?]*\.$/);
  assert.match(WORKERS_EMPTY_BODY, /Record machine/);
  assert.doesNotMatch(`${WORKERS_EMPTY_TITLE}. ${WORKERS_EMPTY_BODY}`, /!/);
});

test("workers one and many keep research and build rows apart", () => {
  const researcher = profile({ id: "research-1", role: "Researcher", lane: "research" });
  const builder = profile({ id: "build-1", role: "Builder", lane: "build" });

  const one = workersSurface(workersInput({ reply: { profiles: [builder], errors: [] } }));
  assert.equal(one.kind, "one");
  if (one.kind !== "one") throw new Error("expected one");
  assert.equal(one.count, 1);
  assert.equal(one.research.length, 0);
  assert.deepEqual(one.build.map((row) => row.title), ["Builder"]);

  const many = workersSurface(workersInput({ reply: { profiles: [builder, researcher], errors: [] } }));
  assert.equal(many.kind, "many");
  if (many.kind !== "many") throw new Error("expected many");
  assert.equal(many.count, 2);
  assert.deepEqual(many.research.map((row) => row.title), ["Researcher"]);
  assert.deepEqual(many.build.map((row) => row.title), ["Builder"]);

  const mixed = workersSurface(workersInput({
    reply: { profiles: [researcher], errors: ["role is required"] },
  }));
  assert.equal(mixed.kind, "one");
  if (mixed.kind !== "one") throw new Error("expected one");
  assert.deepEqual(mixed.problems, ["Not loaded: role is required"]);
});

test("workers offline wins over loading, errors and loaded profiles", () => {
  const researcher = profile({ id: "research-1", role: "Researcher", lane: "research" });
  const states = [
    workersSurface(workersInput({ online: false })),
    workersSurface(workersInput({ online: false, loading: true })),
    workersSurface(workersInput({ online: false, error: "Network is down." })),
    workersSurface(workersInput({ online: false, reply: { profiles: [], errors: [] } })),
    workersSurface(workersInput({ online: false, reply: { profiles: [researcher], errors: [] } })),
  ];
  for (const state of states) {
    assert.equal(state.kind, "offline");
    if (state.kind !== "offline") throw new Error("expected offline");
    assert.equal(state.title, WORKERS_OFFLINE_TITLE);
    assert.equal(state.body, WORKERS_OFFLINE_BODY);
    assert.equal(state.why, WORKERS_OFFLINE_WHY);
    assert.equal(state.why, "You're offline");
  }
});

test("workers loading moves to each other state and back", () => {
  const researcher = profile({ id: "research-1", role: "Researcher", lane: "research" });
  const builder = profile({ id: "build-1", role: "Builder", lane: "build" });
  const loading = workersSurface(workersInput({ loading: true }));
  assert.equal(loading.kind, "loading");
  const cases: Array<[string, Partial<WorkersSurfaceInput>, string]> = [
    ["error", { loading: false, error: "Network is down." }, "error"],
    ["problem", { loading: false, reply: { profiles: [], errors: ["role is required"] } }, "error"],
    ["empty", { loading: false, reply: { profiles: [], errors: [] } }, "empty"],
    ["one", { loading: false, reply: { profiles: [researcher], errors: [] } }, "one"],
    ["many", { loading: false, reply: { profiles: [researcher, builder], errors: [] } }, "many"],
    ["offline", { loading: false, online: false }, "offline"],
  ];
  for (const [name, change, kind] of cases) {
    assert.equal(workersSurface(workersInput(change)).kind, kind, `loading to ${name}`);
  }
  assert.equal(workersSurface(workersInput({ loading: true, reply: { profiles: [researcher], errors: [] } })).kind, "loading");
});

test("workers announcements cover loading, loaded, offline and leave errors to alerts", () => {
  const researcher = profile({ id: "research-1", role: "Researcher", lane: "research" });
  assert.equal(workersAnnouncement(workersSurface(workersInput({ loading: true }))), WORKERS_LOADING_LABEL);
  assert.equal(workersAnnouncement(workersSurface(workersInput({ reply: { profiles: [], errors: [] } }))), "Workers loaded.");
  assert.equal(workersAnnouncement(workersSurface(workersInput({ reply: { profiles: [researcher], errors: [] } }))), "Workers loaded.");
  assert.equal(workersAnnouncement(workersSurface(workersInput({ online: false }))), "You're offline.");
  assert.equal(workersAnnouncement(workersSurface(workersInput({ error: "No answer." }))), "");
  assert.equal(workersAnnouncement(workersSurface(workersInput({ reply: { profiles: [], errors: ["role is required"] } }))), "");
});
