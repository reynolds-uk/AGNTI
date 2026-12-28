// The factory sheet in every state, with made-up work for a small building firm and a family's week.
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
