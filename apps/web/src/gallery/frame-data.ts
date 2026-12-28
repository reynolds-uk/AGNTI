// The app frame in every count state, with made-up waiting approvals and promises.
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

const LOADED_AT = new Date();
const NOW_MS = LOADED_AT.getTime();

function hoursFromNow(hours: number): string {
  return new Date(NOW_MS + hours * 60 * 60_000).toISOString();
}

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
    text: "Send the signed quote to the customer on Mill Lane",
    due: dateFromToday(0),
  },
  {
    id: 702,
    text: "Book the scaffold delivery for next week",
    due: dateFromToday(7),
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

const SERVER_ERROR = "The Record machine did not answer.";

export const states: GalleryState[] = [
  {
    surface: "Frame",
    state: "Nothing waiting",
    note: "Nothing needs you, so neither tab shows a badge.",
    replies: {
      "GET /api/today": todayReply(EMPTY_TODAY),
    },
  },
  {
    surface: "Frame",
    state: "One due today",
    note: "One promise is due today, so Today shows 1.",
    replies: {
      "GET /api/today": todayReply(ONE_DUE_TODAY),
    },
  },
  {
    surface: "Frame",
    state: "Three need you",
    note: "Three approvals wait for your yes, so Work shows 3.",
    replies: {
      "GET /api/today": todayReply(THREE_NEED_YOU),
    },
  },
  {
    surface: "Frame",
    state: "Nine plus",
    lead: true,
    note: "Twelve approvals wait for your yes, so Work shows 9+.",
    replies: {
      "GET /api/today": todayReply(NINE_PLUS),
    },
  },
  {
    surface: "Frame",
    state: "Error",
    note: "The count could not be read, so no badge shows.",
    replies: {
      "GET /api/today": {
        status: 500,
        body: { error: SERVER_ERROR },
      },
    },
  },
  {
    surface: "Frame",
    state: "Offline",
    note: "The frame with no connection, so no badge shows.",
    replies: {
      "GET /api/today": { fail: true },
    },
  },
];
