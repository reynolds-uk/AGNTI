// The app frame in every state it can be in, with made-up counts near the 20th of December 2026.
import type { FactoryReply } from "../factory-model.ts";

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
  phase?: "online" | "offline" | "back";
  statusAttention?: boolean;
  replies: Record<string, Reply>;
}

interface TodayApproval {
  id: string;
  jobTitle: string;
  amountPence: number;
  expiresAt: string;
}

interface TodayCommitment {
  id: number;
  text: string;
  due: string | null;
}

interface TodayBody {
  approvals: TodayApproval[];
  needsYou: { id: string; title: string }[];
  failed: { id: string; title: string; endedAt: string }[];
  running: { id: string; title: string }[];
  stuck: { id: string; title: string; minutes: number }[];
  commitments: TodayCommitment[];
}

const NOW = new Date("2026-12-20T12:00:00.000Z");
const NOW_MS = NOW.getTime();

function hoursFromNow(hours: number): string {
  return new Date(NOW_MS + hours * 60 * 60_000).toISOString();
}

function todayReply(body: TodayBody): Reply {
  return { status: 200, body };
}

function sessionReply(signedIn: boolean): Reply {
  return { status: 200, body: { signedIn } };
}

function approval(index: number): TodayApproval {
  return {
    id: `approval-frame-${index}`,
    jobTitle: `Review the quote for job ${index}`,
    amountPence: 1200 + index * 100,
    expiresAt: hoursFromNow(index),
  };
}

function emptyToday(): TodayBody {
  return {
    approvals: [],
    needsYou: [],
    failed: [],
    running: [],
    stuck: [],
    commitments: [],
  };
}

const EMPTY_TODAY = emptyToday();

const ONE_DUE_TODAY = emptyToday();
ONE_DUE_TODAY.commitments = [
  {
    id: 701,
    text: "Send the signed quote to the customer for the kitchen refit",
    due: "2026-12-20",
  },
  {
    id: 702,
    text: "Book the scaffold delivery for next week",
    due: "2026-12-27",
  },
];

const THREE_NEED_YOU = emptyToday();
THREE_NEED_YOU.approvals = [
  approval(1),
  approval(2),
  approval(3),
];

const NINE_PLUS = emptyToday();
NINE_PLUS.approvals = Array.from({ length: 12 }, (_, index) => approval(index + 1));

const SOMETHING_TO_LOOK_AT = emptyToday();
SOMETHING_TO_LOOK_AT.approvals = [approval(41)];
SOMETHING_TO_LOOK_AT.commitments = [
  {
    id: 741,
    text: "Ring the plumber about the leak under the kitchen sink",
    due: "2026-12-20",
  },
];

const BACK_ONLINE = emptyToday();
BACK_ONLINE.commitments = [
  {
    id: 711,
    text: "Send the revised quote to the joinery firm",
    due: "2026-12-21",
  },
  {
    id: 712,
    text: "Confirm the scaffold delivery for Monday",
    due: "2026-12-22",
  },
];

const SERVER_ERROR = "The Record machine did not answer.";

/** A running factory with one task that needs a person, for the frame map. */
export const FRAME_FACTORY_SAMPLE: FactoryReply = {
  on: true,
  status: {
    updatedAt: "2026-12-20T11:55:00.000Z",
    loop: "running",
    today: { passed: 4, failed: 1 },
    tasks: [],
    needsYou: [
      { task: "T66-27", reason: "failed-every-try", at: "2026-12-20T11:50:00.000Z" },
    ],
  },
};

export const states: GalleryState[] = [
  {
    surface: "Frame",
    state: "Loading",
    note: "The frame while the session is still being checked, so a skeleton shows.",
    replies: {
      "GET /api/session": { wait: true },
    },
  },
  {
    surface: "Frame",
    state: "Signed out",
    note: "The session has ended, so the sign-in screen shows instead of the frame.",
    replies: {
      "GET /api/session": sessionReply(false),
    },
  },
  {
    surface: "Frame",
    state: "Nothing waiting",
    note: "Nothing needs you, so neither tab shows a badge.",
    replies: {
      "GET /api/session": sessionReply(true),
      "GET /api/today": todayReply(EMPTY_TODAY),
    },
  },
  {
    surface: "Frame",
    state: "One due today",
    note: "One promise is due today, so Today shows 1.",
    replies: {
      "GET /api/session": sessionReply(true),
      "GET /api/today": todayReply(ONE_DUE_TODAY),
    },
  },
  {
    surface: "Frame",
    state: "Three need you",
    note: "Three approvals wait for your yes, so Work shows 3.",
    replies: {
      "GET /api/session": sessionReply(true),
      "GET /api/today": todayReply(THREE_NEED_YOU),
    },
  },
  {
    surface: "Frame",
    state: "Nine plus",
    lead: true,
    note: "Twelve approvals wait for your yes, so Work shows 9+.",
    replies: {
      "GET /api/session": sessionReply(true),
      "GET /api/today": todayReply(NINE_PLUS),
    },
  },
  {
    surface: "Frame",
    state: "Something needs a look",
    statusAttention: true,
    note: "The System status has a problem, so the account control shows a dot and points to System.",
    replies: {
      "GET /api/session": sessionReply(true),
      "GET /api/today": todayReply(SOMETHING_TO_LOOK_AT),
    },
  },
  {
    surface: "Frame",
    state: "Back online",
    phase: "back",
    note: "The connection has returned, so the frame shows Back online above the screen.",
    replies: {
      "GET /api/session": sessionReply(true),
      "GET /api/today": todayReply(BACK_ONLINE),
    },
  },
  {
    surface: "Frame",
    state: "Error",
    note: "The count could not be read, so no badge shows and Try again sits on the screen.",
    replies: {
      "GET /api/session": sessionReply(true),
      "GET /api/today": {
        status: 500,
        body: { error: SERVER_ERROR },
      },
    },
  },
  {
    surface: "Frame",
    state: "Offline",
    phase: "offline",
    note: "The frame with no connection, so the offline line shows and no badge can be read.",
    replies: {
      "GET /api/session": sessionReply(true),
      "GET /api/today": { fail: true },
    },
  },
];
