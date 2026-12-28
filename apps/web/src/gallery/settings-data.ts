// Schedules, model rules and workers in every state, with made-up data dated near the 20th of December 2026.
import { nextRun, parseSchedule } from "../../../../packages/shared/src/schedule.ts";

interface GalleryReply {
  status: number;
  body: unknown;
}

type Reply = GalleryReply | { fail: true } | { wait: true };

interface GalleryState {
  surface: string;
  state: string;
  note?: string;
  lead?: boolean;
  replies: Record<string, Reply>;
}

type Lane = "research" | "build";
type RuleLane = Lane | "any";
type AskChoice = "more-time" | "more-budget" | "a-decision";

interface ScheduleRow {
  id: number;
  title: string;
  lane: Lane;
  ask: string;
  budgetPence: number;
  rule: string;
  nextRunAt: string;
  lastJobId: string | null;
  paused: boolean;
  createdAt: string;
  endedAt: string | null;
}

interface ModelRule {
  lane: RuleLane;
  maxPence: number | null;
  model: string;
}

interface ModelRulesBody {
  set: boolean;
  rules: ModelRule[];
  errors: string[];
}

interface WorkerProfile {
  profileVersion: 1;
  id: string;
  role: string;
  lane: Lane;
  adapter: string;
  model: string | null;
  budgetPence: number;
  timeLimitSeconds: number;
  mayAskFor: AskChoice[];
}

interface WorkersBody {
  profiles: WorkerProfile[];
  errors: string[];
}

const NOW = new Date("2026-12-20T08:00:00.000Z");
const NOW_MS = NOW.getTime();
const HOUR_MS = 60 * 60_000;
const DAY_MS = 24 * HOUR_MS;

function hoursBefore(hours: number): string {
  return new Date(NOW_MS - hours * HOUR_MS).toISOString();
}

function daysBefore(days: number): string {
  return new Date(NOW_MS - days * DAY_MS).toISOString();
}

function nextFor(rule: string): string {
  const parsed = parseSchedule(rule);
  if (!parsed.ok) throw new Error(`Bad made-up schedule rule: ${rule}`);
  return nextRun(parsed.schedule, NOW).toISOString();
}

function schedule(input: Omit<ScheduleRow, "nextRunAt">): ScheduleRow {
  return { ...input, nextRunAt: nextFor(input.rule) };
}

function worker(input: {
  id: string;
  role: string;
  lane: Lane;
  model: string | null;
  budgetPence: number;
  timeLimitSeconds: number;
  mayAskFor?: AskChoice[];
}): WorkerProfile {
  return {
    profileVersion: 1,
    adapter: "local",
    mayAskFor: [],
    ...input,
  };
}

function schedulesReply(rows: ScheduleRow[]): Reply {
  return { status: 200, body: { schedules: rows } };
}

function rulesReply(body: ModelRulesBody): Reply {
  return { status: 200, body };
}

function workersReply(profiles: WorkerProfile[], errors: string[] = []): Reply {
  const body: WorkersBody = { profiles, errors };
  return { status: 200, body };
}

function errorReply(message: string): Reply {
  return { status: 500, body: { error: message } };
}

const TIMBER_DELIVERY: ScheduleRow = schedule({
  id: 3,
  title: "Check the timber delivery",
  lane: "build",
  ask: "Read the timber yard's delivery note for the garden room and list anything that has changed.",
  budgetPence: 150,
  rule: "weekdays 07:00",
  lastJobId: "job-timber-delivery",
  paused: false,
  createdAt: daysBefore(6),
  endedAt: null,
});

const FAMILY_WEEK: ScheduleRow = schedule({
  id: 4,
  title: "Plan the family week",
  lane: "research",
  ask: "Look over the family week around half term and flag anything that clashes with the boiler visit.",
  budgetPence: 0,
  rule: "daily 06:30",
  lastJobId: "job-family-week",
  paused: false,
  createdAt: daysBefore(5),
  endedAt: null,
});

const ROOF_TILES: ScheduleRow = schedule({
  id: 5,
  title: "Compare roof tile quotes",
  lane: "research",
  ask: "Compare the three roof tile quotes for the workshop roof and note the delivery dates.",
  budgetPence: 250,
  rule: "every 4h",
  lastJobId: "job-roof-tiles",
  paused: true,
  createdAt: daysBefore(4),
  endedAt: null,
});

const SCAFFOLD_SLOT: ScheduleRow = schedule({
  id: 6,
  title: "Check the scaffold delivery",
  lane: "build",
  ask: "Read the scaffold delivery window and say whether Thursday morning still works.",
  budgetPence: 120,
  rule: "weekdays 08:30",
  lastJobId: null,
  paused: false,
  createdAt: hoursBefore(5),
  endedAt: null,
});

export const openedScheduleTitle = "Check the loft insulation quote";

const LOFT_QUOTE: ScheduleRow = schedule({
  id: 7,
  title: openedScheduleTitle,
  lane: "research",
  ask: "Read the loft insulation quote and list the two parts that are missing from it.",
  budgetPence: 180,
  rule: "daily 17:00",
  lastJobId: "job-loft-quote",
  paused: false,
  createdAt: daysBefore(3),
  endedAt: null,
});

const BATHROOM_TILES: ScheduleRow = schedule({
  id: 8,
  title: "Order the bathroom tiles",
  lane: "build",
  ask: "Check the tile order against the bathroom plan and list anything still to order.",
  budgetPence: 300,
  rule: "weekdays 10:15",
  lastJobId: null,
  paused: false,
  createdAt: daysBefore(2),
  endedAt: null,
});

const GARDEN_SHED: ScheduleRow = schedule({
  id: 9,
  title: "Sort the garden tool shed",
  lane: "build",
  ask: "Plan which garden tools move into the new shed and which ones are no longer needed.",
  budgetPence: 0,
  rule: "every 6h",
  lastJobId: "job-garden-shed",
  paused: false,
  createdAt: daysBefore(1),
  endedAt: null,
});

const WINDOW_QUOTES: ScheduleRow = schedule({
  id: 10,
  title: "Compare the window quotes",
  lane: "research",
  ask: "Compare the three window quotes and mark which one includes fitting and the sill.",
  budgetPence: 450,
  rule: "daily 12:00",
  lastJobId: "job-window-quotes",
  paused: false,
  createdAt: hoursBefore(10),
  endedAt: null,
});

const LONG_SCHEDULE: ScheduleRow = schedule({
  id: 11,
  title: "Check the timber delivery note, the roof tile quotes and the scaffold booking for the garden room",
  lane: "build",
  ask: "Read the timber delivery note for the garden room, compare the roof tile quotes and check the scaffold delivery window for Thursday morning.",
  budgetPence: 280,
  rule: "weekdays 11:30",
  lastJobId: "job-morning-checks",
  paused: false,
  createdAt: daysBefore(2),
  endedAt: null,
});

const OAK_FLOORING: ScheduleRow = schedule({
  id: 1,
  title: "Price the oak flooring",
  lane: "build",
  ask: "Price the oak flooring for the hallway from two local suppliers and compare the delivery dates.",
  budgetPence: 220,
  rule: "weekdays 09:00",
  lastJobId: "job-oak-flooring",
  paused: false,
  createdAt: daysBefore(6),
  endedAt: daysBefore(4),
});

const MONTHLY_RECEIPTS: ScheduleRow = schedule({
  id: 2,
  title: "Sort the receipts for the month",
  lane: "research",
  ask: "Sort the receipts for the month and note which ones are missing.",
  budgetPence: 60,
  rule: "daily 19:30",
  lastJobId: "job-receipts",
  paused: false,
  createdAt: daysBefore(5),
  endedAt: daysBefore(3),
});

const NO_RULES: ModelRulesBody = { set: false, rules: [], errors: [] };

const ONE_FALLBACK_RULE: ModelRulesBody = { set: true, rules: [], errors: [] };

const SEVERAL_RULES: ModelRulesBody = {
  set: true,
  rules: [
    { lane: "research", maxPence: 250, model: "local-model" },
    { lane: "build", maxPence: null, model: "small-model" },
    { lane: "any", maxPence: null, model: "large-model" },
    { lane: "research", maxPence: 50, model: "small-model" },
    { lane: "research", maxPence: 1000, model: "large-model" },
    { lane: "build", maxPence: null, model: "local-model" },
    { lane: "research", maxPence: 400, model: "local-model" },
    { lane: "any", maxPence: null, model: "small-model" },
    { lane: "research", maxPence: null, model: "large-model" },
    { lane: "build", maxPence: null, model: "large-model" },
  ],
  errors: [],
};

const LONG_RULES: ModelRulesBody = {
  set: true,
  rules: [
    {
      lane: "research",
      maxPence: 1250,
      model: "local-model-for-long-timber-delivery-notes-and-roof-quote-comparison",
    },
    {
      lane: "build",
      maxPence: null,
      model: "small-model-for-long-garden-room-plans-and-bathroom-tile-orders",
    },
  ],
  errors: [],
};

const LARGE_LIMIT_RULES: ModelRulesBody = {
  set: true,
  rules: [
    { lane: "research", maxPence: 125000000, model: "large-model" },
    { lane: "build", maxPence: null, model: "small-model" },
  ],
  errors: [],
};

const BROKEN_RULES: ModelRulesBody = {
  set: true,
  rules: [],
  errors: [
    "line 2: research jobs under £2.50 use local-model or small-model is not a rule I understand.",
    "line 5: weekday mornings use local-model is not a rule I understand.",
  ],
};

const COST_CHECKER: WorkerProfile = worker({
  id: "cost-checker",
  role: "Cost checker",
  lane: "research",
  model: "small-model",
  budgetPence: 200,
  timeLimitSeconds: 900,
  mayAskFor: ["more-budget"],
});

const FAMILY_PLANNER: WorkerProfile = worker({
  id: "family-planner",
  role: "Family week planner",
  lane: "research",
  model: null,
  budgetPence: 100,
  timeLimitSeconds: 600,
  mayAskFor: ["a-decision"],
});

const QUOTE_READER: WorkerProfile = worker({
  id: "quote-reader",
  role: "Quote reader",
  lane: "research",
  model: "local-model",
  budgetPence: 150,
  timeLimitSeconds: 1200,
});

const TIMBER_ESTIMATOR: WorkerProfile = worker({
  id: "timber-estimator",
  role: "Timber estimator",
  lane: "build",
  model: "small-model",
  budgetPence: 350,
  timeLimitSeconds: 1800,
  mayAskFor: ["more-budget"],
});

const SITE_NOTE_TAKER: WorkerProfile = worker({
  id: "site-note-taker",
  role: "Site note taker",
  lane: "build",
  model: "local-model",
  budgetPence: 250,
  timeLimitSeconds: 900,
});

const BOILER_CHECKER: WorkerProfile = worker({
  id: "boiler-checker",
  role: "Boiler service checker",
  lane: "research",
  model: null,
  budgetPence: 80,
  timeLimitSeconds: 900,
  mayAskFor: ["more-time"],
});

const DELIVERY_READER: WorkerProfile = worker({
  id: "delivery-reader",
  role: "Delivery note reader",
  lane: "research",
  model: "local-model",
  budgetPence: 120,
  timeLimitSeconds: 600,
});

const PLASTERBOARD_ESTIMATOR: WorkerProfile = worker({
  id: "plasterboard-estimator",
  role: "Plasterboard estimator",
  lane: "build",
  model: "small-model",
  budgetPence: 400,
  timeLimitSeconds: 1200,
});

const DRIVEWAY_CHECKER: WorkerProfile = worker({
  id: "driveway-checker",
  role: "Driveway quote checker",
  lane: "build",
  model: "local-model",
  budgetPence: 320,
  timeLimitSeconds: 1500,
});

const LONG_ROLE_PLANNER: WorkerProfile = worker({
  id: "long-role-planner",
  role: "Hallway, stairs, landing paint planner",
  lane: "research",
  model: "local-model-for-long-hallway-and-staircase-redecoration-plans",
  budgetPence: 250,
  timeLimitSeconds: 1500,
});

const LONG_ROLE_ESTIMATOR: WorkerProfile = worker({
  id: "long-role-estimator",
  role: "Garden room timber frame quote estimator",
  lane: "build",
  model: "small-model-for-long-garden-room-timber-frame-quotes-and-delivery-dates",
  budgetPence: 450,
  timeLimitSeconds: 1800,
});

/** The valid made-up form the add sheet shows when the Record machine refuses it. */
export const addForm = {
  title: "Check the tile delivery",
  lane: "research",
  ask: "Check the tile delivery note for the garden room and list anything that has changed.",
  budget: "1.50",
  rule: "weekdays 07:00",
};

/** The made-up form with empty and wrong fields that the add sheet lets the person fix. */
export const invalidForm = {
  title: "",
  lane: "research",
  ask: "",
  budget: "60",
  rule: "sometimes",
};

export const states: GalleryState[] = [
  {
    surface: "Schedules",
    state: "Loading",
    note: "The schedules section while its list is on its way.",
    replies: {
      "GET /api/schedules": { wait: true },
    },
  },
  {
    surface: "Schedules",
    state: "None",
    note: "No schedules yet, with the add button ready.",
    replies: {
      "GET /api/schedules": schedulesReply([]),
    },
  },
  {
    surface: "Schedules",
    state: "One",
    note: "One active schedule for the morning timber delivery.",
    replies: {
      "GET /api/schedules": schedulesReply([TIMBER_DELIVERY]),
    },
  },
  {
    surface: "Schedules",
    state: "A schedule, opened",
    note: "One active schedule opened in its sheet, with its rule, next start, Pause and End schedule.",
    replies: {
      "GET /api/schedules": schedulesReply([LOFT_QUOTE]),
    },
  },
  {
    surface: "Schedules",
    state: "Several",
    lead: true,
    note: "Eight active schedules, one paused, and two ended kept apart.",
    replies: {
      "GET /api/schedules": schedulesReply([
        TIMBER_DELIVERY,
        FAMILY_WEEK,
        ROOF_TILES,
        SCAFFOLD_SLOT,
        LOFT_QUOTE,
        BATHROOM_TILES,
        GARDEN_SHED,
        WINDOW_QUOTES,
        OAK_FLOORING,
        MONTHLY_RECEIPTS,
      ]),
    },
  },
  {
    surface: "Schedules",
    state: "No active schedules",
    note: "Two ended schedules and none active, with a quiet row that says so.",
    replies: {
      "GET /api/schedules": schedulesReply([OAK_FLOORING, MONTHLY_RECEIPTS]),
    },
  },
  {
    surface: "Schedules",
    state: "Long titles",
    note: "A long schedule title and ask wrap to two lines on a phone.",
    replies: {
      "GET /api/schedules": schedulesReply([LONG_SCHEDULE]),
    },
  },
  {
    surface: "Schedules",
    state: "Ready to add",
    note: "The add sheet open with a valid schedule filled in and ready to send.",
    replies: {
      "GET /api/schedules": schedulesReply([FAMILY_WEEK]),
    },
  },
  {
    surface: "Schedules",
    state: "Save refused",
    note: "The add sheet with a valid new schedule that the Record machine refuses, with its reason.",
    replies: {
      "GET /api/schedules": schedulesReply([TIMBER_DELIVERY]),
      "POST /api/schedules": {
        status: 400,
        body: { error: "The schedule could not be saved." },
      },
    },
  },
  {
    surface: "Schedules",
    state: "Saving a schedule",
    note: "The add sheet waiting for the Record machine to save the new schedule.",
    replies: {
      "GET /api/schedules": schedulesReply([TIMBER_DELIVERY]),
      "POST /api/schedules": { wait: true },
    },
  },
  {
    surface: "Schedules",
    state: "Form problems",
    note: "The add sheet with empty or wrong fields and the reasons shown under them.",
    replies: {
      "GET /api/schedules": schedulesReply([ROOF_TILES]),
    },
  },
  {
    surface: "Schedules",
    state: "Add sheet offline",
    note: "The add sheet open when the connection drops, with Add schedule disabled.",
    replies: {
      "GET /api/schedules": schedulesReply([SCAFFOLD_SLOT]),
      "POST /api/schedules": { fail: true },
    },
  },
  {
    surface: "Schedules",
    state: "Error",
    note: "The schedules list could not be loaded from the Record machine.",
    replies: {
      "GET /api/schedules": errorReply("The schedules could not be loaded."),
    },
  },
  {
    surface: "Schedules",
    state: "Offline",
    note: "The schedules section with no connection.",
    replies: {
      "GET /api/schedules": { fail: true },
    },
  },
  {
    surface: "Model rules",
    state: "Loading",
    note: "The model rules section while its rules are on their way.",
    replies: {
      "GET /api/rules": { wait: true },
    },
  },
  {
    surface: "Model rules",
    state: "None",
    note: "No rules file is set, so each job uses the first allowed model.",
    replies: {
      "GET /api/rules": rulesReply(NO_RULES),
    },
  },
  {
    surface: "Model rules",
    state: "One",
    note: "The rules file is set with no rules, so only the fallback line shows.",
    replies: {
      "GET /api/rules": rulesReply(ONE_FALLBACK_RULE),
    },
  },
  {
    surface: "Model rules",
    state: "Several",
    lead: true,
    note: "Ten rules for research, build and any job, with the fallback line.",
    replies: {
      "GET /api/rules": rulesReply(SEVERAL_RULES),
    },
  },
  {
    surface: "Model rules",
    state: "Long rule lines",
    note: "Two rules with long model names wrap to two lines on a phone.",
    replies: {
      "GET /api/rules": rulesReply(LONG_RULES),
    },
  },
  {
    surface: "Model rules",
    state: "Large limit",
    note: "A research rule with a very large spending limit in pounds.",
    replies: {
      "GET /api/rules": rulesReply(LARGE_LIMIT_RULES),
    },
  },
  {
    surface: "Model rules",
    state: "Rules refused",
    note: "The rules file has lines that are not rules, so none are used and the reasons are shown.",
    replies: {
      "GET /api/rules": rulesReply(BROKEN_RULES),
    },
  },
  {
    surface: "Model rules",
    state: "Error",
    note: "The model rules could not be loaded from the Record machine.",
    replies: {
      "GET /api/rules": errorReply("The model rules could not be loaded."),
    },
  },
  {
    surface: "Model rules",
    state: "Offline",
    note: "The model rules section with no connection.",
    replies: {
      "GET /api/rules": { fail: true },
    },
  },
  {
    surface: "Workers",
    state: "Loading",
    note: "The workers section while its profiles are on their way.",
    replies: {
      "GET /api/workers": { wait: true },
    },
  },
  {
    surface: "Workers",
    state: "None",
    note: "No workers set up on the Record machine yet.",
    replies: {
      "GET /api/workers": workersReply([]),
    },
  },
  {
    surface: "Workers",
    state: "One",
    note: "One worker for checking costs on research jobs.",
    replies: {
      "GET /api/workers": workersReply([COST_CHECKER]),
    },
  },
  {
    surface: "Workers",
    state: "Several",
    lead: true,
    note: "Nine workers across research and build, with different models and limits.",
    replies: {
      "GET /api/workers": workersReply([
        COST_CHECKER,
        FAMILY_PLANNER,
        QUOTE_READER,
        BOILER_CHECKER,
        DELIVERY_READER,
        TIMBER_ESTIMATOR,
        SITE_NOTE_TAKER,
        PLASTERBOARD_ESTIMATOR,
        DRIVEWAY_CHECKER,
      ]),
    },
  },
  {
    surface: "Workers",
    state: "Some profiles refused",
    note: "Two workers still load while one profile file is refused, with its reason shown above them.",
    replies: {
      "GET /api/workers": workersReply(
        [COST_CHECKER, TIMBER_ESTIMATOR],
        ["bathroom-tile-estimator.json: role must be 1 to 40 characters on one line"],
      ),
    },
  },
  {
    surface: "Workers",
    state: "Long titles",
    note: "Long worker roles and model names wrap to two lines on a phone.",
    replies: {
      "GET /api/workers": workersReply([LONG_ROLE_PLANNER, LONG_ROLE_ESTIMATOR]),
    },
  },
  {
    surface: "Workers",
    state: "Profile refused",
    note: "A worker profile file could not be read, so none are used and the reason is shown.",
    replies: {
      "GET /api/workers": workersReply([], ["half-term-plan.json: not valid JSON"]),
    },
  },
  {
    surface: "Workers",
    state: "Error",
    note: "The workers could not be loaded from the Record machine.",
    replies: {
      "GET /api/workers": errorReply("The workers could not be loaded."),
    },
  },
  {
    surface: "Workers",
    state: "Offline",
    note: "The workers section with no connection.",
    replies: {
      "GET /api/workers": { fail: true },
    },
  },
];
