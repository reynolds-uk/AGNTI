// The factory sheet in every state, with made-up work for a small building firm and a family's week.
import type { FactoryTaskForm } from "../factory-task-model.ts";
import type { FactoryListEntry } from "../factories-model.ts";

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
  /** The factory chosen when the picker shows, for states with more than one factory. */
  chosenFactory?: string;
  /** Whether the picker's list is opened once the factory list arrives. */
  pickerOpen?: boolean;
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
  waiting?: FactoryWaiting;
  passesAllTime?: number;
  idleSince?: string;
  needsYou?: {
    task: string;
    reason: "failed-every-try" | "refused-when-joined" | "stopped-by-the-time-limit" | "held";
    at: string;
  }[];
}

interface FactoryWaitingChange {
  task: string;
  at: string;
  files: number;
  added: number;
  removed: number;
  paths: string[];
  closed: boolean;
}

interface FactoryWaiting {
  total: number;
  files: number;
  added: number;
  removed: number;
  changes: FactoryWaitingChange[];
}

// Made-up dates sit near the 20th of December 2026, written as ISO strings.
export const LOADED_AT = new Date("2026-12-26T08:00:00.000Z");
export const FACTORY_GALLERY_NOW = LOADED_AT;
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

function factoriesReply(
  factories: FactoryListEntry[],
  more = 0,
  problem: string | null = null,
): Reply {
  return { status: 200, body: { factories, more, problem } };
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

/** desk-two's status: the same work as the week above, fresh now, with the loop still running. */
const DESK_TWO_STATUS: FactoryStatus = {
  ...STALE_WEEK,
  updatedAt: minutesAgo(2),
  loop: "running",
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

const NEEDS_YOU: FactoryStatus = {
  updatedAt: minutesAgo(5),
  loop: "running",
  today: { passed: 3, failed: 4 },
  tasks: [
    { id: "joinery-invoice", title: "Send the deposit invoice for the joinery job", state: "failed" },
    { id: "hall-plaster", title: "Patch the plaster in the hallway", state: "failed" },
    { id: "roof-survey", title: "Check the roof measurements against the plan", state: "failed" },
    { id: "family-week", title: "Lay out the family week around the school break", state: "held" },
  ],
  needsYou: [
    { task: "family-week", reason: "held", at: minutesAgo(8) },
    { task: "roof-survey", reason: "stopped-by-the-time-limit", at: minutesAgo(12) },
    { task: "hall-plaster", reason: "refused-when-joined", at: minutesAgo(16) },
    { task: "joinery-invoice", reason: "failed-every-try", at: minutesAgo(20) },
  ],
};

const RUN_DRY: FactoryStatus = {
  ...IDLE,
  idleSince: "05:24",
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

const NO_TASKS_YET: FactoryStatus = {
  updatedAt: minutesAgo(1),
  loop: "running",
  today: { passed: 0, failed: 0 },
  tasks: [],
  running: [],
  queue: { tasks: [], rest: 0 },
  recent: [],
  held: [],
  heatStopsToday: 0,
  usage: { week: 0, month: 0 },
  passesAllTime: 0,
};

const ONE_TASK: FactoryStatus = {
  updatedAt: minutesAgo(2),
  loop: "running",
  today: { passed: 0, failed: 0 },
  tasks: [
    { id: "hall-tiles", title: "Order the wall tiles for the hallway", state: "running" },
  ],
  running: [{ lane: 1, task: "hall-tiles", seconds: 45 }],
  queue: { tasks: [], rest: 0 },
  recent: [],
  held: [],
  heatStopsToday: 0,
  usage: { week: 4, month: 2 },
  passesAllTime: 1,
};

const MANY_TASKS: FactoryStatus = {
  updatedAt: minutesAgo(3),
  loop: "running",
  today: { passed: 8, failed: 1 },
  tasks: [
    { id: "tile-delivery", title: "Confirm the tile delivery for Tuesday", state: "passed" },
    { id: "quote-kitchen", title: "Price the kitchen refit from the measurements", state: "passed" },
    { id: "quote-bathroom", title: "Send the bathroom quote to the customer", state: "passed" },
    { id: "joinery-invoice", title: "Send the deposit invoice for the joinery job", state: "passed" },
    { id: "roof-scaffold", title: "Check the scaffold hire dates for the roof", state: "running" },
    { id: "hall-tiles", title: "Order the wall tiles for the hallway", state: "running" },
    { id: "kitchen-plan", title: "Draw up the kitchen cabinet plan", state: "running" },
    { id: "leaking-tap", title: "Book the plumber for the leaking tap", state: "waiting" },
    { id: "boiler-service", title: "Book the boiler service before the cold weather", state: "waiting" },
    { id: "roof-survey", title: "Check the roof measurements against the plan", state: "failed" },
    { id: "family-week", title: "Lay out the family week around the school break", state: "held" },
    { id: "hall-plaster", title: "Patch the plaster in the hallway", state: "held" },
  ],
  running: [
    { lane: 1, task: "roof-scaffold", seconds: 420 },
    { lane: 2, task: "hall-tiles", seconds: 95 },
    { lane: 3, task: "kitchen-plan", seconds: 1480 },
  ],
  queue: {
    tasks: [
      { id: "leaking-tap", title: "Book the plumber for the leaking tap" },
      { id: "boiler-service", title: "Book the boiler service before the cold weather" },
      { id: "paint-hallway", title: "Paint the hallway" },
      { id: "gravel-path", title: "Order the gravel for the garden path" },
    ],
    rest: 6,
  },
  recent: [
    {
      task: "roof-survey",
      passed: false,
      when: minutesAgo(22),
      reason: "The plan is missing two wall sizes",
    },
    { task: "joinery-invoice", passed: true, when: minutesAgo(18) },
    { task: "quote-bathroom", passed: true, when: minutesAgo(14) },
    { task: "tile-delivery", passed: true, when: minutesAgo(11) },
    { task: "quote-kitchen", passed: true, when: minutesAgo(7) },
  ],
  held: [
    { id: "family-week", title: "Lay out the family week around the school break" },
    { id: "hall-plaster", title: "Patch the plaster in the hallway" },
  ],
  heatStopsToday: 2,
  usage: { week: 38, month: 21 },
  passesAllTime: 84,
};

const STOPPED_LOOP: FactoryStatus = {
  updatedAt: minutesAgo(10),
  loop: "stopped",
  today: { passed: 3, failed: 1 },
  tasks: [
    { id: "quote-kitchen", title: "Price the kitchen refit from the measurements", state: "passed" },
    { id: "roof-survey", title: "Check the roof measurements against the plan", state: "failed" },
    { id: "family-week", title: "Lay out the family week around the school break", state: "held" },
  ],
  running: [],
  queue: { tasks: [], rest: 0 },
  recent: [
    {
      task: "roof-survey",
      passed: false,
      when: minutesAgo(12),
      reason: "The plan is missing two wall sizes",
    },
    { task: "quote-kitchen", passed: true, when: minutesAgo(20) },
  ],
  held: [{ id: "family-week", title: "Lay out the family week around the school break" }],
  heatStopsToday: 0,
  usage: { week: 15, month: 7 },
  passesAllTime: 60,
};

const LONG_TITLES: FactoryStatus = {
  updatedAt: minutesAgo(7),
  loop: "running",
  today: { passed: 2, failed: 1 },
  tasks: [
    {
      id: "scaffold-dates",
      title: "Check the scaffold hire dates for the whole roof, the side return and the garden room",
      state: "running",
    },
    {
      id: "hallway-plaster",
      title: "Patch the plaster in the hallway, sand the staircase wall and paint both coats before Friday",
      state: "passed",
    },
    {
      id: "family-week",
      title: "Lay out the family week around the school break, the boiler service and the trip to see grandma",
      state: "held",
    },
  ],
  running: [{ lane: 1, task: "scaffold-dates", seconds: 130 }],
  queue: {
    tasks: [
      {
        id: "leaking-tap",
        title: "Book the plumber for the leaking tap in the downstairs bathroom before the weekend",
      },
    ],
    rest: 0,
  },
  recent: [
    { task: "hallway-plaster", passed: true, when: minutesAgo(15) },
    {
      task: "scaffold-dates",
      passed: false,
      when: minutesAgo(9),
      reason: "The scaffold height was missing from the plan and the side return had no measurement",
    },
  ],
  held: [
    {
      id: "family-week",
      title: "Lay out the family week around the school break, the boiler service and the trip to see grandma",
    },
  ],
  heatStopsToday: 1,
  usage: { week: 20, month: 11 },
  passesAllTime: 40,
};

const LARGE_COUNTS: FactoryStatus = {
  updatedAt: minutesAgo(4),
  loop: "running",
  today: { passed: 98765, failed: 4321 },
  tasks: [
    { id: "quote-kitchen", title: "Price the kitchen refit from the measurements", state: "passed" },
    { id: "hall-tiles", title: "Order the wall tiles for the hallway", state: "running" },
  ],
  running: [{ lane: 1, task: "hall-tiles", seconds: 120 }],
  queue: { tasks: [], rest: 1234567 },
  recent: [{ task: "quote-kitchen", passed: true, when: minutesAgo(2) }],
  held: [],
  heatStopsToday: 1234,
  usage: { week: 100, month: 100 },
  passesAllTime: 1234567,
};

const WAITING_CHANGE_LIST: FactoryWaitingChange[] = [
  {
    task: "quote-kitchen",
    at: minutesAgo(120),
    files: 1,
    added: 12,
    removed: 3,
    paths: ["apps/web/src/factory.tsx"],
    closed: false,
  },
  {
    task: "quote-bathroom",
    at: minutesAgo(110),
    files: 2,
    added: 28,
    removed: 5,
    paths: ["apps/web/src/factory-model.ts", "apps/web/test/factory-model.test.ts"],
    closed: false,
  },
  {
    task: "roof-survey",
    at: minutesAgo(98),
    files: 1,
    added: 4,
    removed: 1,
    paths: ["docs/site/src/content/docs/use/factory.md"],
    closed: false,
  },
  {
    task: "hall-tiles",
    at: minutesAgo(86),
    files: 2,
    added: 33,
    removed: 8,
    paths: ["apps/helper/run.ts", "apps/helper/run-model.ts"],
    closed: true,
  },
  {
    task: "leaking-tap",
    at: minutesAgo(72),
    files: 3,
    added: 40,
    removed: 2,
    paths: ["apps/web/src/factory-waiting.tsx", "apps/web/src/factory-waiting-model.ts", "apps/web/test/factory-waiting-model.test.ts"],
    closed: false,
  },
  {
    task: "family-week",
    at: minutesAgo(65),
    files: 1,
    added: 60,
    removed: 12,
    paths: ["apps/web/src/gallery/factory-data.ts"],
    closed: false,
  },
  {
    task: "joinery-invoice",
    at: minutesAgo(54),
    files: 4,
    added: 18,
    removed: 9,
    paths: ["apps/web/src/factory-api.ts", "apps/web/src/factory-waiting-model.ts", "apps/web/src/factory-waiting.tsx", "apps/web/src/gallery/factory-entries.tsx"],
    closed: false,
  },
  {
    task: "kitchen-plan",
    at: minutesAgo(46),
    files: 1,
    added: 7,
    removed: 0,
    paths: ["tools/checks/run.mjs"],
    closed: true,
  },
  {
    task: "tile-delivery",
    at: minutesAgo(38),
    files: 2,
    added: 22,
    removed: 6,
    paths: ["apps/web/src/factory-waiting.tsx", "apps/web/src/factory.tsx"],
    closed: false,
  },
  {
    task: "hall-plaster",
    at: minutesAgo(29),
    files: 3,
    added: 15,
    removed: 4,
    paths: ["apps/web/src/gallery/factory-data.ts", "apps/web/test/gallery-factory.test.ts", "docs/site/src/content/docs/use/factory.md"],
    closed: false,
  },
  {
    task: "boiler-service",
    at: minutesAgo(17),
    files: 1,
    added: 9,
    removed: 2,
    paths: ["apps/web/src/factory-waiting.tsx"],
    closed: false,
  },
  {
    task: "roof-scaffold",
    at: minutesAgo(5),
    files: 5,
    added: 120,
    removed: 40,
    paths: [
      "apps/web/src/factory-waiting-model.ts",
      "apps/web/src/factory-waiting.tsx",
      "apps/web/src/factory.tsx",
      "apps/web/test/factory-waiting-model.test.ts",
      "docs/site/src/content/docs/use/factory.md",
    ],
    closed: false,
  },
];

const WAITING_CHANGES: FactoryWaiting = {
  total: WAITING_CHANGE_LIST.length,
  files: WAITING_CHANGE_LIST.reduce((total, change) => total + change.files, 0),
  added: WAITING_CHANGE_LIST.reduce((total, change) => total + change.added, 0),
  removed: WAITING_CHANGE_LIST.reduce((total, change) => total + change.removed, 0),
  changes: WAITING_CHANGE_LIST,
};

const WAITING_MARKS_REPLY: Reply = {
  status: 200,
  body: {
    kept: true,
    marks: [
      { task: "quote-kitchen", mark: "looks-right", note: "", markedAt: minutesAgo(100) },
      { task: "quote-bathroom", mark: "looks-right", note: "", markedAt: minutesAgo(92) },
      { task: "leaking-tap", mark: "looks-right", note: "The tap still drips after a turn.", markedAt: minutesAgo(60) },
      { task: "tile-delivery", mark: "looks-right", note: "", markedAt: minutesAgo(30) },
      { task: "roof-scaffold", mark: "looks-right", note: "", markedAt: minutesAgo(4) },
      { task: "boiler-service", mark: "set-aside", note: "After the winter check.", markedAt: minutesAgo(15) },
      { task: "hall-plaster", mark: "needs-a-reader", note: "", markedAt: minutesAgo(24) },
      { task: "family-week", mark: null, note: "Wait for the kitchen measurements.", markedAt: minutesAgo(58) },
    ],
  },
};

const ROOF_SURVEY_CHANGE_DIFF = {
  files: [
    {
      path: "docs/site/src/content/docs/use/factory.md",
      oldPath: null,
      change: "changed",
      added: 4,
      removed: 1,
      binary: false,
      cut: false,
      hunks: [
        {
          header: "@@ -20,3 +20,6 @@",
          lines: [
            { kind: "context", text: "Each change shows its task and counts.", oldLine: 20, newLine: 20 },
            { kind: "removed", text: "Open its paths from the row.", oldLine: 21, newLine: null },
            { kind: "added", text: "Choose the row to open the review sheet.", oldLine: null, newLine: 21 },
            { kind: "added", text: "The sheet shows each file and its lines.", oldLine: null, newLine: 22 },
            { kind: "added", text: "Choose a file to fold it open or shut.", oldLine: null, newLine: 23 },
            { kind: "added", text: "Close the sheet to go back to the factory.", oldLine: null, newLine: 24 },
            { kind: "context", text: "A change that touches a closed place carries the tag.", oldLine: 22, newLine: 25 },
          ],
        },
      ],
    },
  ],
  added: 4,
  removed: 1,
  cut: false,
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

const CLOUD_RUNNER = "cloud-runner";
const DESK_TWO = "desk-two";
const GARDEN_ROOM = "garden-room";
const STATUS_FILE_PROBLEM = "The factory status file is not valid JSON.";
const FOLDERS_PROBLEM = "The factories folder cannot be read.";

const CLOUD_RUNNER_LIST: FactoryListEntry = {
  name: CLOUD_RUNNER,
  on: true,
  loop: "running",
  updatedAt: minutesAgo(2),
  running: 2,
  waiting: 9,
  needsYou: 0,
};

const DESK_TWO_LIST: FactoryListEntry = {
  name: DESK_TWO,
  on: true,
  loop: "running",
  updatedAt: hoursAgo(3),
  running: 1,
  waiting: 1,
  needsYou: 0,
};

const GARDEN_ROOM_LIST: FactoryListEntry = { name: GARDEN_ROOM, on: false };

const DESK_TWO_PROBLEM_LIST: FactoryListEntry = {
  name: DESK_TWO,
  on: true,
  problem: STATUS_FILE_PROBLEM,
};

const TWENTY_FACTORY_NAMES = [
  "bench-01",
  "bench-02",
  "bench-03",
  "bench-04",
  "bench-05",
  "bench-06",
  "bench-07",
  "bench-08",
  "bench-09",
  "bench-10",
  "bench-11",
  "bench-12",
  "bench-13",
  "bench-14",
  "bench-15",
  "bench-16",
  "bench-17",
  "bench-18",
  CLOUD_RUNNER,
  DESK_TWO,
];

function listedFactory(name: string, index: number): FactoryListEntry {
  if (name === CLOUD_RUNNER) return CLOUD_RUNNER_LIST;
  if (name === DESK_TWO) return DESK_TWO_LIST;
  if (index === 0) {
    return {
      name,
      on: true,
      loop: "running",
      updatedAt: minutesAgo(4),
      running: 0,
      waiting: 0,
      needsYou: 0,
    };
  }
  return {
    name,
    on: true,
    loop: index % 3 === 0 ? "stopped" : "running",
    updatedAt: minutesAgo(index + 1),
    running: index % 4 === 0 ? 1 : 0,
    waiting: index % 5,
    needsYou: index % 7 === 0 ? 1 : 0,
  };
}

const TWENTY_FACTORIES = TWENTY_FACTORY_NAMES.map(listedFactory);

export const states: GalleryState[] = [
  {
    surface: "Factory",
    state: "Loading",
    note: "The factory sheet while the status from the Record machine is on its way.",
    replies: {
      "GET /api/factory": { wait: true },
      "GET /api/factory/tasks": { wait: true },
    },
  },
  {
    surface: "Factory",
    state: "Not set up",
    note: "The factory is off because no status file has been set up yet.",
    replies: {
      "GET /api/factory": { status: 200, body: { on: false } },
      "GET /api/factory/tasks": inboxReply([]),
    },
  },
  {
    surface: "Factory",
    state: "No tasks yet",
    note: "No tasks have been written yet, with Reload ready to read the file again.",
    replies: {
      "GET /api/factory": factoryReply(NO_TASKS_YET),
      "GET /api/factory/tasks": inboxReply([]),
    },
  },
  {
    surface: "Factory",
    state: "One task",
    note: "One task is running in one lane and nothing else is listed.",
    replies: {
      "GET /api/factory": factoryReply(ONE_TASK),
      "GET /api/factory/tasks": inboxReply([]),
    },
  },
  {
    surface: "Factory",
    state: "Fresh news with passed tasks",
    note: "Today's work is fresh and the passing tasks are listed in their groups.",
    replies: {
      "GET /api/factory": factoryReply(FRESH_WORK),
      "GET /api/factory/tasks": inboxReply([]),
    },
  },
  {
    surface: "Factory",
    state: "Stale news",
    note: "The status file is three hours old, so the sheet warns that it may be out of date.",
    replies: {
      "GET /api/factory": factoryReply(STALE_WEEK),
      "GET /api/factory/tasks": inboxReply([]),
    },
  },
  {
    surface: "Factory",
    state: "A run with failures",
    note: "A fresh run with two failed tasks and the rest of the work around them.",
    replies: {
      "GET /api/factory": factoryReply(FAILED_RUN),
      "GET /api/factory/tasks": inboxReply([]),
    },
  },
  {
    surface: "Factory",
    state: "Working",
    lead: true,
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
    state: "Many tasks",
    note: "Three lanes running, ten waiting, five recent results and two held, enough to scroll on a phone.",
    replies: {
      "GET /api/factory": factoryReply(MANY_TASKS),
      "GET /api/factory/tasks": inboxReply([]),
    },
  },
  {
    surface: "Factory",
    state: "Changes waiting",
    note: "Twelve changes built by the factory are waiting to be applied, with marks, a note and two closed places.",
    replies: {
      "GET /api/factory": factoryReply({ ...WORKING, waiting: WAITING_CHANGES }),
      "GET /api/factory/tasks": inboxReply([]),
      "GET /api/factory/changes": WAITING_MARKS_REPLY,
    },
  },
  {
    surface: "Factory",
    state: "Reading a change",
    note: "The review sheet is open and the change from the Record machine is still on its way.",
    replies: {
      "GET /api/factory": factoryReply({ ...WORKING, waiting: WAITING_CHANGES }),
      "GET /api/factory/tasks": inboxReply([]),
      "GET /api/factory/changes/roof-survey": { wait: true },
    },
  },
  {
    surface: "Factory",
    state: "A change, opened",
    note: "The review sheet is open on one file with its lines folded open.",
    replies: {
      "GET /api/factory": factoryReply({ ...WORKING, waiting: WAITING_CHANGES }),
      "GET /api/factory/tasks": inboxReply([]),
      "GET /api/factory/changes/roof-survey": {
        status: 200,
        body: { task: "roof-survey", tooLarge: false, diff: ROOF_SURVEY_CHANGE_DIFF },
      },
    },
  },
  {
    surface: "Factory",
    state: "Reviewing not set up",
    note: "The review sheet is open and the folder of changes is not set in the configuration file.",
    replies: {
      "GET /api/factory": factoryReply({ ...WORKING, waiting: WAITING_CHANGES }),
      "GET /api/factory/tasks": inboxReply([]),
      "GET /api/factory/changes/roof-survey": {
        status: 409,
        body: { error: "Reviewing changes is not set up." },
      },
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
    state: "Needs you",
    note: "Four tasks need a person and the top of the sheet says so.",
    replies: {
      "GET /api/factory": factoryReply(NEEDS_YOU),
      "GET /api/factory/tasks": inboxReply([]),
    },
  },
  {
    surface: "Factory",
    state: "Run dry",
    note: "Nothing needs a person and the factory has been idle since 05:24.",
    replies: {
      "GET /api/factory": factoryReply(RUN_DRY),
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
    state: "Stopped loop",
    note: "The loop is stopped, with a passed task, a failed task and a held task still listed.",
    replies: {
      "GET /api/factory": factoryReply(STOPPED_LOOP),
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
    state: "Inbox unavailable",
    note: "The status loads and the factory inbox cannot be read, so that part says Not available yet.",
    replies: {
      "GET /api/factory": factoryReply(WORKING),
      "GET /api/factory/tasks": {
        status: 404,
        body: { error: "The factory inbox could not be read." },
      },
    },
  },
  {
    surface: "Factory",
    state: "Long titles",
    note: "Long task titles and a long inbox task wrap across lines on a phone.",
    replies: {
      "GET /api/factory": factoryReply(LONG_TITLES),
      "GET /api/factory/tasks": inboxReply([
        {
          name: "TA-20261225-004-check-the-scaffold-hire-dates-for-the-whole-roof-and-side-return.md",
          title: "Check the scaffold hire dates for the whole roof and both sides of the hallway extension",
          writtenAt: minutesAgo(3),
          held: false,
        },
      ]),
    },
  },
  {
    surface: "Factory",
    state: "Large counts",
    note: "A very large number of passed tasks, waiting tasks and heat stops in the status.",
    replies: {
      "GET /api/factory": factoryReply(LARGE_COUNTS),
      "GET /api/factory/tasks": inboxReply([]),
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
      "GET /api/factory/tasks": inboxReply([]),
    },
  },
  {
    surface: "Factory",
    state: "Error",
    note: "The factory status did not load and the Record machine gives its plain reason, with Try again ready.",
    replies: {
      "GET /api/factory": errorReply("The factory status could not be read."),
      "GET /api/factory/tasks": inboxReply([]),
    },
  },
  {
    surface: "Factory",
    state: "Offline",
    note: "The factory sheet with no connection to the Record machine.",
    replies: {
      "GET /api/factory": { fail: true },
      "GET /api/factory/tasks": { fail: true },
    },
  },
  {
    surface: "Factory",
    state: "Two factories, first chosen",
    note: "Two factories are listed with the first chosen, cloud-runner, and its own status and tasks.",
    chosenFactory: CLOUD_RUNNER,
    replies: {
      "GET /api/factories": factoriesReply([CLOUD_RUNNER_LIST, DESK_TWO_LIST]),
      [`GET /api/factory?factory=${CLOUD_RUNNER}`]: factoryReply(WORKING),
      [`GET /api/factory/tasks?factory=${CLOUD_RUNNER}`]: inboxReply([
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
    state: "Two factories, second chosen",
    note: "Two factories are listed with the second chosen, desk-two, and its own status and tasks.",
    chosenFactory: DESK_TWO,
    replies: {
      "GET /api/factories": factoriesReply([CLOUD_RUNNER_LIST, DESK_TWO_LIST]),
      [`GET /api/factory?factory=${DESK_TWO}`]: factoryReply(DESK_TWO_STATUS),
      [`GET /api/factory/tasks?factory=${DESK_TWO}`]: inboxReply([
        {
          name: "TA-20261224-004-write-the-shopping-list.md",
          title: "Write the shopping list for the weekend",
          writtenAt: minutesAgo(8),
          held: false,
        },
      ]),
    },
  },
  {
    surface: "Factory",
    state: "Three factories, list open",
    note: "Three factories are listed with the list open and a tick on the chosen desk-two.",
    chosenFactory: DESK_TWO,
    pickerOpen: true,
    replies: {
      "GET /api/factories": factoriesReply([CLOUD_RUNNER_LIST, DESK_TWO_LIST, GARDEN_ROOM_LIST]),
      [`GET /api/factory?factory=${DESK_TWO}`]: factoryReply(DESK_TWO_STATUS),
      [`GET /api/factory/tasks?factory=${DESK_TWO}`]: inboxReply([
        {
          name: "TA-20261224-004-write-the-shopping-list.md",
          title: "Write the shopping list for the weekend",
          writtenAt: minutesAgo(8),
          held: false,
        },
      ]),
    },
  },
  {
    surface: "Factory",
    state: "A factory with a problem",
    note: "One of two factories has a problem with its status file, and the chosen one says so.",
    chosenFactory: DESK_TWO,
    replies: {
      "GET /api/factories": factoriesReply([CLOUD_RUNNER_LIST, DESK_TWO_PROBLEM_LIST]),
      [`GET /api/factory?factory=${DESK_TWO}`]: {
        status: 200,
        body: { on: true, problem: STATUS_FILE_PROBLEM },
      },
      [`GET /api/factory/tasks?factory=${DESK_TWO}`]: inboxReply([]),
    },
  },
  {
    surface: "Factory",
    state: "Twenty factories with three more",
    note: "Twenty factories are listed with the list open, and three more are in the folder.",
    chosenFactory: TWENTY_FACTORY_NAMES[0]!,
    pickerOpen: true,
    replies: {
      "GET /api/factories": factoriesReply(TWENTY_FACTORIES, 3),
      [`GET /api/factory?factory=${TWENTY_FACTORY_NAMES[0]}`]: factoryReply(IDLE),
      [`GET /api/factory/tasks?factory=${TWENTY_FACTORY_NAMES[0]}`]: inboxReply([]),
    },
  },
  {
    surface: "Factory",
    state: "Factories folder unreadable",
    note: "The factories folder cannot be read, so the single factory still shows its own status.",
    replies: {
      "GET /api/factories": factoriesReply([], 0, FOLDERS_PROBLEM),
      "GET /api/factory": factoryReply(WORKING),
      "GET /api/factory/tasks": inboxReply([]),
    },
  },
];
