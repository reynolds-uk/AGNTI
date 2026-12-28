// The Work screen in every state, with made-up jobs, approvals and schedules relative to today.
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
type JobStatus = "queued" | "running" | "needs-you" | "passed" | "failed" | "stopping" | "stopped";

interface Job {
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

const NOW = new Date();
const NOW_MS = NOW.getTime();
const TODAY_START = new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate()).getTime();

/** A time earlier today, kept inside today so the day's spend still counts. */
function earlierToday(minutes: number): string {
  const elapsed = Math.max(0, NOW_MS - TODAY_START);
  return new Date(NOW_MS - Math.min(minutes * 60_000, elapsed)).toISOString();
}

/** A future time for an approval that is still waiting for an answer. */
function later(hours: number): string {
  return new Date(NOW_MS + hours * 60 * 60_000).toISOString();
}

function jobsReply(jobs: Job[]): Reply {
  return { status: 200, body: { jobs } };
}

function approvalsReply(approvals: Approval[]): Reply {
  return { status: 200, body: { approvals } };
}

function schedulesReply(): Reply {
  return { status: 200, body: { schedules: [] } };
}

function errorReply(): Reply {
  return { status: 500, body: { error: "The Record machine did not answer." } };
}

function job(value: Job): Job {
  return value;
}

function approval(value: Approval): Approval {
  return value;
}

const ONE_RUNNING_JOB: Job = job({
  id: "job-roof-order",
  title: "Price the roof tile order",
  lane: "research",
  status: "running",
  spentPence: 45,
  budgetPence: 600,
  model: "local model",
  lastStep: "Reading the first supplier quote",
  verdict: null,
  createdAt: earlierToday(14),
  startedAt: earlierToday(12),
  endedAt: null,
});

const OVER_BUDGET_JOB: Job = job({
  id: "job-oak-floor",
  title: "Price the oak flooring for the hallway",
  lane: "build",
  status: "running",
  spentPence: 1840,
  budgetPence: 1500,
  model: "small model",
  lastStep: "Comparing the last two flooring quotes",
  verdict: null,
  createdAt: earlierToday(48),
  startedAt: earlierToday(45),
  endedAt: null,
});

const FULL_DAY_APPROVALS: Approval[] = [
  approval({
    id: "approval-roof-quotes",
    jobId: "job-roof-quotes",
    jobTitle: "Check the roof tile quotes",
    amountPence: 1800,
    reason: "Two suppliers need a deposit before they will hold the tiles until Friday.",
    createdAt: earlierToday(40),
    expiresAt: later(20),
  }),
  approval({
    id: "approval-timber-frame",
    jobId: "job-timber-frame",
    jobTitle: "Price the timber frame for the garden room",
    amountPence: 4200,
    reason: "The timber yard will only release the cut list once the order is paid.",
    createdAt: earlierToday(20),
    expiresAt: later(12),
  }),
];

const FULL_DAY_RUNNING: Job[] = [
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
    createdAt: earlierToday(180),
    startedAt: earlierToday(175),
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
    createdAt: earlierToday(125),
    startedAt: earlierToday(120),
    endedAt: null,
  }),
  job({
    id: "job-scaffold-slot",
    title: "Book the scaffold delivery slot",
    lane: "research",
    status: "running",
    spentPence: 120,
    budgetPence: 450,
    model: "local model",
    lastStep: "Comparing the two delivery windows",
    verdict: null,
    createdAt: earlierToday(65),
    startedAt: earlierToday(60),
    endedAt: null,
  }),
];

const FULL_DAY_WAITING: Job[] = [
  job({
    id: "job-roof-quotes",
    title: "Check the roof tile quotes",
    lane: "research",
    status: "needs-you",
    spentPence: 0,
    budgetPence: 1800,
    model: "local model",
    lastStep: "Waiting for your yes to spend",
    verdict: null,
    createdAt: earlierToday(42),
    startedAt: null,
    endedAt: null,
  }),
  job({
    id: "job-timber-frame",
    title: "Price the timber frame for the garden room",
    lane: "build",
    status: "needs-you",
    spentPence: 65,
    budgetPence: 4200,
    model: "small model",
    lastStep: "Waiting for your yes to spend",
    verdict: null,
    createdAt: earlierToday(22),
    startedAt: earlierToday(21),
    endedAt: null,
  }),
];

const FULL_DAY_FINISHED: Job[] = [
  job({
    id: "job-paint-colours",
    title: "Compare paint colours for the hall and stairs",
    lane: "research",
    status: "passed",
    spentPence: 210,
    budgetPence: 400,
    model: "local model",
    lastStep: null,
    verdict: "Three matching colours are ready to choose from.",
    createdAt: earlierToday(320),
    startedAt: earlierToday(315),
    endedAt: earlierToday(300),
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
    verdict: "The quote is missing a delivery date; Could not confirm the fitting day",
    createdAt: earlierToday(300),
    startedAt: earlierToday(295),
    endedAt: earlierToday(280),
  }),
  job({
    id: "job-half-term",
    title: "Plan the family week around half term",
    lane: "research",
    status: "passed",
    spentPence: 140,
    budgetPence: 250,
    model: "local model",
    lastStep: null,
    verdict: "Two options fit around the boiler visit.",
    createdAt: earlierToday(270),
    startedAt: earlierToday(265),
    endedAt: earlierToday(250),
  }),
  job({
    id: "job-garden-wall",
    title: "Write the quote for the garden wall",
    lane: "build",
    status: "passed",
    spentPence: 360,
    budgetPence: 500,
    model: "small model",
    lastStep: null,
    verdict: "Draft quote checked against the day rate.",
    createdAt: earlierToday(235),
    startedAt: earlierToday(230),
    endedAt: earlierToday(210),
  }),
  job({
    id: "job-receipts",
    title: "Sort the receipts for the month",
    lane: "research",
    status: "failed",
    spentPence: 80,
    budgetPence: 200,
    model: "local model",
    lastStep: null,
    verdict: "Two receipts were unreadable; The mileage sheet was missing",
    createdAt: earlierToday(200),
    startedAt: earlierToday(195),
    endedAt: earlierToday(180),
  }),
  job({
    id: "job-loft-window",
    title: "Check the measurements for the loft window",
    lane: "build",
    status: "passed",
    spentPence: 175,
    budgetPence: 350,
    model: "small model",
    lastStep: null,
    verdict: "The opening is a little narrower than the plan allows for.",
    createdAt: earlierToday(165),
    startedAt: earlierToday(160),
    endedAt: earlierToday(150),
  }),
  job({
    id: "job-shed-notes",
    title: "Tidy the notes from the shed survey",
    lane: "research",
    status: "stopped",
    spentPence: 55,
    budgetPence: 200,
    model: "local model",
    lastStep: null,
    verdict: null,
    createdAt: earlierToday(135),
    startedAt: earlierToday(130),
    endedAt: earlierToday(125),
  }),
];

export const states: GalleryState[] = [
  {
    surface: "Work",
    state: "Loading",
    note: "The Work screen while jobs and approvals are on their way.",
    replies: {
      "GET /api/jobs?filter=running": { wait: true },
      "GET /api/jobs?filter=needs-you": { wait: true },
      "GET /api/jobs?filter=finished": { wait: true },
      "GET /api/approvals": { wait: true },
      "GET /api/schedules": { wait: true },
    },
  },
  {
    surface: "Work",
    state: "Nothing yet",
    note: "No jobs, approvals or schedules here yet.",
    replies: {
      "GET /api/jobs?filter=running": jobsReply([]),
      "GET /api/jobs?filter=needs-you": jobsReply([]),
      "GET /api/jobs?filter=finished": jobsReply([]),
      "GET /api/approvals": approvalsReply([]),
      "GET /api/schedules": schedulesReply(),
    },
  },
  {
    surface: "Work",
    state: "One job running",
    note: "One job running, nothing needs you and nothing finished.",
    replies: {
      "GET /api/jobs?filter=running": jobsReply([ONE_RUNNING_JOB]),
      "GET /api/jobs?filter=needs-you": jobsReply([]),
      "GET /api/jobs?filter=finished": jobsReply([]),
      "GET /api/approvals": approvalsReply([]),
      "GET /api/schedules": schedulesReply(),
    },
  },
  {
    surface: "Work",
    state: "A full day",
    lead: true,
    note: "Four things need you: two approvals and two stuck jobs. Three jobs are running, seven are finished and one of those stopped.",
    replies: {
      "GET /api/jobs?filter=running": jobsReply(FULL_DAY_RUNNING),
      "GET /api/jobs?filter=needs-you": jobsReply(FULL_DAY_WAITING),
      "GET /api/jobs?filter=finished": jobsReply(FULL_DAY_FINISHED),
      "GET /api/approvals": approvalsReply(FULL_DAY_APPROVALS),
      "GET /api/schedules": schedulesReply(),
    },
  },
  {
    surface: "Work",
    state: "A job over its budget",
    note: "One job running over its budget, nothing needs you and nothing finished.",
    replies: {
      "GET /api/jobs?filter=running": jobsReply([OVER_BUDGET_JOB]),
      "GET /api/jobs?filter=needs-you": jobsReply([]),
      "GET /api/jobs?filter=finished": jobsReply([]),
      "GET /api/approvals": approvalsReply([]),
      "GET /api/schedules": schedulesReply(),
    },
  },
  {
    surface: "Work",
    state: "Error",
    note: "The Record machine did not answer.",
    replies: {
      "GET /api/jobs?filter=running": errorReply(),
      "GET /api/jobs?filter=needs-you": errorReply(),
      "GET /api/jobs?filter=finished": errorReply(),
      "GET /api/approvals": errorReply(),
      "GET /api/schedules": errorReply(),
    },
  },
  {
    surface: "Work",
    state: "Offline",
    note: "The Work screen with no connection.",
    replies: {
      "GET /api/jobs?filter=running": { fail: true },
      "GET /api/jobs?filter=needs-you": { fail: true },
      "GET /api/jobs?filter=finished": { fail: true },
      "GET /api/approvals": { fail: true },
      "GET /api/schedules": { fail: true },
    },
  },
];
