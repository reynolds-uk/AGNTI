// Shortcuts, the "This was wrong" note and the account sheet in every state, with made-up data.
//
// The account sheet in App.tsx is left out of small-entries.tsx: App.tsx exports only App and the Tab
// type, nothing that draws the account sheet, so its two states are kept here for the about model tests
// and are not drawn by the gallery.

import { SHORTCUTS } from "../keys.ts";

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

const LOADED_AT = new Date();
const TWO = (value: number) => String(value).padStart(2, "0");
const RELEASE = `${LOADED_AT.getUTCFullYear()}.${TWO(LOADED_AT.getUTCMonth() + 1)}.${TWO(LOADED_AT.getUTCDate())}`;

const SHORTCUTS_KEY = "GET /api/shortcuts";
const FEEDBACK_KEY = "POST /api/feedback";
const ABOUT_KEY = "GET /api/about";

function errorReply(status: number, message: string): Reply {
  return { status, body: { error: message } };
}

function shortcutsReply(shortcuts: typeof SHORTCUTS): Reply {
  return { status: 200, body: { shortcuts } };
}

function feedbackSentReply(id: number): Reply {
  return { status: 201, body: { id } };
}

/** The made-up note a small building firm's week turns on, used by the feedback states and entries. */
export const feedback = {
  kind: "answer",
  about: "the family week plan",
  note: "It says the boiler visit is on Wednesday, but the letter from the builder says Thursday.",
} as const;

export const states: GalleryState[] = [
  {
    surface: "Shortcuts",
    state: "Loading",
    note: "The shortcuts sheet while its list is on its way.",
    replies: {
      [SHORTCUTS_KEY]: { wait: true },
    },
  },
  {
    surface: "Shortcuts",
    state: "Empty",
    note: "No shortcuts are set up, with the Close action ready.",
    replies: {
      [SHORTCUTS_KEY]: shortcutsReply([]),
    },
  },
  {
    surface: "Shortcuts",
    state: "One",
    note: "One shortcut listed, for finding a note in the record.",
    replies: {
      [SHORTCUTS_KEY]: shortcutsReply(SHORTCUTS.slice(0, 1)),
    },
  },
  {
    surface: "Shortcuts",
    state: "Many",
    lead: true,
    note: "The full list of shortcuts a small building firm uses on a desk.",
    replies: {
      [SHORTCUTS_KEY]: shortcutsReply(SHORTCUTS),
    },
  },
  {
    surface: "Shortcuts",
    state: "Error",
    note: "The shortcuts could not be loaded, with Try again ready.",
    replies: {
      [SHORTCUTS_KEY]: errorReply(500, "The shortcuts could not be loaded."),
    },
  },
  {
    surface: "Shortcuts",
    state: "Offline",
    note: "The shortcuts sheet with no connection.",
    replies: {
      [SHORTCUTS_KEY]: { fail: true },
    },
  },
  {
    surface: "This was wrong",
    state: "Ready",
    note: "The note is open with a draft about the family week plan.",
    replies: {
      [FEEDBACK_KEY]: feedbackSentReply(41),
    },
  },
  {
    surface: "This was wrong",
    state: "Sending",
    note: "The note for the family week plan is on its way.",
    replies: {
      [FEEDBACK_KEY]: { wait: true },
    },
  },
  {
    surface: "This was wrong",
    state: "Sent",
    lead: true,
    note: "The note has been sent and kept in the record.",
    replies: {
      [FEEDBACK_KEY]: feedbackSentReply(42),
    },
  },
  {
    surface: "This was wrong",
    state: "Refused",
    note: "The Record machine refused the note, with its reason and Try again.",
    replies: {
      [FEEDBACK_KEY]: errorReply(400, "The note could not be kept. Try again later."),
    },
  },
  {
    surface: "This was wrong",
    state: "Offline",
    note: "The note button with no connection.",
    replies: {
      [FEEDBACK_KEY]: { fail: true },
    },
  },
  {
    surface: "Account",
    state: "With version",
    lead: true,
    note: "The account sheet with the release and record schema from the Record machine.",
    replies: {
      [ABOUT_KEY]: { status: 200, body: { release: RELEASE, schema: 9 } },
    },
  },
  {
    surface: "Account",
    state: "Without version",
    note: "The account sheet when the version could not be loaded, so no version line shows.",
    replies: {
      [ABOUT_KEY]: errorReply(500, "The version could not be loaded."),
    },
  },
];
