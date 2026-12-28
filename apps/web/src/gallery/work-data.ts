// The Work screen in every state, with made-up jobs, approvals and schedules dated near the 20th of December 2026.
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
type WorkFilter = "running" | "needs-you" | "finished";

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

export const NOW = new Date("2026-12-26T08:00:00.000Z");
const NOW_MS = NOW.getTime();
const TODAY_START = new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate()).getTime();

/** A time earlier today, kept inside today so the day's spend still counts. */
function earlierToday(minutes: number): string {
  const elapsed = Math.max(0, NOW_MS - TODAY_START);
  return new Date(NOW_MS - Math.min(minutes * 60_000, elapsed)).toISOString();
}

/** A time some hours before today, still near the 20th of December 2026. */
function hoursBefore(hours: number): string {
  return new Date(NOW_MS - hours * 60 * 60_000).toISOString();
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

interface SpendReplyBody {
  monthPence: number;
  jobs: number;
  top: { id: string; title: string; spentPence: number }[];
  ceilingPence: number | null;
}

function spendReply(body: SpendReplyBody): Reply {
  return { status: 200, body: { ...body, from: "2026-12-01" } };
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
    expiresAt: later(6),
  }),
  approval({
    id: "approval-timber-frame",
    jobId: "job-timber-frame",
    jobTitle: "Price the timber frame for the garden room",
    amountPence: 4200,
    reason: "The timber yard will only release the cut list once the order is paid.",
    createdAt: earlierToday(20),
    expiresAt: later(5),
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

const NOTHING_WAITS_RUNNING: Job[] = [
  job({
    id: "job-soakaway-plan",
    title: "Check the soakaway plan for the back garden",
    lane: "research",
    status: "running",
    spentPence: 140,
    budgetPence: 500,
    model: "local model",
    lastStep: "Reading the drainage sketch",
    verdict: null,
    createdAt: earlierToday(95),
    startedAt: earlierToday(90),
    endedAt: null,
  }),
];

const NOTHING_WAITS_FINISHED: Job[] = [
  job({
    id: "job-loft-ladder",
    title: "Compare the loft ladder prices",
    lane: "build",
    status: "passed",
    spentPence: 180,
    budgetPence: 400,
    model: "small model",
    lastStep: null,
    verdict: "Two ladders fit the hatch and the cheaper one is in stock.",
    createdAt: earlierToday(185),
    startedAt: earlierToday(180),
    endedAt: earlierToday(150),
  }),
];

const NOTHING_FINISHED_RUNNING: Job[] = [
  job({
    id: "job-grout-quote",
    title: "Price the grout and sealant for the shower",
    lane: "build",
    status: "running",
    spentPence: 60,
    budgetPence: 300,
    model: "small model",
    lastStep: "Checking the tile shop stock",
    verdict: null,
    createdAt: earlierToday(80),
    startedAt: earlierToday(75),
    endedAt: null,
  }),
];

const NOTHING_FINISHED_WAITING: Job[] = [
  job({
    id: "job-shelf-order",
    title: "Order the timber shelf for the pantry",
    lane: "build",
    status: "needs-you",
    spentPence: 0,
    budgetPence: 1800,
    model: "small model",
    lastStep: "Waiting for your yes to spend",
    verdict: null,
    createdAt: earlierToday(30),
    startedAt: null,
    endedAt: null,
  }),
];

const NOTHING_FINISHED_APPROVALS: Approval[] = [
  approval({
    id: "approval-shelf-order",
    jobId: "job-shelf-order",
    jobTitle: "Order the timber shelf for the pantry",
    amountPence: 1800,
    reason: "The timber yard will cut the shelf once the order is paid.",
    createdAt: earlierToday(10),
    expiresAt: later(4),
  }),
];

const WAITING_JOB: Job = job({
  id: "job-gutter-quote",
  title: "Check the gutter quote for the back roof",
  lane: "research",
  status: "needs-you",
  spentPence: 40,
  budgetPence: 2400,
  model: "local model",
  lastStep: "Waiting for your yes to spend",
  verdict: null,
  createdAt: earlierToday(50),
  startedAt: earlierToday(48),
  endedAt: null,
});

const WAITING_APPROVAL: Approval = approval({
  id: "approval-gutter-quote",
  jobId: "job-gutter-quote",
  jobTitle: "Check the gutter quote for the back roof",
  amountPence: 2400,
  reason: "The roofer will only book the scaffold lift once the deposit is paid.",
  createdAt: earlierToday(10),
  expiresAt: later(4),
});

const MANY_JOBS: Job[] = [
  job({
    id: "job-fence-panels",
    title: "Compare the fence panel prices",
    lane: "build",
    status: "running",
    spentPence: 110,
    budgetPence: 500,
    model: "small model",
    lastStep: "Reading the timber yard list",
    verdict: null,
    createdAt: earlierToday(190),
    startedAt: earlierToday(185),
    endedAt: null,
  }),
  job({
    id: "job-boiler-report",
    title: "Read the boiler service report",
    lane: "research",
    status: "running",
    spentPence: 75,
    budgetPence: 300,
    model: "local model",
    lastStep: "Summarising the service sheet",
    verdict: null,
    createdAt: earlierToday(178),
    startedAt: earlierToday(174),
    endedAt: null,
  }),
  job({
    id: "job-hall-lights",
    title: "Check the hallway light fittings",
    lane: "build",
    status: "running",
    spentPence: 130,
    budgetPence: 450,
    model: "small model",
    lastStep: "Comparing three light fittings",
    verdict: null,
    createdAt: earlierToday(166),
    startedAt: earlierToday(162),
    endedAt: null,
  }),
  job({
    id: "job-shed-felt",
    title: "Price the shed roof felt",
    lane: "build",
    status: "running",
    spentPence: 90,
    budgetPence: 400,
    model: "small model",
    lastStep: "Checking the roll sizes",
    verdict: null,
    createdAt: earlierToday(154),
    startedAt: earlierToday(150),
    endedAt: null,
  }),
  job({
    id: "job-van-receipts",
    title: "Sort the receipts for the van",
    lane: "research",
    status: "running",
    spentPence: 60,
    budgetPence: 250,
    model: "local model",
    lastStep: "Reading the fuel receipts",
    verdict: null,
    createdAt: earlierToday(142),
    startedAt: earlierToday(138),
    endedAt: null,
  }),
  job({
    id: "job-flooring-email",
    title: "Draft the email to the flooring firm",
    lane: "research",
    status: "running",
    spentPence: 85,
    budgetPence: 350,
    model: "local model",
    lastStep: "Checking the order number",
    verdict: null,
    createdAt: earlierToday(130),
    startedAt: earlierToday(126),
    endedAt: null,
  }),
  job({
    id: "job-tile-dates",
    title: "Check the tile delivery dates",
    lane: "research",
    status: "running",
    spentPence: 95,
    budgetPence: 400,
    model: "local model",
    lastStep: "Reading the delivery note",
    verdict: null,
    createdAt: earlierToday(118),
    startedAt: earlierToday(114),
    endedAt: null,
  }),
  job({
    id: "job-window-summary",
    title: "Summarise the window quote",
    lane: "research",
    status: "running",
    spentPence: 120,
    budgetPence: 500,
    model: "local model",
    lastStep: "Listing the fitting costs",
    verdict: null,
    createdAt: earlierToday(106),
    startedAt: earlierToday(102),
    endedAt: null,
  }),
  job({
    id: "job-gate-posts",
    title: "Price the garden gate posts",
    lane: "build",
    status: "running",
    spentPence: 70,
    budgetPence: 320,
    model: "small model",
    lastStep: "Comparing treated posts",
    verdict: null,
    createdAt: earlierToday(94),
    startedAt: earlierToday(90),
    endedAt: null,
  }),
  job({
    id: "job-insulation-depth",
    title: "Check the loft insulation depth",
    lane: "build",
    status: "running",
    spentPence: 55,
    budgetPence: 260,
    model: "small model",
    lastStep: "Reading the survey measurements",
    verdict: null,
    createdAt: earlierToday(82),
    startedAt: earlierToday(78),
    endedAt: null,
  }),
];

const FINISHED_JOB_PASSED: Job = job({
  id: "job-skirting-paint",
  title: "Compare the skirting board paint",
  lane: "build",
  status: "passed",
  spentPence: 190,
  budgetPence: 400,
  model: "small model",
  lastStep: null,
  verdict: "Two hard-wearing paints match the floor and the cheaper one dries faster.",
  createdAt: earlierToday(260),
  startedAt: earlierToday(255),
  endedAt: earlierToday(230),
});

const FINISHED_JOB_FAILED: Job = job({
  id: "job-drain-cover",
  title: "Find the drain cover size",
  lane: "research",
  status: "failed",
  spentPence: 90,
  budgetPence: 250,
  model: "local model",
  lastStep: null,
  verdict: "The photo of the cover was too blurry; The width was not written down",
  createdAt: earlierToday(220),
  startedAt: earlierToday(215),
  endedAt: earlierToday(200),
});

const FINISHED_JOB_STOPPED: Job = job({
  id: "job-shed-shelves",
  title: "Plan the shelves for the shed",
  lane: "build",
  status: "stopped",
  spentPence: 45,
  budgetPence: 200,
  model: "small model",
  lastStep: null,
  verdict: null,
  createdAt: earlierToday(180),
  startedAt: earlierToday(176),
  endedAt: earlierToday(160),
});

const LONG_TITLE_JOB: Job = job({
  id: "job-bathroom-wall-tiles",
  title: "Order the handmade glazed wall tiles and matching skirting tiles for the family bathroom refit",
  lane: "build",
  status: "needs-you",
  spentPence: 85,
  budgetPence: 8400,
  model: "small model",
  lastStep: "Waiting for your yes to pay the tile shop",
  verdict: null,
  createdAt: earlierToday(72),
  startedAt: earlierToday(70),
  endedAt: null,
});

const LONG_TITLE_APPROVAL: Approval = approval({
  id: "approval-bathroom-wall-tiles",
  jobId: "job-bathroom-wall-tiles",
  jobTitle: "Order the handmade glazed wall tiles and matching skirting tiles for the family bathroom refit",
  amountPence: 4800,
  reason: "The tile shop will hold the handmade order for two days once the deposit is paid in full.",
  createdAt: earlierToday(20),
  expiresAt: later(5),
});

const LARGE_AMOUNT_JOB: Job = job({
  id: "job-chimney-stack",
  title: "Repoint the chimney stack and replace the lead flashing",
  lane: "build",
  status: "needs-you",
  spentPence: 1450,
  budgetPence: 125000000,
  model: "small model",
  lastStep: "Waiting for your yes to pay the roofing firm",
  verdict: null,
  createdAt: earlierToday(60),
  startedAt: earlierToday(58),
  endedAt: null,
});

const LARGE_AMOUNT_APPROVAL: Approval = approval({
  id: "approval-chimney-stack",
  jobId: "job-chimney-stack",
  jobTitle: "Repoint the chimney stack and replace the lead flashing",
  amountPence: 125000000,
  reason: "The roofing firm asks for the full amount up front for the scaffold and materials.",
  createdAt: earlierToday(20),
  expiresAt: later(6),
});

const LARGE_NUMBER_RUNNING_JOB: Job = job({
  id: "job-terrace-survey",
  title: "Review the structural survey for the whole terrace",
  lane: "research",
  status: "running",
  spentPence: 520,
  budgetPence: 900,
  model: "local model",
  lastStep: "Checking the last page of the survey",
  verdict: null,
  createdAt: hoursBefore(210),
  startedAt: hoursBefore(205),
  endedAt: null,
});

const SPENDING_NO_LIMIT_JOB: Job = job({
  id: "job-bathroom-taps",
  title: "Compare the bathroom tap prices",
  lane: "build",
  status: "running",
  spentPence: 320,
  budgetPence: 900,
  model: "small model",
  lastStep: "Reading the two merchant quotes",
  verdict: null,
  createdAt: earlierToday(55),
  startedAt: earlierToday(50),
  endedAt: null,
});

const SPENDING_NEAR_LIMIT_JOB: Job = job({
  id: "job-joinery-quote",
  title: "Write the joinery quote for the kitchen",
  lane: "build",
  status: "running",
  spentPence: 4200,
  budgetPence: 5000,
  model: "small model",
  lastStep: "Checking the day rate against the plan",
  verdict: null,
  createdAt: earlierToday(35),
  startedAt: earlierToday(30),
  endedAt: null,
});

/** The filter each state needs pressed after Work loads, where it is not the opening one. */
export const filters: Record<string, WorkFilter> = {
  "Nothing waits on you": "needs-you",
  "Nothing finished yet": "finished",
  "Finished jobs": "finished",
};

export const states: GalleryState[] = [
  {
    surface: "Work",
    state: "Loading",
    note: "The Work screen while jobs, approvals and schedules are on their way.",
    replies: {
      "GET /api/jobs?filter=running": { wait: true },
      "GET /api/jobs?filter=needs-you": { wait: true },
      "GET /api/jobs?filter=finished": { wait: true },
      "GET /api/approvals": { wait: true },
      "GET /api/schedules": { wait: true },
      "GET /api/spend": { wait: true },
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
      "GET /api/spend": spendReply({ monthPence: 0, jobs: 0, top: [], ceilingPence: null }),
    },
  },
  {
    surface: "Work",
    state: "Nothing waits on you",
    note: "One job is running and one has finished, but nothing waits for your yes.",
    replies: {
      "GET /api/jobs?filter=running": jobsReply(NOTHING_WAITS_RUNNING),
      "GET /api/jobs?filter=needs-you": jobsReply([]),
      "GET /api/jobs?filter=finished": jobsReply(NOTHING_WAITS_FINISHED),
      "GET /api/approvals": approvalsReply([]),
      "GET /api/schedules": schedulesReply(),
      "GET /api/spend": spendReply({ monthPence: 320, jobs: 2, top: [{ id: "job-loft-ladder", title: "Compare the loft ladder prices", spentPence: 180 }, { id: "job-soakaway-plan", title: "Check the soakaway plan for the back garden", spentPence: 140 }], ceilingPence: null }),
    },
  },
  {
    surface: "Work",
    state: "Nothing finished yet",
    note: "One job is running and one waits for your yes, but nothing has finished yet.",
    replies: {
      "GET /api/jobs?filter=running": jobsReply(NOTHING_FINISHED_RUNNING),
      "GET /api/jobs?filter=needs-you": jobsReply(NOTHING_FINISHED_WAITING),
      "GET /api/jobs?filter=finished": jobsReply([]),
      "GET /api/approvals": approvalsReply(NOTHING_FINISHED_APPROVALS),
      "GET /api/schedules": schedulesReply(),
      "GET /api/spend": spendReply({ monthPence: 60, jobs: 1, top: [{ id: "job-grout-quote", title: "Price the grout and sealant for the shower", spentPence: 60 }], ceilingPence: null }),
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
      "GET /api/spend": spendReply({ monthPence: 45, jobs: 1, top: [{ id: "job-roof-order", title: "Price the roof tile order", spentPence: 45 }], ceilingPence: null }),
    },
  },
  {
    surface: "Work",
    state: "Waiting for your yes",
    note: "One job waits for your yes, with its approval asking to spend £24.00.",
    replies: {
      "GET /api/jobs?filter=running": jobsReply([]),
      "GET /api/jobs?filter=needs-you": jobsReply([WAITING_JOB]),
      "GET /api/jobs?filter=finished": jobsReply([]),
      "GET /api/approvals": approvalsReply([WAITING_APPROVAL]),
      "GET /api/schedules": schedulesReply(),
      "GET /api/spend": spendReply({ monthPence: 40, jobs: 1, top: [{ id: "job-gutter-quote", title: "Check the gutter quote for the back roof", spentPence: 40 }], ceilingPence: null }),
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
      "GET /api/spend": spendReply({ monthPence: 1840, jobs: 1, top: [{ id: "job-oak-floor", title: "Price the oak flooring for the hallway", spentPence: 1840 }], ceilingPence: null }),
    },
  },
  {
    surface: "Work",
    state: "Many jobs",
    note: "Ten jobs running, enough to scroll on a phone.",
    replies: {
      "GET /api/jobs?filter=running": jobsReply(MANY_JOBS),
      "GET /api/jobs?filter=needs-you": jobsReply([]),
      "GET /api/jobs?filter=finished": jobsReply([]),
      "GET /api/approvals": approvalsReply([]),
      "GET /api/schedules": schedulesReply(),
      "GET /api/spend": spendReply({ monthPence: 890, jobs: 10, top: [{ id: "job-hall-lights", title: "Check the hallway light fittings", spentPence: 130 }, { id: "job-window-summary", title: "Summarise the window quote", spentPence: 120 }, { id: "job-fence-panels", title: "Compare the fence panel prices", spentPence: 110 }], ceilingPence: null }),
    },
  },
  {
    surface: "Work",
    state: "Finished jobs",
    note: "A passed job, a failed job and a stopped job in the Finished filter.",
    replies: {
      "GET /api/jobs?filter=running": jobsReply([]),
      "GET /api/jobs?filter=needs-you": jobsReply([]),
      "GET /api/jobs?filter=finished": jobsReply([
        FINISHED_JOB_PASSED,
        FINISHED_JOB_FAILED,
        FINISHED_JOB_STOPPED,
      ]),
      "GET /api/approvals": approvalsReply([]),
      "GET /api/schedules": schedulesReply(),
      "GET /api/spend": spendReply({ monthPence: 325, jobs: 3, top: [{ id: "job-skirting-paint", title: "Compare the skirting board paint", spentPence: 190 }, { id: "job-drain-cover", title: "Find the drain cover size", spentPence: 90 }, { id: "job-shed-shelves", title: "Plan the shelves for the shed", spentPence: 45 }], ceilingPence: null }),
    },
  },
  {
    surface: "Work",
    state: "Long titles",
    note: "Long job and approval titles wrap across lines on a phone.",
    replies: {
      "GET /api/jobs?filter=running": jobsReply([]),
      "GET /api/jobs?filter=needs-you": jobsReply([LONG_TITLE_JOB]),
      "GET /api/jobs?filter=finished": jobsReply([]),
      "GET /api/approvals": approvalsReply([LONG_TITLE_APPROVAL]),
      "GET /api/schedules": schedulesReply(),
      "GET /api/spend": spendReply({ monthPence: 85, jobs: 1, top: [{ id: "job-bathroom-wall-tiles", title: "Order the handmade glazed wall tiles and matching skirting tiles for the family bathroom refit", spentPence: 85 }], ceilingPence: null }),
    },
  },
  {
    surface: "Work",
    state: "Large amounts",
    note: "A job with a very large budget, an approval over a million pounds and a long-running job.",
    replies: {
      "GET /api/jobs?filter=running": jobsReply([LARGE_NUMBER_RUNNING_JOB]),
      "GET /api/jobs?filter=needs-you": jobsReply([LARGE_AMOUNT_JOB]),
      "GET /api/jobs?filter=finished": jobsReply([]),
      "GET /api/approvals": approvalsReply([LARGE_AMOUNT_APPROVAL]),
      "GET /api/schedules": schedulesReply(),
      "GET /api/spend": spendReply({ monthPence: 1970, jobs: 2, top: [{ id: "job-chimney-stack", title: "Repoint the chimney stack and replace the lead flashing", spentPence: 1450 }, { id: "job-terrace-survey", title: "Review the structural survey for the whole terrace", spentPence: 520 }], ceilingPence: null }),
    },
  },
  {
    surface: "Work",
    state: "A full day",
    lead: true,
    note: "Two things need you: two jobs that each ask for your yes. Three jobs are running, seven are finished and one of those stopped.",
    replies: {
      "GET /api/jobs?filter=running": jobsReply(FULL_DAY_RUNNING),
      "GET /api/jobs?filter=needs-you": jobsReply(FULL_DAY_WAITING),
      "GET /api/jobs?filter=finished": jobsReply(FULL_DAY_FINISHED),
      "GET /api/approvals": approvalsReply(FULL_DAY_APPROVALS),
      "GET /api/schedules": schedulesReply(),
      "GET /api/spend": spendReply({ monthPence: 1920, jobs: 11, top: [{ id: "job-kitchen-units", title: "Check the measurements for the kitchen units", spentPence: 380 }, { id: "job-garden-wall", title: "Write the quote for the garden wall", spentPence: 360 }, { id: "job-damp-report", title: "Summarise the damp survey report", spentPence: 240 }], ceilingPence: null }),
    },
  },
  {
    surface: "Work",
    state: "Spending, no limit",
    note: "One job spending this month, with no monthly limit.",
    replies: {
      "GET /api/jobs?filter=running": jobsReply([SPENDING_NO_LIMIT_JOB]),
      "GET /api/jobs?filter=needs-you": jobsReply([]),
      "GET /api/jobs?filter=finished": jobsReply([]),
      "GET /api/approvals": approvalsReply([]),
      "GET /api/schedules": schedulesReply(),
      "GET /api/spend": spendReply({ monthPence: 320, jobs: 1, top: [{ id: "job-bathroom-taps", title: "Compare the bathroom tap prices", spentPence: 320 }], ceilingPence: null }),
    },
  },
  {
    surface: "Work",
    state: "Spending, near the limit",
    note: "One job spending near the monthly limit, with the line in warning colour.",
    replies: {
      "GET /api/jobs?filter=running": jobsReply([SPENDING_NEAR_LIMIT_JOB]),
      "GET /api/jobs?filter=needs-you": jobsReply([]),
      "GET /api/jobs?filter=finished": jobsReply([]),
      "GET /api/approvals": approvalsReply([]),
      "GET /api/schedules": schedulesReply(),
      "GET /api/spend": spendReply({ monthPence: 4200, jobs: 1, top: [{ id: "job-joinery-quote", title: "Write the joinery quote for the kitchen", spentPence: 4200 }], ceilingPence: 5000 }),
    },
  },
  {
    surface: "Work",
    state: "Error",
    note: "The Record machine did not answer, with Try again.",
    replies: {
      "GET /api/jobs?filter=running": errorReply(),
      "GET /api/jobs?filter=needs-you": errorReply(),
      "GET /api/jobs?filter=finished": errorReply(),
      "GET /api/approvals": errorReply(),
      "GET /api/schedules": errorReply(),
      "GET /api/spend": errorReply(),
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
      "GET /api/spend": { fail: true },
    },
  },
];
