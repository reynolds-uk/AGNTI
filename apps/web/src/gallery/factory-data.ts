// The factory sheet in every state, with made-up work for a small building firm and a family's week.
import type { FactoryTaskForm } from "../factory-task-model.ts";

interface GalleryReply {
  status: number;
  body: unknown;
}

type Reply = GalleryReply | { fail: true } | { wait: true };

export interface GalleryState {
  surface: string;
  state: string;
  note?: string;
  lead?: boolean;
  replies: Record<string, Reply>;
  newTask?: { form: FactoryTaskForm; serverError?: string | null };
}

type Loop = "running" | "paused" | "stopped";
type TaskState = "waiting" | "running" | "passed" | "failed" | "held";

interface FactoryTask {
  id: string;
  title: string;
  state: TaskState;
}

interface FactoryStatus {
  updatedAt: string;
  loop: Loop;
  today: { passed: number; failed: number };
  tasks: FactoryTask[];
  running?: { lane: number; task: string; seconds: number }[];
  queue?: { tasks: { id: string; title: string }[]; rest: number };
  recent?: { task: string; passed: boolean; when: string; reason?: string }[];
  held?: { id: string; title: string }[];
  heatStopsToday?: number;
  usage?: { week: number; month: number };
  passesAllTime?: number;
}

const LOADED_AT = new Date();
const NOW_MS = LOADED_AT.getTime();

function minutesAgo(minutes: number): string {
  return new Date(NOW_MS - minutes * 60_000).toISOString();
}

function hoursAgo(hours: number): string {
  return new Date(NOW_MS - hours * 60 * 60_000).toISOString();
}

function factoryReply(status: FactoryStatus): Reply {
  return { status: 200, body: { on: true, status } };
}

function errorReply(message: string): Reply {
  return { status: 500, body: { error: message } };
}

function inboxReply(tasks: unknown[]): Reply {
  return { status: 200, body: { tasks } };
}

const FRESH_WORK: FactoryStatus = {
  updatedAt: minutesAgo(12),
  loop: "running",
  today: { passed: 7, failed: 0 },
  tasks: [
    {
      id: "quote-kitchen",
      title: "Price the kitchen refit from the measurements",
      state: "passed",
    },
    {
      id: "quote-bathroom",
      title: "Send the bathroom quote to the customer",
      state: "passed",
    },
    {
      id: "roof-scaffold",
      title: "Check the scaffold hire dates for the roof",
      state: "passed",
    },
    {
      id: "hall-tiles",
      title: "Order the wall tiles for the hallway",
      state: "running",
    },
    {
      id: "leaking-tap",
      title: "Book the plumber for the leaking tap",
      state: "waiting",
    },
  ],
};

const STALE_WEEK: FactoryStatus = {
  updatedAt: hoursAgo(3),
  loop: "paused",
  today: { passed: 4, failed: 0 },
  tasks: [
    {
      id: "family-meals",
      title: "Plan the family meals for the week",
      state: "passed",
    },
    {
      id: "school-run",
      title: "Arrange the school run for Thursday",
      state: "passed",
    },
    {
      id: "weekend-shop",
      title: "Write the shopping list for the weekend",
      state: "running",
    },
    {
      id: "boiler-service",
      title: "Book the boiler service before the cold weather",
      state: "waiting",
    },
  ],
};

const FAILED_RUN: FactoryStatus = {
  updatedAt: minutesAgo(6),
  loop: "running",
  today: { passed: 5, failed: 2 },
  tasks: [
    {
      id: "joinery-invoice",
      title: "Send the deposit invoice for the joinery job",
      state: "failed",
    },
    {
      id: "roof-survey",
      title: "Check the roof measurements against the plan",
      state: "failed",
    },
    {
      id: "kitchen-plan",
      title: "Draw up the kitchen cabinet plan",
      state: "passed",
    },
    {
      id: "tile-delivery",
      title: "Confirm the tile delivery for Tuesday",
      state: "passed",
    },
    {
      id: "hall-plaster",
      title: "Patch the plaster in the hallway",
      state: "running",
    },
    {
      id: "family-week",
      title: "Lay out the family week around the school break",
      state: "held",
    },
  ],
};

const WORKING: FactoryStatus = {
  updatedAt: minutesAgo(2),
  loop: "running",
  today: { passed: 5, failed: 1 },
  tasks: [
    { id: "quote-kitchen", title: "Price the kitchen refit from the measurements", state: "passed" },
    { id: "quote-bathroom", title: "Send the bathroom quote to the customer", state: "passed" },
    { id: "hall-tiles", title: "Order the wall tiles for the hallway", state: "running" },
    { id: "roof-scaffold", title: "Check the scaffold hire dates for the roof", state: "running" },
    { id: "leaking-tap", title: "Book the plumber for the leaking tap", state: "waiting" },
    { id: "family-week", title: "Lay out the family week around the school break", state: "held" },
  ],
  running: [
    { lane: 1, task: "hall-tiles", seconds: 185 },
    { lane: 2, task: "roof-scaffold", seconds: 3725 },
  ],
  queue: {
    tasks: [{ id: "leaking-tap", title: "Book the plumber for the leaking tap" }],
    rest: 8,
  },
  recent: [
    {
      task: "roof-survey",
      passed: false,
      when: minutesAgo(18),
      reason: "The scaffold height was missing from the plan",
    },
    { task: "quote-bathroom", passed: true, when: minutesAgo(12) },
    { task: "quote-kitchen", passed: true, when: minutesAgo(4) },
  ],
  held: [{ id: "family-week", title: "Lay out the family week around the school break" }],
  heatStopsToday: 1,
  usage: { week: 42, month: 17 },
  passesAllTime: 190,
};

const IDLE: FactoryStatus = {
  updatedAt: minutesAgo(4),
  loop: "running",
  today: { passed: 2, failed: 0 },
  tasks: [
    { id: "quote-kitchen", title: "Price the kitchen refit from the measurements", state: "passed" },
    { id: "quote-bathroom", title: "Send the bathroom quote to the customer", state: "passed" },
  ],
  running: [],
  queue: { tasks: [], rest: 0 },
  recent: [
    { task: "quote-bathroom", passed: true, when: minutesAgo(9) },
    { task: "quote-kitchen", passed: true, when: minutesAgo(3) },
  ],
  held: [],
  heatStopsToday: 0,
  usage: { week: 18, month: 9 },
  passesAllTime: 4,
};

const TWO_FAILURES: FactoryStatus = {
  updatedAt: minutesAgo(6),
  loop: "running",
  today: { passed: 5, failed: 2 },
  tasks: [
    { id: "joinery-invoice", title: "Send the deposit invoice for the joinery job", state: "failed" },
    { id: "roof-survey", title: "Check the roof measurements against the plan", state: "failed" },
    { id: "kitchen-plan", title: "Draw up the kitchen cabinet plan", state: "passed" },
    { id: "tile-delivery", title: "Confirm the tile delivery for Tuesday", state: "passed" },
    { id: "hall-plaster", title: "Patch the plaster in the hallway", state: "running" },
    { id: "family-week", title: "Lay out the family week around the school break", state: "held" },
  ],
  running: [{ lane: 1, task: "hall-plaster", seconds: 95 }],
  queue: {
    tasks: [{ id: "tile-delivery", title: "Confirm the tile delivery for Tuesday" }],
    rest: 0,
  },
  recent: [
    {
      task: "joinery-invoice",
      passed: false,
      when: minutesAgo(16),
      reason: "Tests failed in server/status.test.ts",
    },
    { task: "kitchen-plan", passed: true, when: minutesAgo(11) },
    {
      task: "roof-survey",
      passed: false,
      when: minutesAgo(3),
      reason: "The plan is missing two wall sizes",
    },
  ],
  held: [{ id: "family-week", title: "Lay out the family week around the school break" }],
  heatStopsToday: 1,
  usage: { week: 35, month: 14 },
  passesAllTime: 120,
};

const TASK_PREVIEW_FORM: FactoryTaskForm = {
  title: "Check the scaffold hire dates",
  goal: "Read the scaffold hire dates for the roof and list any week the hire runs short.",
  doneLooksLike: "The scaffold hire dates are listed for every week.\nAny week that runs short is named with the date.",
  mayTouch: "apps/web/src/factory.tsx\napps/web/src/factory-task.tsx",
  newPaths: ["apps/web/src/factory-task.tsx"],
  doneWhen: "node --test apps/web/test/factory-task-model.test.ts\nnode tools/design-check.mjs --strict",
};

const TASK_REFUSED_FORM: FactoryTaskForm = {
  ...TASK_PREVIEW_FORM,
  mayTouch: "apps/helper/run.ts\napps/web/src/factory-task.tsx",
  newPaths: ["apps/web/src/factory-task.tsx"],
};

const REFUSED_WORDS = "A path may not touch a closed place.";

export const states: GalleryState[] = [
  {
    surface: "Factory",
    state: "Loading",
    note: "The factory sheet while the status from the Record machine is on its way.",
    replies: {
      "GET /api/factory": { wait: true },
    },
  },
  {
    surface: "Factory",
    state: "Not set up",
    note: "The factory is off because no status file has been set up yet.",
    replies: {
      "GET /api/factory": { status: 200, body: { on: false } },
    },
  },
  {
    surface: "Factory",
    state: "Fresh news with passed tasks",
    note: "Today's work is fresh and the passing tasks are listed in their groups.",
    replies: {
      "GET /api/factory": factoryReply(FRESH_WORK),
    },
  },
  {
    surface: "Factory",
    state: "Stale news",
    note: "The status file is three hours old, so the sheet warns that it may be out of date.",
    replies: {
      "GET /api/factory": factoryReply(STALE_WEEK),
    },
  },
  {
    surface: "Factory",
    state: "A run with failures",
    lead: true,
    note: "A fresh run with two failed tasks and the rest of the work around them.",
    replies: {
      "GET /api/factory": factoryReply(FAILED_RUN),
    },
  },
  {
    surface: "Factory",
    state: "Working",
    note: "Two lanes running, nine waiting, recent results and a sent task in the inbox.",
    replies: {
      "GET /api/factory": factoryReply(WORKING),
      "GET /api/factory/tasks": inboxReply([
        {
          name: "TA-20261225-002-paint-the-hallway.md",
          title: "Paint the hallway",
          writtenAt: minutesAgo(5),
          held: false,
        },
      ]),
    },
  },
  {
    surface: "Factory",
    state: "Idle",
    note: "Nothing is running or waiting, so the first line says the factory is idle.",
    replies: {
      "GET /api/factory": factoryReply(IDLE),
      "GET /api/factory/tasks": inboxReply([]),
    },
  },
  {
    surface: "Factory",
    state: "Two failures with reasons",
    note: "Two failed results each show their one plain reason, newest first.",
    replies: {
      "GET /api/factory": factoryReply(TWO_FAILURES),
      "GET /api/factory/tasks": inboxReply([]),
    },
  },
  {
    surface: "Factory",
    state: "Inbox not set up",
    note: "The status loads and the factory inbox is not set up yet, so that part says so.",
    replies: {
      "GET /api/factory": factoryReply(WORKING),
      "GET /api/factory/tasks": {
        status: 409,
        body: { error: "The factory inbox is not set up." },
      },
    },
  },
  {
    surface: "Factory",
    state: "New task: preview",
    note: "The New task sheet filled in, with the live preview of the task file.",
    replies: {
      "POST /api/factory/tasks": {
        status: 201,
        body: {
          task: {
            name: "TA-20261225-003-check-the-scaffold-hire-dates.md",
            title: TASK_PREVIEW_FORM.title,
            writtenAt: minutesAgo(2),
            held: false,
          },
        },
      },
    },
    newTask: { form: TASK_PREVIEW_FORM },
  },
  {
    surface: "Factory",
    state: "New task: refused",
    note: "The server refused a closed path, and its words sit beside the Files field.",
    replies: {
      "POST /api/factory/tasks": {
        status: 400,
        body: { error: REFUSED_WORDS },
      },
    },
    newTask: { form: TASK_REFUSED_FORM, serverError: REFUSED_WORDS },
  },
  {
    surface: "Factory",
    state: "Problem with the file",
    note: "The status file is there but it cannot be read, with the check to make.",
    replies: {
      "GET /api/factory": {
        status: 200,
        body: { on: true, problem: "The factory status file is not valid JSON." },
      },
    },
  },
  {
    surface: "Factory",
    state: "Error",
    note: "The factory status did not load and the Record machine gives its plain reason.",
    replies: {
      "GET /api/factory": errorReply("The factory status could not be read."),
    },
  },
  {
    surface: "Factory",
    state: "Offline",
    note: "The factory sheet with no connection to the Record machine.",
    replies: {
      "GET /api/factory": { fail: true },
    },
  },
];
