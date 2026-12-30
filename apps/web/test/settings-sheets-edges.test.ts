import test from "node:test";
import assert from "node:assert/strict";
import {
  SCHEDULE_ADD_ERROR_REASON,
  SCHEDULE_ADD_ERROR_TITLE,
  SCHEDULE_ADD_LOADING_LABEL,
  SCHEDULE_ADD_OFFLINE_TITLE,
  SCHEDULE_EMPTY_TITLE,
  SCHEDULE_ERROR_REASON,
  SCHEDULE_ERROR_TITLE,
  SCHEDULE_LOADING_LABEL,
  SCHEDULE_OFFLINE_TITLE,
  checkScheduleForm,
  costLine,
  ruleWords,
  scheduleAnnouncement,
  scheduleFormAnnouncement,
  scheduleFormSurface,
  scheduleLine,
  scheduleSurface,
} from "../src/schedule-model.ts";
import type { ScheduleForm } from "../src/schedule-model.ts";
import type { FetchLike, ScheduleRow } from "../src/schedules-api.ts";
import { addSchedule } from "../src/schedules-api.ts";
import {
  RULES_EMPTY_TITLE,
  RULES_ERROR_REASON,
  RULES_ERROR_TITLE,
  RULES_LOADING_LABEL,
  RULES_OFFLINE_TITLE,
  RULES_PROBLEM_REASON,
  RULES_PROBLEM_TITLE,
  rulesAnnouncement,
  rulesLines,
  rulesSurface,
} from "../src/rules-model.ts";
import type { ModelRules } from "../src/rules-api.ts";
import {
  WORKERS_EMPTY_TITLE,
  WORKERS_ERROR_REASON,
  WORKERS_ERROR_TITLE,
  WORKERS_LOADING_LABEL,
  WORKERS_OFFLINE_TITLE,
  WORKERS_PROBLEM_REASON,
  WORKERS_PROBLEM_TITLE,
  workerRows,
  workersAnnouncement,
  workersSurface,
} from "../src/profiles-model.ts";
import type { WorkersReply } from "../src/profiles-model.ts";
import type { WorkerProfile } from "../../../packages/shared/src/worker-profile.ts";

// The days and hours below are those of London, wherever this runs.
process.env.TZ = "Europe/London";

const NOW = new Date("2026-12-23T12:00:00.000Z");
const scheduleError =
  'Write a schedule as "daily 06:30", "weekdays 07:00" or "every 2h".';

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

function scheduleRow(overrides: Partial<ScheduleRow> & { id: number }): ScheduleRow {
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

function rule(
  lane: ModelRules["rules"][number]["lane"],
  model: string,
  maxPence: number | null = null,
): ModelRules["rules"][number] {
  return { lane, maxPence, model };
}

function profile(
  overrides: Partial<WorkerProfile> & {
    id: string;
    role: string;
    lane: "research" | "build";
  },
): WorkerProfile {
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

test("empty input gives plain empty or loading states in all three sheets", () => {
  assert.deepEqual(workerRows({ profiles: [], errors: [] }), {
    research: [],
    build: [],
    problems: [],
  });
  const workers = workersSurface({
    online: true,
    loading: false,
    error: null,
    reply: { profiles: [], errors: [] },
  });
  assert.equal(workers.kind, "empty");
  if (workers.kind === "empty") assert.equal(workers.title, WORKERS_EMPTY_TITLE);

  assert.deepEqual(rulesLines({ set: false, rules: [], errors: [] }), [
    "No model rules: each job uses the first allowed model.",
  ]);
  const rules = rulesSurface({
    online: true,
    loading: false,
    error: null,
    rules: { set: false, rules: [], errors: [] },
  });
  assert.equal(rules.kind, "empty");
  if (rules.kind === "empty") assert.equal(rules.title, RULES_EMPTY_TITLE);

  const schedules = scheduleSurface({
    online: true,
    loading: false,
    error: null,
    schedules: [],
    now: NOW,
  });
  assert.equal(schedules.kind, "empty");
  if (schedules.kind === "empty") assert.equal(schedules.title, SCHEDULE_EMPTY_TITLE);

  const blankForm = checkScheduleForm(validForm({ title: "", lane: "", ask: "", budget: "", rule: "" }));
  assert.equal(blankForm.ok, false);
  if (!blankForm.ok) {
    assert.deepEqual(Object.keys(blankForm.errors).sort(), ["ask", "lane", "rule", "title"]);
  }
});

test("largest allowed form fields are accepted and one past each limit is refused", () => {
  const atLimit = checkScheduleForm(validForm({
    title: "x".repeat(120),
    ask: "y".repeat(4000),
    budget: "50.00",
    rule: "every 24h",
  }));
  assert.equal(atLimit.ok, true);
  if (atLimit.ok) assert.equal(atLimit.body.budgetPence, 5000);

  const past = checkScheduleForm(validForm({
    title: "x".repeat(121),
    ask: "y".repeat(4001),
    budget: "50.01",
    rule: "every 25h",
  }));
  assert.equal(past.ok, false);
  if (!past.ok) {
    assert.equal(past.errors.title, "Keep the title under 120 characters.");
    assert.equal(past.errors.ask, "Say what the job should do.");
    assert.equal(past.errors.budget, "Enter an amount from £0 to £50.");
    assert.equal(past.errors.rule, scheduleError);
  }

  const workers = workerRows({
    profiles: [
      profile({
        id: "long-1",
        role: "Builder",
        lane: "build",
        model: "a-model",
        budgetPence: 5000,
        timeLimitSeconds: 7200,
      }),
    ],
    errors: [],
  });
  assert.equal(workers.build[0]?.line, "a-model · up to £50.00 · 120 min");
});

// Fault: malformed worker replies from the network used to throw while filtering and sorting; they now give plain rows or are left out.
test("wrong worker shapes and missing fields never throw or show undefined or NaN", () => {
  const reply = {
    profiles: [
      null,
      42,
      "text",
      [],
      {},
      { lane: "research" },
      {
        lane: "build",
        id: 7,
        role: true,
        model: {},
        budgetPence: "many",
        timeLimitSeconds: "long",
      },
      {
        lane: "research",
        id: "ok",
        role: 'Café "🙂" 日本語',
        model: null,
        budgetPence: 0,
        timeLimitSeconds: 0,
      },
    ],
    errors: [null, 42, "bad", { x: 1 }],
  } as unknown as WorkersReply;

  const rows = workerRows(reply);
  assert.equal(rows.research.length, 2);
  assert.equal(rows.build.length, 1);
  const unnamed = rows.research.find((row) => row.key === "");
  assert.equal(unnamed?.title, "");
  assert.equal(unnamed?.line, "model by rule · up to £0.00 · 0 min");
  const ok = rows.research.find((row) => row.key === "ok");
  assert.equal(ok?.title, 'Café "🙂" 日本語');
  assert.equal(ok?.line, "model by rule · up to £0.00 · 0 min");
  assert.equal(rows.build[0]?.key, "7");
  assert.equal(rows.build[0]?.title, "");
  assert.equal(rows.build[0]?.line, "model by rule · up to £0.00 · 0 min");
  assert.deepEqual(rows.problems, ["Not loaded: ", "Not loaded: 42", "Not loaded: bad", "Not loaded: "]);
  assert.doesNotMatch(JSON.stringify(rows), /undefined|NaN|\[object/);

  assert.deepEqual(workerRows(null as unknown as WorkersReply), { research: [], build: [], problems: [] });
  assert.deepEqual(workerRows({ profiles: null, errors: null } as unknown as WorkersReply), {
    research: [],
    build: [],
    problems: [],
  });
});

// Fault: missing or wrong-shaped rules used to throw on the errors list; they now give plain lines.
test("wrong rule shapes and missing fields never throw and stay plain", () => {
  const lines = rulesLines({
    set: true,
    rules: [
      null,
      42,
      "text",
      [],
      {},
      { lane: "research", model: 42, maxPence: "100" },
      { lane: "build", model: "__proto__", maxPence: null },
    ],
    errors: [],
  } as unknown as ModelRules);
  assert.equal(lines[0], "Any job uses ");
  assert.equal(lines[1], "Research jobs use 42");
  assert.equal(lines[2], "Build jobs use __proto__");
  assert.equal(lines.at(-1), "Otherwise: the first allowed model.");
  assert.doesNotMatch(lines.join(" "), /undefined|NaN|\[object/);

  const malformed = rulesSurface({
    online: true,
    loading: false,
    error: null,
    rules: { set: true, rules: null, errors: [] },
  } as unknown as Parameters<typeof rulesSurface>[0]);
  assert.equal(malformed.kind, "one");
  if (malformed.kind === "one") assert.deepEqual(malformed.lines, ["Otherwise: the first allowed model."]);

  const wrongShape = rulesSurface({
    online: true,
    loading: false,
    error: null,
    rules: "not an object",
  } as unknown as Parameters<typeof rulesSurface>[0]);
  assert.equal(wrongShape.kind, "error");
  if (wrongShape.kind === "error") {
    assert.equal(wrongShape.title, RULES_PROBLEM_TITLE);
    assert.equal(wrongShape.reason, RULES_PROBLEM_REASON);
  }

  const notAnInput = rulesSurface(null as unknown as Parameters<typeof rulesSurface>[0]);
  assert.equal(notAnInput.kind, "error");
  if (notAnInput.kind === "error") {
    assert.equal(notAnInput.title, RULES_ERROR_TITLE);
    assert.equal(notAnInput.reason, RULES_ERROR_REASON);
  }

  const malformedErrors = rulesLines({
    set: false,
    rules: [],
    errors: [null, 42, { x: 1 }],
  } as unknown as ModelRules);
  assert.deepEqual(malformedErrors, [
    "The rules file has a problem, so no rules are in use:",
    "42",
  ]);
});

// Fault: a malformed schedule row or rule from the record used to throw in the schedules surface; it now gives a plain line.
test("wrong schedule rows and fields never throw and stay plain", () => {
  const rows = [
    null,
    42,
    "text",
    [],
    {},
    { title: "No rule", endedAt: null },
    {
      title: "Bad hour",
      rule: "daily 24:00",
      nextRunAt: "2026-12-24T06:30:00.000Z",
      paused: false,
      endedAt: null,
    },
    {
      title: "Bad date",
      rule: "daily 06:30",
      nextRunAt: "not a date",
      paused: false,
      endedAt: null,
    },
    {
      title: 42,
      rule: "daily -1:00",
      nextRunAt: 7,
      paused: "no",
      endedAt: null,
    },
  ];
  const state = scheduleSurface({
    online: true,
    loading: false,
    error: null,
    schedules: rows,
    now: NOW,
  } as unknown as Parameters<typeof scheduleSurface>[0]);
  assert.equal(state.kind, "many");
  if (state.kind !== "many") throw new Error("expected many");
  assert.equal(state.active.length, 5);
  assert.equal(state.ended.length, 0);
  const noRule = state.active.find((entry) => entry.title === "No rule");
  assert.equal(noRule?.line, "Rule not known · next time not known");
  const badDate = state.active.find((entry) => entry.title === "Bad date");
  assert.equal(badDate?.line, "Every day at 06:30 · next time not known");
  const badHour = state.active.find((entry) => entry.title === "Bad hour");
  assert.equal(badHour?.line, "Rule not known · next Thu 24th, 06:30");
  const unnamed = state.active.find((entry) => entry.title === "");
  assert.equal(unnamed?.line, "Rule not known · next time not known");
  assert.doesNotMatch(JSON.stringify(state), /undefined|NaN|Invalid Date|\[object/);

  const wrongShape = scheduleSurface({
    online: true,
    loading: false,
    error: null,
    schedules: { nope: true },
    now: NOW,
  } as unknown as Parameters<typeof scheduleSurface>[0]);
  assert.equal(wrongShape.kind, "error");
  if (wrongShape.kind === "error") assert.equal(wrongShape.reason, SCHEDULE_ERROR_REASON);

  const notAnInput = scheduleSurface(null as unknown as Parameters<typeof scheduleSurface>[0]);
  assert.equal(notAnInput.kind, "error");

  const onlyBadRows = scheduleSurface({
    online: true,
    loading: false,
    error: null,
    schedules: [null, 42, "text"],
    now: NOW,
  } as unknown as Parameters<typeof scheduleSurface>[0]);
  assert.equal(onlyBadRows.kind, "empty");
});

// Fault: a wrong-shaped form from the sheet used to crash validation; it now gives plain field errors.
test("wrong schedule form shapes never throw and give every field error", () => {
  const badForms: unknown[] = [
    null,
    [],
    42,
    "text",
    {},
    { title: 42, lane: null, ask: {}, budget: 250, rule: [] },
  ];
  for (const form of badForms) {
    const state = scheduleFormSurface({
      online: true,
      waiting: false,
      failure: null,
      form,
    } as unknown as Parameters<typeof scheduleFormSurface>[0]);
    assert.equal(state.kind, "empty", JSON.stringify(form));
    if (state.kind !== "empty") throw new Error("expected empty");
    assert.equal(state.errors.title, "Give it a short title.");
    assert.equal(state.errors.lane, "Choose a lane.");
    assert.equal(state.errors.ask, "Say what the job should do.");
    assert.equal(state.errors.budget, "Enter an amount from £0 to £50.");
    assert.equal(state.errors.rule, scheduleError);
  }

  const notAnInput = scheduleFormSurface(null as unknown as Parameters<typeof scheduleFormSurface>[0]);
  assert.equal(notAnInput.kind, "error");
  if (notAnInput.kind === "error") assert.equal(notAnInput.title, SCHEDULE_ADD_ERROR_TITLE);
});

test("a schedule with no title, an impossible hour or every day off stays plain", () => {
  const noTitle = checkScheduleForm(validForm({ title: "   " }));
  assert.equal(noTitle.ok, false);
  if (!noTitle.ok) assert.equal(noTitle.errors.title, "Give it a short title.");

  for (const ruleText of ["daily 24:00", "daily -1:00", "weekdays 24:00", "weekdays -1:00", "every 0h", "every 25h"]) {
    const checked = checkScheduleForm(validForm({ rule: ruleText }));
    assert.equal(checked.ok, false, ruleText);
    if (!checked.ok) assert.equal(checked.errors.rule, scheduleError, ruleText);
    assert.throws(() => ruleWords(ruleText), { message: scheduleError }, ruleText);
  }

  const paused = scheduleLine({
    rule: "daily 06:30",
    nextRunAt: "2026-12-24T06:30:00.000Z",
    paused: true,
    endedAt: null,
  }, NOW);
  assert.equal(paused, "Every day at 06:30");

  const ended = scheduleLine({
    rule: "weekdays 07:00",
    nextRunAt: "2026-12-24T07:00:00.000Z",
    paused: false,
    endedAt: "2026-12-22T09:00:00.000Z",
  }, NOW);
  assert.equal(ended, "Weekdays at 07:00 · ended");

  const allEnded = scheduleSurface({
    online: true,
    loading: false,
    error: null,
    schedules: [
      scheduleRow({ id: 1, title: "Old one", endedAt: "2026-12-21T09:00:00.000Z" }),
      scheduleRow({ id: 2, title: "Old two", rule: "every 2h", endedAt: "2026-12-22T09:00:00.000Z" }),
    ],
    now: NOW,
  });
  assert.equal(allEnded.kind, "many");
  if (allEnded.kind === "many") {
    assert.equal(allEnded.count, 0);
    assert.equal(allEnded.active.length, 0);
    assert.deepEqual(allEnded.ended.map((entry) => entry.title), ["Old one", "Old two"]);
    assert.match(allEnded.ended[0]?.line ?? "", /ended$/);
  }

  const noTitleRow = scheduleSurface({
    online: true,
    loading: false,
    error: null,
    schedules: [{ ...scheduleRow({ id: 3 }), title: "" }],
    now: NOW,
  });
  assert.equal(noTitleRow.kind, "one");
  if (noTitleRow.kind === "one") {
    assert.equal(noTitleRow.active[0]?.title, "");
    assert.equal(noTitleRow.active[0]?.line, "Every day at 06:30 · next Thu 24th, 06:30");
  }
});

test("a rule naming a model the app does not know stays plain text", () => {
  const lines = rulesLines({
    set: true,
    rules: [
      rule("research", "no-such-model", 150),
      rule("build", "toString"),
      rule("any", "__proto__"),
    ],
    errors: [],
  });
  assert.deepEqual(lines, [
    "Research jobs under £1.50 use no-such-model",
    "Build jobs use toString",
    "Any job uses __proto__",
    "Otherwise: the first allowed model.",
  ]);
  const state = rulesSurface({
    online: true,
    loading: false,
    error: null,
    rules: {
      set: true,
      rules: [rule("research", "no-such-model"), rule("any", "constructor")],
      errors: [],
    },
  });
  assert.equal(state.kind, "many");
  if (state.kind === "many") {
    assert.equal(state.lines[0], "Research jobs use no-such-model");
    assert.equal(state.lines[1], "Any job uses constructor");
    assert.doesNotMatch(state.lines.join(" "), /undefined|function|\[object/);
  }
});

test("a worker with no name and two workers with one name keep their rows", () => {
  const nameless = profile({ id: "no-name", role: "", lane: "research" });
  const missing = {
    profileVersion: 1,
    id: "missing-role",
    lane: "build",
    adapter: "local",
    model: "a-model",
    budgetPence: 250,
    timeLimitSeconds: 600,
    mayAskFor: [],
  } as unknown as WorkerProfile;
  const first = profile({ id: "same-1", role: "Writer", lane: "research" });
  const second = profile({ id: "same-2", role: "Writer", lane: "research" });

  const rows = workerRows({ profiles: [nameless, missing, first, second], errors: [] });
  assert.equal(rows.research.length, 3);
  assert.equal(rows.research.find((row) => row.key === "no-name")?.title, "");
  assert.equal(rows.build[0]?.title, "");
  assert.deepEqual(
    rows.research.filter((row) => row.title === "Writer").map((row) => row.key),
    ["same-1", "same-2"],
  );

  const state = workersSurface({
    online: true,
    loading: false,
    error: null,
    reply: { profiles: [first, second], errors: [] },
  });
  assert.equal(state.kind, "many");
  if (state.kind === "many") {
    assert.equal(state.count, 2);
    assert.deepEqual(state.research.map((row) => row.key), ["same-1", "same-2"]);
  }
});

test("names such as toString and __proto__ used as keys stay plain text and do not leak", () => {
  const parsedProfile = JSON.parse(
    '{"__proto__":{"lane":"build","polluted":true},"constructor":"x","toString":"y",' +
      '"id":"toString","role":"__proto__","lane":"research","profileVersion":1,' +
      '"adapter":"local","model":"constructor","budgetPence":250,"timeLimitSeconds":600,"mayAskFor":[]}',
  ) as WorkerProfile;
  const rows = workerRows({ profiles: [parsedProfile], errors: [] });
  assert.equal(rows.research.length, 1);
  assert.equal(rows.research[0]?.key, "toString");
  assert.equal(rows.research[0]?.title, "__proto__");
  assert.equal(rows.research[0]?.line, "constructor · up to £2.50 · 10 min");
  assert.equal(rows.build.length, 0);

  const parsedRules = JSON.parse(
    '{"__proto__":{"set":false},"set":true,"rules":[],"errors":[]}',
  ) as ModelRules;
  assert.deepEqual(rulesLines(parsedRules), ["Otherwise: the first allowed model."]);

  const parsedForm = JSON.parse(
    '{"__proto__":{"title":""},"title":"Keep me","lane":"research","ask":"Do it.",' +
      '"budget":"2.50","rule":"daily 06:30"}',
  ) as ScheduleForm;
  const checked = checkScheduleForm(parsedForm);
  assert.equal(checked.ok, true);
  if (checked.ok) assert.equal(checked.body.title, "Keep me");

  assert.equal(({} as Record<string, unknown>).polluted, undefined);
  assert.equal(({} as Record<string, unknown>).lane, undefined);
});

test("repeated calls give the same answer and never reorder the input arrays", () => {
  const profiles = [
    profile({ id: "r-2", role: "Zulu", lane: "research" }),
    profile({ id: "b-1", role: "Builder", lane: "build" }),
    profile({ id: "r-1", role: "Alpha", lane: "research" }),
  ];
  const profileOrder = profiles.map((item) => item.id);
  const reply: WorkersReply = { profiles, errors: ["one"] };
  const firstRows = workerRows(reply);
  assert.deepEqual(workerRows(reply), firstRows);
  assert.deepEqual(profiles.map((item) => item.id), profileOrder);

  const rules: ModelRules = {
    set: true,
    rules: [
      rule("any", "z-model"),
      rule("research", "a-model", 250),
      rule("any", "z-model"),
    ],
    errors: [],
  };
  const ruleOrder = rules.rules.map((item) => item.model);
  assert.deepEqual(rulesLines(rules), rulesLines(rules));
  assert.deepEqual(rules.rules.map((item) => item.model), ruleOrder);

  const schedules = [
    scheduleRow({ id: 2, title: "Second", rule: "weekdays 07:00" }),
    scheduleRow({ id: 1, title: "First", rule: "every 2h" }),
  ];
  const scheduleOrder = schedules.map((item) => item.id);
  const input = {
    online: true,
    loading: false,
    error: null,
    schedules,
    now: NOW,
  };
  const firstSurface = scheduleSurface(input);
  assert.deepEqual(scheduleSurface(input), firstSurface);
  assert.deepEqual(schedules.map((item) => item.id), scheduleOrder);

  const form = validForm();
  assert.deepEqual(
    scheduleFormSurface({ online: true, waiting: false, failure: null, form }),
    scheduleFormSurface({ online: true, waiting: false, failure: null, form }),
  );
  assert.deepEqual(
    scheduleLine(schedules[0] as ScheduleRow, NOW),
    scheduleLine(schedules[0] as ScheduleRow, NOW),
  );
});

test("text with quotes, emoji and non-English letters is kept whole in all three sheets", () => {
  const role = 'Café "builder" 🙂 Ω 日本語';
  const model = 'modèle "é" 🚀 日本';
  const rows = workerRows({
    profiles: [
      profile({
        id: "unicode-1",
        role,
        lane: "research",
        model,
        budgetPence: 123,
        timeLimitSeconds: 600,
      }),
    ],
    errors: ['line "one" 🙂 café 日本語'],
  });
  assert.equal(rows.research[0]?.title, role);
  assert.equal(rows.research[0]?.line, 'modèle "é" 🚀 日本 · up to £1.23 · 10 min');
  assert.deepEqual(rows.problems, ['Not loaded: line "one" 🙂 café 日本語']);

  const ruleLines = rulesLines({
    set: true,
    rules: [rule("research", model, 150), rule("any", '“quoted” 🙂 中文')],
    errors: [],
  });
  assert.equal(ruleLines[0], `Research jobs under £1.50 use ${model}`);
  assert.equal(ruleLines[1], "Any job uses “quoted” 🙂 中文");

  const form = checkScheduleForm(validForm({
    title: '  "Café ☕" — 日本語 🙂  ',
    ask: "  Keep  two  spaces\nand “quotes” — naïve résumé 🙂.  ",
  }));
  assert.equal(form.ok, true);
  if (form.ok) {
    assert.equal(form.body.title, '"Café ☕" — 日本語 🙂');
    assert.equal(form.body.ask, "Keep  two  spaces\nand “quotes” — naïve résumé 🙂.");
  }

  const state = scheduleSurface({
    online: true,
    loading: false,
    error: null,
    schedules: [scheduleRow({ id: 1, title: '  "Café ☕" — 日本語 🙂  ' })],
    now: NOW,
  });
  assert.equal(state.kind, "one");
  if (state.kind === "one") assert.equal(state.active[0]?.title, '  "Café ☕" — 日本語 🙂  ');
});

test("0 and 200 rows in each sheet give the empty, one and many states", () => {
  const noSchedules = scheduleSurface({
    online: true,
    loading: false,
    error: null,
    schedules: [],
    now: NOW,
  });
  assert.equal(noSchedules.kind, "empty");

  const manySchedules = Array.from({ length: 200 }, (_, index) =>
    scheduleRow({
      id: index + 1,
      title: `Schedule ${index + 1}`,
      paused: index % 10 === 0,
    })
  );
  const scheduleState = scheduleSurface({
    online: true,
    loading: false,
    error: null,
    schedules: manySchedules,
    now: NOW,
  });
  assert.equal(scheduleState.kind, "many");
  if (scheduleState.kind === "many") {
    assert.equal(scheduleState.count, 200);
    assert.equal(scheduleState.active.length, 200);
    assert.equal(scheduleState.ended.length, 0);
  }

  const noRules = rulesSurface({
    online: true,
    loading: false,
    error: null,
    rules: { set: true, rules: [], errors: [] },
  });
  assert.equal(noRules.kind, "one");

  const manyRules = Array.from({ length: 200 }, (_, index) =>
    rule(index % 2 === 0 ? "research" : "build", `model-${index + 1}`)
  );
  const rulesState = rulesSurface({
    online: true,
    loading: false,
    error: null,
    rules: { set: true, rules: manyRules, errors: [] },
  });
  assert.equal(rulesState.kind, "many");
  if (rulesState.kind === "many") {
    assert.equal(rulesState.lines.length, 201);
    assert.equal(rulesState.lines[0], "Research jobs use model-1");
    assert.equal(rulesState.lines[199], "Build jobs use model-200");
    assert.equal(rulesState.lines[200], "Otherwise: the first allowed model.");
  }

  const noWorkers = workersSurface({
    online: true,
    loading: false,
    error: null,
    reply: { profiles: [], errors: [] },
  });
  assert.equal(noWorkers.kind, "empty");

  const manyProfiles = Array.from({ length: 200 }, (_, index) =>
    profile({
      id: `worker-${index + 1}`,
      role: `Worker ${String(index + 1).padStart(3, "0")}`,
      lane: index % 2 === 0 ? "research" : "build",
    })
  );
  const workersState = workersSurface({
    online: true,
    loading: false,
    error: null,
    reply: { profiles: manyProfiles, errors: [] },
  });
  assert.equal(workersState.kind, "many");
  if (workersState.kind === "many") {
    assert.equal(workersState.count, 200);
    assert.equal(workersState.research.length, 100);
    assert.equal(workersState.build.length, 100);
  }
});

test("a save refused by the server shows the plain reason on the add schedule sheet", async () => {
  const refusal = "You have 50 schedules. End one before adding another.";
  const fetchFn: FetchLike = async () =>
    new Response(JSON.stringify({ error: refusal }), {
      status: 409,
      headers: { "Content-Type": "application/json" },
    });

  let reason = "";
  try {
    await addSchedule(
      {
        title: validForm().title,
        lane: "research",
        ask: validForm().ask,
        budgetPence: 250,
        rule: validForm().rule,
      },
      fetchFn,
    );
  } catch (cause) {
    reason = cause instanceof Error ? cause.message : "";
  }
  assert.equal(reason, refusal);

  const state = scheduleFormSurface({
    online: true,
    waiting: false,
    failure: reason,
    form: validForm(),
  });
  assert.deepEqual(state, {
    kind: "error",
    title: SCHEDULE_ADD_ERROR_TITLE,
    reason: refusal,
  });
  assert.equal(scheduleFormAnnouncement(state), "");

  const blank = scheduleFormSurface({
    online: true,
    waiting: false,
    failure: "   ",
    form: validForm(),
  });
  assert.equal(blank.kind, "error");
  if (blank.kind === "error") assert.equal(blank.reason, SCHEDULE_ADD_ERROR_REASON);

  const oddFailure = scheduleFormSurface({
    online: true,
    waiting: false,
    failure: 42 as unknown as string,
    form: validForm(),
  });
  assert.equal(oddFailure.kind, "error");
  if (oddFailure.kind === "error") assert.equal(oddFailure.reason, SCHEDULE_ADD_ERROR_REASON);
});

test("offline wins in every sheet even over errors, loading and bad forms", () => {
  const schedule = scheduleSurface({
    online: false,
    loading: true,
    error: "Network is down.",
    schedules: "bad",
    now: NOW,
  } as unknown as Parameters<typeof scheduleSurface>[0]);
  assert.equal(schedule.kind, "offline");
  if (schedule.kind === "offline") assert.equal(schedule.title, SCHEDULE_OFFLINE_TITLE);
  assert.equal(scheduleAnnouncement(schedule), "You're offline.");

  const form = scheduleFormSurface({
    online: false,
    waiting: true,
    failure: "Network is down.",
    form: null,
  } as unknown as Parameters<typeof scheduleFormSurface>[0]);
  assert.equal(form.kind, "offline");
  if (form.kind === "offline") assert.equal(form.title, SCHEDULE_ADD_OFFLINE_TITLE);
  assert.equal(scheduleFormAnnouncement(form), "You're offline.");

  const rules = rulesSurface({
    online: false,
    loading: true,
    error: "Network is down.",
    rules: { set: true, rules: [], errors: ["bad"] },
  });
  assert.equal(rules.kind, "offline");
  if (rules.kind === "offline") assert.equal(rules.title, RULES_OFFLINE_TITLE);
  assert.equal(rulesAnnouncement(rules), "You're offline.");

  const workers = workersSurface({
    online: false,
    loading: true,
    error: "Network is down.",
    reply: { profiles: [], errors: ["bad"] },
  });
  assert.equal(workers.kind, "offline");
  if (workers.kind === "offline") assert.equal(workers.title, WORKERS_OFFLINE_TITLE);
  assert.equal(workersAnnouncement(workers), "You're offline.");
});

test("every schedule surface and form surface error path is plain", () => {
  const loading = scheduleSurface({
    online: true,
    loading: false,
    error: null,
    schedules: null,
    now: NOW,
  });
  assert.deepEqual(loading, { kind: "loading", label: SCHEDULE_LOADING_LABEL });

  const errorState = scheduleSurface({
    online: true,
    loading: false,
    error: "The Record machine did not answer.",
    schedules: null,
    now: NOW,
  });
  assert.deepEqual(errorState, {
    kind: "error",
    title: SCHEDULE_ERROR_TITLE,
    reason: "The Record machine did not answer.",
  });

  for (const bad of ["   ", 42, {}, true]) {
    const fallback = scheduleSurface({
      online: true,
      loading: false,
      error: bad,
      schedules: null,
      now: NOW,
    } as unknown as Parameters<typeof scheduleSurface>[0]);
    assert.equal(fallback.kind, "error", String(bad));
    if (fallback.kind === "error") assert.equal(fallback.reason, SCHEDULE_ERROR_REASON);
  }

  const waiting = scheduleFormSurface({
    online: true,
    waiting: true,
    failure: "Network is down.",
    form: validForm(),
  });
  assert.equal(waiting.kind, "loading");
  if (waiting.kind === "loading") assert.equal(waiting.label, SCHEDULE_ADD_LOADING_LABEL);
  assert.equal(scheduleFormAnnouncement(waiting), SCHEDULE_ADD_LOADING_LABEL);

  const ready = scheduleFormSurface({
    online: true,
    waiting: false,
    failure: null,
    form: validForm(),
  });
  assert.equal(ready.kind, "ready");
  if (ready.kind === "ready") assert.equal(ready.body.budgetPence, 250);
  assert.equal(scheduleFormAnnouncement(ready), "");

  const invalid = scheduleFormSurface({
    online: true,
    waiting: false,
    failure: null,
    form: validForm({ rule: "sometimes" }),
  });
  assert.equal(invalid.kind, "empty");
  assert.equal(scheduleFormAnnouncement(invalid), "");

  const empty = scheduleSurface({
    online: true,
    loading: false,
    error: null,
    schedules: [],
    now: NOW,
  });
  assert.equal(scheduleAnnouncement(empty), "Schedules loaded.");
  const one = scheduleSurface({
    online: true,
    loading: false,
    error: null,
    schedules: [scheduleRow({ id: 1 })],
    now: NOW,
  });
  assert.equal(scheduleAnnouncement(one), "Schedules loaded.");
  assert.equal(scheduleAnnouncement(null as unknown as Parameters<typeof scheduleAnnouncement>[0]), "");
  assert.equal(scheduleFormAnnouncement(null as unknown as Parameters<typeof scheduleFormAnnouncement>[0]), "");
});

test("every rules surface and announcement error path is plain", () => {
  const loading = rulesSurface({
    online: true,
    loading: true,
    error: null,
    rules: null,
  });
  assert.deepEqual(loading, { kind: "loading", label: RULES_LOADING_LABEL });
  assert.equal(rulesAnnouncement(loading), RULES_LOADING_LABEL);

  for (const bad of ["   ", 42, {}, true]) {
    const fallback = rulesSurface({
      online: true,
      loading: false,
      error: bad,
      rules: null,
    } as unknown as Parameters<typeof rulesSurface>[0]);
    assert.equal(fallback.kind, "error", String(bad));
    if (fallback.kind === "error") assert.equal(fallback.reason, RULES_ERROR_REASON);
  }

  const problem = rulesSurface({
    online: true,
    loading: false,
    error: null,
    rules: { set: false, rules: [], errors: ["Line 2: unknown lane"] },
  });
  assert.equal(problem.kind, "error");
  if (problem.kind === "error") {
    assert.equal(problem.title, RULES_PROBLEM_TITLE);
    assert.match(problem.reason, /Line 2: unknown lane/);
  }
  assert.equal(rulesAnnouncement(problem), "");

  const blankProblem = rulesSurface({
    online: true,
    loading: false,
    error: null,
    rules: { set: true, rules: [], errors: [null, { x: 1 }] },
  } as unknown as Parameters<typeof rulesSurface>[0]);
  assert.equal(blankProblem.kind, "error");
  if (blankProblem.kind === "error") assert.equal(blankProblem.reason, RULES_PROBLEM_REASON);

  const malformedErrors = rulesSurface({
    online: true,
    loading: false,
    error: null,
    rules: { set: false, rules: [], errors: "not a list" },
  } as unknown as Parameters<typeof rulesSurface>[0]);
  assert.equal(malformedErrors.kind, "empty");

  const empty = rulesSurface({
    online: true,
    loading: false,
    error: null,
    rules: { set: false, rules: [], errors: [] },
  });
  assert.equal(rulesAnnouncement(empty), "Model rules loaded.");
  const one = rulesSurface({
    online: true,
    loading: false,
    error: null,
    rules: { set: true, rules: [], errors: [] },
  });
  assert.equal(rulesAnnouncement(one), "Model rules loaded.");
  const many = rulesSurface({
    online: true,
    loading: false,
    error: null,
    rules: { set: true, rules: [rule("build", "big")], errors: [] },
  });
  assert.equal(rulesAnnouncement(many), "Model rules loaded.");
  assert.equal(rulesAnnouncement(null as unknown as Parameters<typeof rulesAnnouncement>[0]), "");
});

test("every workers surface and announcement error path is plain", () => {
  const loading = workersSurface({
    online: true,
    loading: true,
    error: null,
    reply: null,
  });
  assert.deepEqual(loading, { kind: "loading", label: WORKERS_LOADING_LABEL });
  assert.equal(workersAnnouncement(loading), WORKERS_LOADING_LABEL);

  for (const bad of ["   ", 42, {}, true]) {
    const fallback = workersSurface({
      online: true,
      loading: false,
      error: bad,
      reply: null,
    } as unknown as Parameters<typeof workersSurface>[0]);
    assert.equal(fallback.kind, "error", String(bad));
    if (fallback.kind === "error") assert.equal(fallback.reason, WORKERS_ERROR_REASON);
  }

  const problem = workersSurface({
    online: true,
    loading: false,
    error: null,
    reply: { profiles: [], errors: ["    "] },
  });
  assert.equal(problem.kind, "error");
  if (problem.kind === "error") {
    assert.equal(problem.title, WORKERS_PROBLEM_TITLE);
    assert.equal(problem.reason, "Not loaded:");
  }

  const emptyProblem = workersSurface({
    online: true,
    loading: false,
    error: null,
    reply: { profiles: [], errors: [""] },
  });
  assert.equal(emptyProblem.kind, "error");
  if (emptyProblem.kind === "error") assert.equal(emptyProblem.reason, "Not loaded:");
  assert.equal(WORKERS_PROBLEM_REASON, "A worker profile could not be read.");

  const malformedReply = workersSurface({
    online: true,
    loading: false,
    error: null,
    reply: { profiles: null, errors: null },
  } as unknown as Parameters<typeof workersSurface>[0]);
  assert.equal(malformedReply.kind, "empty");

  const notAnInput = workersSurface(null as unknown as Parameters<typeof workersSurface>[0]);
  assert.equal(notAnInput.kind, "error");
  if (notAnInput.kind === "error") {
    assert.equal(notAnInput.title, WORKERS_ERROR_TITLE);
    assert.equal(notAnInput.reason, WORKERS_ERROR_REASON);
  }

  const empty = workersSurface({
    online: true,
    loading: false,
    error: null,
    reply: { profiles: [], errors: [] },
  });
  assert.equal(workersAnnouncement(empty), "Workers loaded.");
  const one = workersSurface({
    online: true,
    loading: false,
    error: null,
    reply: { profiles: [profile({ id: "one", role: "One", lane: "research" })], errors: [] },
  });
  assert.equal(workersAnnouncement(one), "Workers loaded.");
  const many = workersSurface({
    online: true,
    loading: false,
    error: null,
    reply: {
      profiles: [
        profile({ id: "one", role: "One", lane: "research" }),
        profile({ id: "two", role: "Two", lane: "build" }),
      ],
      errors: [],
    },
  });
  assert.equal(workersAnnouncement(many), "Workers loaded.");
  assert.equal(workersAnnouncement(null as unknown as Parameters<typeof workersAnnouncement>[0]), "");
});

// Fault: an invalid date, rule or budget value used to throw in costLine and scheduleLine; they now return null or plain words.
test("costLine and scheduleLine return plain answers for bad dates, rules and budgets", () => {
  assert.equal(costLine("daily 06:30", 0, NOW), null);
  assert.equal(costLine("daily 06:30", -1, NOW), null);
  assert.equal(costLine("daily 06:30", Number.NaN, NOW), null);
  assert.equal(costLine("daily 06:30", Number.POSITIVE_INFINITY, NOW), null);
  assert.equal(costLine("daily 06:30", 250, new Date(Number.NaN)), null);
  assert.equal(costLine("daily 06:30", 250, "today" as unknown as Date), null);
  assert.equal(costLine("daily 24:00", 250, NOW), null);
  assert.equal(costLine("sometimes", 250, NOW), null);
  assert.equal(costLine(42 as unknown as string, 250, NOW), null);
  assert.equal(costLine(null as unknown as string, 250, NOW), null);

  assert.equal(
    costLine("daily 06:30", 250, NOW),
    "Up to £77.50 in December, if every run spends its budget",
  );

  assert.equal(
    scheduleLine({ rule: "daily 24:00", nextRunAt: "not a date", paused: false, endedAt: null }, NOW),
    "Rule not known · next time not known",
  );
  assert.equal(
    scheduleLine({ rule: 42 as unknown as string, nextRunAt: null as unknown as string, paused: false, endedAt: null }, NOW),
    "Rule not known · next time not known",
  );
  assert.equal(
    scheduleLine(null as unknown as { rule: string; nextRunAt: string; paused: boolean; endedAt: string | null }, NOW),
    "Rule not known · next time not known",
  );
});
