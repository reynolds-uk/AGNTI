// The Marked wrong sheet in every state, with made-up open notes and replies.
interface GalleryReply {
  status: number;
  body: unknown;
}

type Reply = GalleryReply | { fail: true } | { wait: true };

export interface MarkedWrongGalleryState {
  surface: string;
  state: string;
  note: string;
  lead?: boolean;
  settle?: boolean;
  replies: Record<string, Reply>;
}

const SURFACE = "Marked wrong";
const LIST_KEY = "GET /api/feedback";

interface OpenNote {
  id: number;
  kind: "answer" | "job" | "screen";
  about: string | null;
  note: string | null;
  createdAt: string;
  closedAt: null;
}

function openReply(open: OpenNote[]): Reply {
  return { status: 200, body: { open } };
}

function note(
  id: number,
  kind: OpenNote["kind"],
  about: string | null,
  text: string | null,
  createdAt: string,
): OpenNote {
  return { id, kind, about, note: text, createdAt, closedAt: null };
}

const THREE_NOTES: OpenNote[] = [
  note(31, "answer", "What colour are the kitchen tiles?", "It said white, but the sample is cream.", "2026-12-27T09:15:00.000Z"),
  note(30, "job", "Price the roof", "It used the old supplier's price.", "2026-12-26T17:40:00.000Z"),
  note(29, "screen", "The Work screen", "The finished jobs were hidden.", "2026-12-25T11:05:00.000Z"),
];

const LONG_ABOUT =
  "The answer about the boiler visit, the school run on both days and the dentist visit moved from Tuesday to Thursday morning";

const LONG_NOTE =
  "The note says the boiler visit is on Wednesday morning, but the letter from the builder says Thursday afternoon. The family week plan also still has the school run on both days and a dentist visit that was moved last week, and the quote for the new back door still shows the old price with the weekend charge added twice by mistake. Move the boiler visit to Thursday and add the school run to both days so the week is right.";

export const states: MarkedWrongGalleryState[] = [
  {
    surface: SURFACE,
    state: "Loading",
    note: "The Marked wrong sheet while the open notes are on their way.",
    replies: {
      [LIST_KEY]: { wait: true },
    },
  },
  {
    surface: SURFACE,
    state: "Empty",
    note: "The Marked wrong sheet with no open notes and the explanation under it.",
    replies: {
      [LIST_KEY]: openReply([]),
    },
  },
  {
    surface: SURFACE,
    state: "Three notes",
    lead: true,
    note: "Three open notes, one each for an answer, a job and a screen, newest first.",
    replies: {
      [LIST_KEY]: openReply(THREE_NOTES),
    },
  },
  {
    surface: SURFACE,
    state: "A long note",
    note: "One open note with a long about line and a long note that wraps inside the sheet.",
    replies: {
      [LIST_KEY]: openReply([
        note(
          32,
          "answer",
          LONG_ABOUT,
          LONG_NOTE,
          "2026-12-27T08:30:00.000Z",
        ),
      ]),
    },
  },
  {
    surface: SURFACE,
    state: "Settling one",
    settle: true,
    note: "One note whose Mark as settled button has been pressed and is waiting for the server.",
    replies: {
      [LIST_KEY]: openReply([
        note(33, "answer", "How many tiles are left?", "It counted the broken ones as whole.", "2026-12-27T10:00:00.000Z"),
      ]),
      "POST /api/feedback/33/close": { wait: true },
    },
  },
  {
    surface: SURFACE,
    state: "The server refused",
    settle: true,
    note: "The server refused to settle one note, with its words beside that note.",
    replies: {
      [LIST_KEY]: openReply([
        note(34, "job", "Fix the leaking tap", "The visit was marked done before it happened.", "2026-12-27T10:20:00.000Z"),
      ]),
      "POST /api/feedback/34/close": {
        status: 404,
        body: { error: "no such note" },
      },
    },
  },
  {
    surface: SURFACE,
    state: "Could not load",
    note: "The open notes could not be loaded, with the reason and Try again.",
    replies: {
      [LIST_KEY]: {
        status: 500,
        body: { error: "What you marked wrong could not be loaded." },
      },
    },
  },
  {
    surface: SURFACE,
    state: "Offline",
    note: "The Marked wrong sheet with no connection and a quiet disabled Try again.",
    replies: {
      [LIST_KEY]: { fail: true },
    },
  },
];
