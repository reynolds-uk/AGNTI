// Today in every state, with made-up jobs, approvals, promises and briefs near the 20th of December 2026.
import type { FirstDayFacts } from "../first-day-model.ts";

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
  firstDayFacts?: FirstDayFacts;
  replies: Record<string, Reply>;
}

type Lane = "research" | "build";
type JobStatus = "queued" | "running" | "needs-you" | "passed" | "failed" | "stopping" | "stopped";

interface JobRow {
  id: string;
  title: string;
  lane: Lane;
  status: JobStatus;
  spentPence: number;
  budgetPence: number;
  model: string | null;
  lastStep: string | null;
  verdict: string | null;
  createdAt: string;
  startedAt: string | null;
  endedAt: string | null;
}

interface Approval {
  id: string;
  jobId: string;
  jobTitle: string;
  amountPence: number;
  reason: string;
  createdAt: string;
  expiresAt: string;
}

interface TodayApproval {
  id: string;
  jobTitle: string;
  amountPence: number;
  expiresAt: string;
}

interface TodayJob {
  id: string;
  title: string;
}

interface TodayFailedJob {
  id: string;
  title: string;
  endedAt: string;
}

interface TodayStuckJob {
  id: string;
  title: string;
  minutes: number;
}

interface TodayCommitment {
  id: number;
  text: string;
  due: string | null;
}

interface TodayBody {
  approvals: TodayApproval[];
  needsYou: TodayJob[];
  failed: TodayFailedJob[];
  running: TodayJob[];
  stuck: TodayStuckJob[];
  commitments: TodayCommitment[];
}

interface BriefSection {
  title: string;
  lines: string[];
}

interface Brief {
  headline: string;
  sections: BriefSection[];
  madeAt: string;
}

interface PackSummary {
  name: string;
  files: number;
  items: number;
  lastImported: string;
}

interface ActivityEvent {
  at: string;
  kind: "added" | "imported" | "job-finished" | "job-stopped" | "approval-asked" | "backup";
  title: string;
  project: string | null;
  opens: string | null;
}

export const LOADED_AT = new Date("2026-12-26T08:00:00.000Z");
const NOW_MS = LOADED_AT.getTime();
const HOUR_MS = 60 * 60_000;
const DAY_MS = 24 * HOUR_MS;

function hoursFromNow(hours: number): string {
  return new Date(NOW_MS + hours * HOUR_MS).toISOString();
}

function minutesAgo(minutes: number): string {
  return new Date(NOW_MS - minutes * 60_000).toISOString();
}

function daysAgo(days: number): string {
  return new Date(NOW_MS - days * DAY_MS).toISOString();
}

/** A local calendar date, as the Today model reads promises. */
function dateFromToday(days: number): string {
  const date = new Date(
    LOADED_AT.getFullYear(),
    LOADED_AT.getMonth(),
    LOADED_AT.getDate() + days,
  );
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function todayReply(body: TodayBody): Reply {
  return { status: 200, body };
}

function briefReply(brief: Brief): Reply {
  return { status: 200, body: brief };
}

function approvalsReply(approvals: Approval[]): Reply {
  return { status: 200, body: { approvals } };
}

function jobsReply(jobs: JobRow[]): Reply {
  return { status: 200, body: { jobs } };
}

function packsReply(packs: PackSummary[]): Reply {
  return { status: 200, body: { packs } };
}

function activityReply(events: ActivityEvent[]): Reply {
  return { status: 200, body: { events } };
}

function errorReply(message: string): Reply {
  return { status: 500, body: { error: message } };
}

function job(value: JobRow): JobRow {
  return value;
}

function approval(value: Approval): Approval {
  return value;
}

function todayApprovals(approvals: Approval[]): TodayApproval[] {
  return approvals.map((entry) => ({
    id: entry.id,
    jobTitle: entry.jobTitle,
    amountPence: entry.amountPence,
    expiresAt: entry.expiresAt,
  }));
}

function todayJobs(jobs: JobRow[]): TodayJob[] {
  return jobs.map((entry) => ({ id: entry.id, title: entry.title }));
}

function todayFailed(jobs: JobRow[]): TodayFailedJob[] {
  return jobs
    .filter((entry) => entry.status === "failed" && entry.endedAt !== null)
    .map((entry) => ({
      id: entry.id,
      title: entry.title,
      endedAt: entry.endedAt as string,
    }));
}

const EMPTY_TODAY: TodayBody = {
  approvals: [],
  needsYou: [],
  failed: [],
  running: [],
  stuck: [],
  commitments: [],
};

const EMPTY_BRIEF: Brief = {
  headline: "Nothing needs you this morning.",
  sections: [],
  madeAt: LOADED_AT.toISOString(),
};

const QUIET_PROMISE: TodayCommitment = {
  id: 12,
  text: "Send the signed quote to the customer on Mill Lane",
  due: dateFromToday(0),
};

const QUIET_BRIEF: Brief = {
  headline: "One thing needs you today.",
  sections: [
    {
      title: "Due today",
      lines: ["Send the signed quote to the customer on Mill Lane."],
    },
  ],
  madeAt: LOADED_AT.toISOString(),
};

const TWO_FACTORY_BRIEF: Brief = {
  ...QUIET_BRIEF,
  headline: "Two things need you today.",
};

const DONE_PROMISE: TodayCommitment = {
  id: 611,
  text: "Send the signed quote to the customer on Mill Lane",
  due: dateFromToday(0),
};

const DONE_ACTION_ITEM = {
  id: 9001,
  kind: "fact",
  text: "Marked done: Send the signed quote to the customer on Mill Lane",
  origin: "said",
  passage: null,
  importedAt: new Date(NOW_MS).toISOString(),
  retractedAt: null,
  source: { title: "Today", locator: "promise:611:done", kind: "conversation" },
};

const DONE_ACTION_REPLY: Reply = {
  status: 201,
  body: {
    item: DONE_ACTION_ITEM,
    undoUntil: new Date(NOW_MS + 300_000).toISOString(),
  },
};

const DONE_ACTIVITY_EVENTS: ActivityEvent[] = [
  {
    at: new Date(NOW_MS).toISOString(),
    kind: "added",
    title: "Marked done: Send the signed quote to the customer on Mill Lane",
    project: null,
    opens: null,
  },
];

const ONLY_PROMISES_COMMITMENTS: TodayCommitment[] = [
  {
    id: 601,
    text: "Pay the deposit for the bathroom tiles",
    due: dateFromToday(-2),
  },
  {
    id: 602,
    text: "Send the revised quote to the customer",
    due: dateFromToday(0),
  },
];

const ONLY_PROMISES_TODAY: TodayBody = {
  approvals: [],
  needsYou: [],
  failed: [],
  running: [],
  stuck: [],
  commitments: ONLY_PROMISES_COMMITMENTS,
};

const ONLY_PROMISES_BRIEF: Brief = {
  headline: "Two promises need you today.",
  sections: [
    {
      title: "Overdue",
      lines: ["Pay the deposit for the bathroom tiles."],
    },
    {
      title: "Due today",
      lines: ["Send the revised quote to the customer."],
    },
  ],
  madeAt: LOADED_AT.toISOString(),
};

const QUIET_PACKS: PackSummary[] = [
  {
    name: "Building quotes",
    files: 3,
    items: 14,
    lastImported: daysAgo(2),
  },
];

const ONE_STEP_PACKS: PackSummary[] = [
  {
    name: "Building quotes",
    files: 3,
    items: 14,
    lastImported: daysAgo(1),
  },
];

const BUSY_NEEDS_YOU: JobRow[] = [
  job({
    id: "job-bathroom-tiles",
    title: "Order the bathroom tiles",
    lane: "build",
    status: "needs-you",
    spentPence: 0,
    budgetPence: 6400,
    model: "small model",
    lastStep: "Waiting for your yes to pay the tile shop",
    verdict: null,
    createdAt: minutesAgo(85),
    startedAt: minutesAgo(80),
    endedAt: null,
  }),
  job({
    id: "job-garden-room-frame",
    title: "Price the timber frame and roof panels for the garden room",
    lane: "build",
    status: "needs-you",
    spentPence: 65,
    budgetPence: 4200,
    model: "small model",
    lastStep: "Waiting for your yes to pay the timber yard",
    verdict: null,
    createdAt: minutesAgo(62),
    startedAt: minutesAgo(60),
    endedAt: null,
  }),
  job({
    id: "job-scaffold-slot",
    title: "Book the scaffold delivery slot",
    lane: "research",
    status: "needs-you",
    spentPence: 120,
    budgetPence: 2000,
    model: "local model",
    lastStep: "Waiting for your yes to pay the hire firm",
    verdict: null,
    createdAt: minutesAgo(46),
    startedAt: minutesAgo(44),
    endedAt: null,
  }),
];

const BUSY_APPROVALS: Approval[] = [
  approval({
    id: "approval-bathroom-tiles",
    jobId: "job-bathroom-tiles",
    jobTitle: "Order the bathroom tiles",
    amountPence: 6400,
    reason: "The tile shop will hold the order until the deposit is paid.",
    createdAt: minutesAgo(12),
    expiresAt: hoursFromNow(1),
  }),
  approval({
    id: "approval-timber-frame",
    jobId: "job-garden-room-frame",
    jobTitle: "Price the timber frame and roof panels for the garden room",
    amountPence: 4200,
    reason: "The timber yard will only release the cut list once the order is paid.",
    createdAt: minutesAgo(28),
    expiresAt: hoursFromNow(3),
  }),
  approval({
    id: "approval-scaffold-slot",
    jobId: "job-scaffold-slot",
    jobTitle: "Book the scaffold delivery slot",
    amountPence: 1800,
    reason: "The hire firm needs a deposit to keep the morning slot.",
    createdAt: minutesAgo(41),
    expiresAt: hoursFromNow(5),
  }),
];

const BUSY_RUNNING: JobRow[] = [
  job({
    id: "job-damp-report",
    title: "Summarise the damp survey report",
    lane: "research",
    status: "running",
    spentPence: 240,
    budgetPence: 600,
    model: "local model",
    lastStep: "Reading the survey notes",
    verdict: null,
    createdAt: minutesAgo(130),
    startedAt: minutesAgo(125),
    endedAt: null,
  }),
  job({
    id: "job-kitchen-units",
    title: "Check the measurements for the kitchen units",
    lane: "build",
    status: "running",
    spentPence: 380,
    budgetPence: 900,
    model: "small model",
    lastStep: "Checking the wall lengths against the plan",
    verdict: null,
    createdAt: minutesAgo(110),
    startedAt: minutesAgo(105),
    endedAt: null,
  }),
];

const BUSY_STUCK: TodayStuckJob[] = [
  { id: "job-damp-report", title: "Summarise the damp survey report", minutes: 125 },
  { id: "job-kitchen-units", title: "Check the measurements for the kitchen units", minutes: 105 },
];

const BUSY_FINISHED: JobRow[] = [
  job({
    id: "job-oak-flooring",
    title: "Price the oak flooring for the hallway",
    lane: "research",
    status: "passed",
    spentPence: 150,
    budgetPence: 400,
    model: "local model",
    lastStep: null,
    verdict: "Three quotes compared; the best is £31 per square metre.",
    createdAt: minutesAgo(240),
    startedAt: minutesAgo(235),
    endedAt: minutesAgo(190),
  }),
  job({
    id: "job-window-reply",
    title: "Draft a reply to the window supplier",
    lane: "research",
    status: "failed",
    spentPence: 95,
    budgetPence: 300,
    model: "small model",
    lastStep: null,
    verdict: "The quote is missing a delivery date.",
    createdAt: minutesAgo(180),
    startedAt: minutesAgo(175),
    endedAt: minutesAgo(160),
  }),
];

const BUSY_COMMITMENTS: TodayCommitment[] = [
  {
    id: 501,
    text: "Pay the deposit for the bathroom tiles",
    due: dateFromToday(-1),
  },
  {
    id: 502,
    text: "Send the revised quote to the customer",
    due: dateFromToday(0),
  },
  {
    id: 503,
    text: "Book the surveyor for the garden room",
    due: dateFromToday(1),
  },
  {
    id: 504,
    text: "Order the replacement hinges for the kitchen cupboards",
    due: dateFromToday(1),
  },
  {
    id: 505,
    text: "Ring the timber yard about the delivery slot",
    due: null,
  },
];

const BUSY_TODAY: TodayBody = {
  approvals: todayApprovals(BUSY_APPROVALS),
  needsYou: todayJobs(BUSY_NEEDS_YOU),
  failed: todayFailed(BUSY_FINISHED),
  running: [],
  stuck: BUSY_STUCK,
  commitments: BUSY_COMMITMENTS,
};

const BUSY_BRIEF: Brief = {
  headline: "Three things are waiting for your yes today.",
  sections: [
    {
      title: "Needs your yes",
      lines: [
        "Order the bathroom tiles, £64.00",
        "Price the timber frame and roof panels for the garden room, £42.00",
        "Book the scaffold delivery slot, £18.00",
      ],
    },
  ],
  madeAt: LOADED_AT.toISOString(),
};

const BUSY_PACKS: PackSummary[] = [
  {
    name: "Building quotes",
    files: 3,
    items: 14,
    lastImported: daysAgo(2),
  },
  {
    name: "Family week",
    files: 4,
    items: 22,
    lastImported: daysAgo(5),
  },
];

const BACK_AFTER_TWO_DAYS_EVENTS: ActivityEvent[] = [
  {
    at: minutesAgo(30),
    kind: "imported",
    title: "Building quotes pack",
    project: null,
    opens: "/projects",
  },
  {
    at: minutesAgo(95),
    kind: "job-finished",
    title: "Price the oak flooring for the hallway",
    project: "Quotes",
    opens: "/work",
  },
  {
    at: minutesAgo(140),
    kind: "added",
    title: "The timber yard delivers on Thursday",
    project: "Garden room",
    opens: "/projects",
  },
  {
    at: daysAgo(1),
    kind: "approval-asked",
    title: "Order the bathroom tiles",
    project: "Bathroom",
    opens: "/work?filter=needs-you",
  },
  {
    at: daysAgo(1),
    kind: "job-stopped",
    title: "Draft a reply to the window supplier",
    project: "Quotes",
    opens: "/work",
  },
  {
    at: daysAgo(2),
    kind: "added",
    title: "Book the surveyor for Monday",
    project: "Garden room",
    opens: "/projects",
  },
  {
    at: daysAgo(2),
    kind: "imported",
    title: "Family week pack",
    project: null,
    opens: "/projects",
  },
  {
    at: daysAgo(2),
    kind: "backup",
    title: "A backup was made",
    project: null,
    opens: "/system",
  },
];

const WAITING_JOB: JobRow = job({
  id: "job-front-door",
  title: "Paint the front door and replace the letterbox",
  lane: "build",
  status: "needs-you",
  spentPence: 40,
  budgetPence: 7500,
  model: "small model",
  lastStep: "Waiting for your yes to pay the painter",
  verdict: null,
  createdAt: minutesAgo(50),
  startedAt: minutesAgo(48),
  endedAt: null,
});

const WAITING_APPROVAL: Approval = approval({
  id: "approval-front-door",
  jobId: "job-front-door",
  jobTitle: "Paint the front door and replace the letterbox",
  amountPence: 12500,
  reason: "The painter needs the deposit before booking the two mornings.",
  createdAt: minutesAgo(15),
  expiresAt: hoursFromNow(2),
});

const WAITING_TODAY: TodayBody = {
  approvals: todayApprovals([WAITING_APPROVAL]),
  needsYou: todayJobs([WAITING_JOB]),
  failed: [],
  running: [],
  stuck: [],
  commitments: [],
};

const WAITING_BRIEF: Brief = {
  headline: "One thing needs your yes today.",
  sections: [
    {
      title: "Needs your yes",
      lines: ["Paint the front door and replace the letterbox, £125.00"],
    },
  ],
  madeAt: LOADED_AT.toISOString(),
};

const BRIEF_FAILED_REASON = "The brief could not be loaded.";

const LONG_TITLE_JOB: JobRow = job({
  id: "job-bathroom-wall-tiles",
  title: "Order the handmade glazed wall tiles and matching skirting tiles for the family bathroom refit",
  lane: "build",
  status: "needs-you",
  spentPence: 85,
  budgetPence: 8400,
  model: "small model",
  lastStep: "Waiting for your yes to pay the tile shop",
  verdict: null,
  createdAt: minutesAgo(72),
  startedAt: minutesAgo(70),
  endedAt: null,
});

const LONG_TITLE_APPROVAL: Approval = approval({
  id: "approval-bathroom-wall-tiles",
  jobId: "job-bathroom-wall-tiles",
  jobTitle: "Order the handmade glazed wall tiles and matching skirting tiles for the family bathroom refit",
  amountPence: 4800,
  reason: "The tile shop will hold the handmade order once the deposit is paid.",
  createdAt: minutesAgo(20),
  expiresAt: hoursFromNow(3),
});

const LONG_TITLE_STUCK_JOB: JobRow = job({
  id: "job-timber-delivery",
  title: "Compare the delivery dates and fitting costs for the timber frame and roof panels",
  lane: "research",
  status: "running",
  spentPence: 120,
  budgetPence: 500,
  model: "local model",
  lastStep: "Reading the last supplier quote",
  verdict: null,
  createdAt: minutesAgo(150),
  startedAt: minutesAgo(145),
  endedAt: null,
});

const LONG_TITLE_PROMISE: TodayCommitment = {
  id: 701,
  text: "Send the signed drawing and updated delivery date to the joinery workshop before the Christmas break",
  due: dateFromToday(0),
};

const LONG_TITLES_TODAY: TodayBody = {
  approvals: todayApprovals([LONG_TITLE_APPROVAL]),
  needsYou: todayJobs([LONG_TITLE_JOB]),
  failed: [],
  running: [],
  stuck: [{
    id: "job-timber-delivery",
    title: "Compare the delivery dates and fitting costs for the timber frame and roof panels",
    minutes: 145,
  }],
  commitments: [LONG_TITLE_PROMISE],
};

const LONG_TITLES_BRIEF: Brief = {
  headline: "Two things need you today.",
  sections: [
    {
      title: "Needs your yes",
      lines: ["Order the handmade glazed wall tiles and matching skirting tiles for the family bathroom refit, £48.00"],
    },
  ],
  madeAt: LOADED_AT.toISOString(),
};

const LARGE_AMOUNT_JOB: JobRow = job({
  id: "job-chimney-stack",
  title: "Repoint the chimney stack and replace the lead flashing",
  lane: "build",
  status: "needs-you",
  spentPence: 1450,
  budgetPence: 125000000,
  model: "small model",
  lastStep: "Waiting for your yes to pay the roofing firm",
  verdict: null,
  createdAt: minutesAgo(60),
  startedAt: minutesAgo(58),
  endedAt: null,
});

const LARGE_AMOUNT_APPROVAL: Approval = approval({
  id: "approval-chimney-stack",
  jobId: "job-chimney-stack",
  jobTitle: "Repoint the chimney stack and replace the lead flashing",
  amountPence: 125000000,
  reason: "The roofing firm asks for the full amount up front for the scaffold and materials.",
  createdAt: minutesAgo(20),
  expiresAt: hoursFromNow(4),
});

const LARGE_NUMBER_STUCK_JOB: JobRow = job({
  id: "job-terrace-survey",
  title: "Review the structural survey for the whole terrace",
  lane: "research",
  status: "running",
  spentPence: 520,
  budgetPence: 900,
  model: "local model",
  lastStep: "Checking the last page of the survey",
  verdict: null,
  createdAt: minutesAgo(12360),
  startedAt: minutesAgo(12345),
  endedAt: null,
});

const LARGE_AMOUNTS_TODAY: TodayBody = {
  approvals: todayApprovals([LARGE_AMOUNT_APPROVAL]),
  needsYou: todayJobs([LARGE_AMOUNT_JOB]),
  failed: [],
  running: [],
  stuck: [{
    id: "job-terrace-survey",
    title: "Review the structural survey for the whole terrace",
    minutes: 12345,
  }],
  commitments: [],
};

const LARGE_AMOUNTS_BRIEF: Brief = {
  headline: "Two things need you today.",
  sections: [
    {
      title: "Needs your yes",
      lines: ["Repoint the chimney stack and replace the lead flashing, £1250000.00"],
    },
  ],
  madeAt: LOADED_AT.toISOString(),
};

const SERVER_ERROR = "The Record machine did not answer.";

const FACTORY_OFF: Reply = { status: 200, body: { on: false } };
const FACTORY_NEEDS_YOU: Reply = {
  status: 200,
  body: {
    on: true,
    status: {
      updatedAt: "2026-12-26T07:58:00.000Z",
      loop: "running",
      today: { passed: 4, failed: 1 },
      tasks: [],
      needsYou: [
        { task: "T53-01", reason: "failed-every-try", at: "2026-12-26T07:40:00.000Z" },
        { task: "T53-02", reason: "held", at: "2026-12-26T07:45:00.000Z" },
        { task: "T53-03", reason: "stopped-by-the-time-limit", at: "2026-12-26T07:50:00.000Z" },
      ],
    },
  },
};

const FACTORY_LIST_TWO: Reply = {
  status: 200,
  body: {
    factories: [
      {
        name: "cloud-runner",
        on: true,
        loop: "running",
        updatedAt: "2026-12-26T07:58:00.000Z",
        running: 2,
        waiting: 0,
        needsYou: 0,
      },
      {
        name: "desk-two",
        on: true,
        loop: "running",
        updatedAt: "2026-12-26T07:58:00.000Z",
        running: 0,
        waiting: 0,
        needsYou: 1,
      },
    ],
    more: 0,
    problem: null,
  },
};

export const states: GalleryState[] = [
  {
    surface: "Today",
    state: "Loading",
    note: "The Today screen while its lists and brief are on their way.",
    replies: {
      "GET /api/today": { wait: true },
      "GET /api/brief": { wait: true },
      "GET /api/approvals": { wait: true },
      "GET /api/jobs?filter=running": { wait: true },
      "GET /api/jobs?filter=needs-you": { wait: true },
      "GET /api/jobs?filter=finished": { wait: true },
      "GET /api/activity": { wait: true },
      "GET /api/packs": { wait: true },
      "GET /api/factory": { wait: true },
    },
  },
  {
    surface: "Today",
    state: "First day, nothing done",
    note: "A brand-new record with none of the three steps done, so Start here shows no step done.",
    replies: {
      "GET /api/today": todayReply(EMPTY_TODAY),
      "GET /api/brief": briefReply(EMPTY_BRIEF),
      "GET /api/approvals": approvalsReply([]),
      "GET /api/jobs?filter=running": jobsReply([]),
      "GET /api/jobs?filter=needs-you": jobsReply([]),
      "GET /api/jobs?filter=finished": jobsReply([]),
      "GET /api/activity": activityReply([]),
      "GET /api/packs": packsReply([]),
      "GET /api/factory": FACTORY_OFF,
    },
  },
  {
    surface: "Today",
    state: "First day, one step done",
    note: "A new record with the sample project loaded, so Start here shows one of three steps done.",
    replies: {
      "GET /api/today": todayReply(EMPTY_TODAY),
      "GET /api/brief": briefReply(EMPTY_BRIEF),
      "GET /api/approvals": approvalsReply([]),
      "GET /api/jobs?filter=running": jobsReply([]),
      "GET /api/jobs?filter=needs-you": jobsReply([]),
      "GET /api/jobs?filter=finished": jobsReply([]),
      "GET /api/activity": activityReply([]),
      "GET /api/packs": packsReply(ONE_STEP_PACKS),
      "GET /api/factory": FACTORY_OFF,
    },
  },
  {
    surface: "Today",
    state: "First day, all done",
    firstDayFacts: { hasNotes: true, hasPacks: true, hasQuestions: true },
    note: "A new record with all three steps done, so the welcome is replaced by one calm line.",
    replies: {
      "GET /api/today": todayReply(EMPTY_TODAY),
      "GET /api/brief": briefReply(EMPTY_BRIEF),
      "GET /api/approvals": approvalsReply([]),
      "GET /api/jobs?filter=running": jobsReply([]),
      "GET /api/jobs?filter=needs-you": jobsReply([]),
      "GET /api/jobs?filter=finished": jobsReply([]),
      "GET /api/activity": activityReply([]),
      "GET /api/packs": packsReply(BUSY_PACKS),
      "GET /api/factory": FACTORY_OFF,
    },
  },
  {
    surface: "Today",
    state: "Nothing needs you",
    note: "No approvals, jobs or promises need you, with the sample project loaded.",
    replies: {
      "GET /api/today": todayReply(EMPTY_TODAY),
      "GET /api/brief": briefReply(EMPTY_BRIEF),
      "GET /api/approvals": approvalsReply([]),
      "GET /api/jobs?filter=running": jobsReply([]),
      "GET /api/jobs?filter=needs-you": jobsReply([]),
      "GET /api/jobs?filter=finished": jobsReply([]),
      "GET /api/activity": activityReply([]),
      "GET /api/packs": packsReply(QUIET_PACKS),
      "GET /api/factory": FACTORY_OFF,
    },
  },
  {
    surface: "Today",
    state: "Quiet day",
    note: "One promise due today with the sample project loaded.",
    replies: {
      "GET /api/today": todayReply({
        ...EMPTY_TODAY,
        commitments: [QUIET_PROMISE],
      }),
      "GET /api/brief": briefReply(QUIET_BRIEF),
      "GET /api/approvals": approvalsReply([]),
      "GET /api/jobs?filter=running": jobsReply([]),
      "GET /api/jobs?filter=needs-you": jobsReply([]),
      "GET /api/jobs?filter=finished": jobsReply([]),
      "GET /api/activity": activityReply([]),
      "GET /api/packs": packsReply(QUIET_PACKS),
      "GET /api/factory": FACTORY_OFF,
    },
  },
  {
    surface: "Today",
    state: "Waiting for your yes",
    note: "One approval is waiting for your yes, with nothing stuck and no promises due.",
    replies: {
      "GET /api/today": todayReply(WAITING_TODAY),
      "GET /api/brief": briefReply(WAITING_BRIEF),
      "GET /api/approvals": approvalsReply([WAITING_APPROVAL]),
      "GET /api/jobs?filter=running": jobsReply([]),
      "GET /api/jobs?filter=needs-you": jobsReply([WAITING_JOB]),
      "GET /api/jobs?filter=finished": jobsReply([]),
      "GET /api/activity": activityReply([]),
      "GET /api/packs": packsReply(QUIET_PACKS),
      "GET /api/factory": FACTORY_OFF,
    },
  },
  {
    surface: "Today",
    state: "The factory needs you",
    note: "Three factory tasks need you, shown in a Factory group on Today.",
    replies: {
      "GET /api/today": todayReply({
        ...EMPTY_TODAY,
        commitments: [QUIET_PROMISE],
      }),
      "GET /api/brief": briefReply(QUIET_BRIEF),
      "GET /api/approvals": approvalsReply([]),
      "GET /api/jobs?filter=running": jobsReply([]),
      "GET /api/jobs?filter=needs-you": jobsReply([]),
      "GET /api/jobs?filter=finished": jobsReply([]),
      "GET /api/activity": activityReply([]),
      "GET /api/packs": packsReply(QUIET_PACKS),
      "GET /api/factory": FACTORY_NEEDS_YOU,
    },
  },
  {
    surface: "Today",
    state: "Just marked one done",
    note: "A promise has just been marked done, so it has left Due and Undo is showing.",
    replies: {
      "GET /api/today": todayReply({
        ...EMPTY_TODAY,
        commitments: [DONE_PROMISE],
      }),
      "GET /api/brief": briefReply(EMPTY_BRIEF),
      "GET /api/approvals": approvalsReply([]),
      "GET /api/jobs?filter=running": jobsReply([]),
      "GET /api/jobs?filter=needs-you": jobsReply([]),
      "GET /api/jobs?filter=finished": jobsReply([]),
      "GET /api/activity": activityReply(DONE_ACTIVITY_EVENTS),
      "GET /api/packs": packsReply(QUIET_PACKS),
      "GET /api/factory": FACTORY_OFF,
      "POST /api/records/611/done": DONE_ACTION_REPLY,
    },
  },
  {
    surface: "Today",
    state: "Busy day",
    lead: true,
    note: "Three jobs need your yes, two jobs are stuck and five promises are due, one overdue.",
    replies: {
      "GET /api/today": todayReply(BUSY_TODAY),
      "GET /api/brief": briefReply(BUSY_BRIEF),
      "GET /api/approvals": approvalsReply(BUSY_APPROVALS),
      "GET /api/jobs?filter=running": jobsReply(BUSY_RUNNING),
      "GET /api/jobs?filter=needs-you": jobsReply(BUSY_NEEDS_YOU),
      "GET /api/jobs?filter=finished": jobsReply(BUSY_FINISHED),
      "GET /api/activity": activityReply([]),
      "GET /api/packs": packsReply(BUSY_PACKS),
      "GET /api/factory": FACTORY_OFF,
    },
  },
  {
    surface: "Today",
    state: "Long titles",
    note: "Long job and promise names wrap across lines in the approvals, stuck and due groups.",
    replies: {
      "GET /api/today": todayReply(LONG_TITLES_TODAY),
      "GET /api/brief": briefReply(LONG_TITLES_BRIEF),
      "GET /api/approvals": approvalsReply([LONG_TITLE_APPROVAL]),
      "GET /api/jobs?filter=running": jobsReply([LONG_TITLE_STUCK_JOB]),
      "GET /api/jobs?filter=needs-you": jobsReply([LONG_TITLE_JOB]),
      "GET /api/jobs?filter=finished": jobsReply([]),
      "GET /api/activity": activityReply([]),
      "GET /api/packs": packsReply(QUIET_PACKS),
      "GET /api/factory": FACTORY_OFF,
    },
  },
  {
    surface: "Today",
    state: "Large amounts",
    note: "One approval with a very large amount and one job stuck for many hours.",
    replies: {
      "GET /api/today": todayReply(LARGE_AMOUNTS_TODAY),
      "GET /api/brief": briefReply(LARGE_AMOUNTS_BRIEF),
      "GET /api/approvals": approvalsReply([LARGE_AMOUNT_APPROVAL]),
      "GET /api/jobs?filter=running": jobsReply([LARGE_NUMBER_STUCK_JOB]),
      "GET /api/jobs?filter=needs-you": jobsReply([LARGE_AMOUNT_JOB]),
      "GET /api/jobs?filter=finished": jobsReply([]),
      "GET /api/activity": activityReply([]),
      "GET /api/packs": packsReply(QUIET_PACKS),
      "GET /api/factory": FACTORY_OFF,
    },
  },
  {
    surface: "Today",
    state: "Back after two days",
    note: "Eight things changed while you were away, so five show with Show all for the rest.",
    replies: {
      "GET /api/today": todayReply(EMPTY_TODAY),
      "GET /api/brief": briefReply(EMPTY_BRIEF),
      "GET /api/approvals": approvalsReply([]),
      "GET /api/jobs?filter=running": jobsReply([]),
      "GET /api/jobs?filter=needs-you": jobsReply([]),
      "GET /api/jobs?filter=finished": jobsReply([]),
      "GET /api/activity": activityReply(BACK_AFTER_TWO_DAYS_EVENTS),
      "GET /api/packs": packsReply(QUIET_PACKS),
      "GET /api/factory": FACTORY_OFF,
    },
  },
  {
    surface: "Today",
    state: "Only promises",
    note: "Two promises need you and no job or approval does.",
    replies: {
      "GET /api/today": todayReply(ONLY_PROMISES_TODAY),
      "GET /api/brief": briefReply(ONLY_PROMISES_BRIEF),
      "GET /api/approvals": approvalsReply([]),
      "GET /api/jobs?filter=running": jobsReply([]),
      "GET /api/jobs?filter=needs-you": jobsReply([]),
      "GET /api/jobs?filter=finished": jobsReply([]),
      "GET /api/activity": activityReply([]),
      "GET /api/packs": packsReply(QUIET_PACKS),
      "GET /api/factory": FACTORY_OFF,
    },
  },
  {
    surface: "Today",
    state: "Brief did not load",
    note: "The Today lists loaded while the brief failed, with Try again on the brief.",
    replies: {
      "GET /api/today": todayReply({
        ...EMPTY_TODAY,
        commitments: [QUIET_PROMISE],
      }),
      "GET /api/brief": errorReply(BRIEF_FAILED_REASON),
      "GET /api/approvals": approvalsReply([]),
      "GET /api/jobs?filter=running": jobsReply([]),
      "GET /api/jobs?filter=needs-you": jobsReply([]),
      "GET /api/jobs?filter=finished": jobsReply([]),
      "GET /api/activity": activityReply([]),
      "GET /api/packs": packsReply(QUIET_PACKS),
      "GET /api/factory": FACTORY_OFF,
    },
  },
  {
    surface: "Today",
    state: "Error",
    note: "The Record machine did not answer, with its plain reason.",
    replies: {
      "GET /api/today": errorReply(SERVER_ERROR),
      "GET /api/brief": errorReply(SERVER_ERROR),
      "GET /api/approvals": errorReply(SERVER_ERROR),
      "GET /api/jobs?filter=running": errorReply(SERVER_ERROR),
      "GET /api/jobs?filter=needs-you": errorReply(SERVER_ERROR),
      "GET /api/jobs?filter=finished": errorReply(SERVER_ERROR),
      "GET /api/activity": errorReply(SERVER_ERROR),
      "GET /api/packs": errorReply(SERVER_ERROR),
      "GET /api/factory": errorReply(SERVER_ERROR),
    },
  },
  {
    surface: "Today",
    state: "Offline",
    note: "The Today screen with no connection.",
    replies: {
      "GET /api/today": { fail: true },
      "GET /api/brief": { fail: true },
      "GET /api/approvals": { fail: true },
      "GET /api/jobs?filter=running": { fail: true },
      "GET /api/jobs?filter=needs-you": { fail: true },
      "GET /api/jobs?filter=finished": { fail: true },
      "GET /api/activity": { fail: true },
      "GET /api/packs": { fail: true },
      "GET /api/factory": { fail: true },
    },
  },
];

/** A second Today state where two factories are listed and desk-two needs you. */
export const namedFactoryState: GalleryState = {
  surface: "Today",
  state: "Two factories, desk-two needs you",
  note: "Two factories are listed, and the brief counts the due promise and the Factory row names desk-two and its failed task.",
  replies: {
    "GET /api/today": todayReply({
      ...EMPTY_TODAY,
      commitments: [QUIET_PROMISE],
    }),
    "GET /api/brief": briefReply(TWO_FACTORY_BRIEF),
    "GET /api/approvals": approvalsReply([]),
    "GET /api/jobs?filter=running": jobsReply([]),
    "GET /api/jobs?filter=needs-you": jobsReply([]),
    "GET /api/jobs?filter=finished": jobsReply([]),
    "GET /api/activity": activityReply([]),
    "GET /api/packs": packsReply(QUIET_PACKS),
    "GET /api/factories": FACTORY_LIST_TWO,
  },
};
