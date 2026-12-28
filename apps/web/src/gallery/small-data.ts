// Shortcuts, the "This was wrong" note and the account sheet in every state, with made-up data.
//
// The account sheet in App.tsx is left out of small-entries.tsx: App.tsx exports only App and the Tab
// type, nothing that draws the account sheet, so its states are kept here for the about model tests
// and are not drawn by the gallery.

import { SHORTCUTS } from "../keys.ts";
import type { Shortcut } from "../keys.ts";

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

const RELEASE = "2026.12.20";
const LONG_RELEASE = "2026.12.20.workshop-build-20261220-rc1";

const LONG_SHORTCUTS: readonly Shortcut[] = [
  {
    id: "search",
    steps: [{ key: "k", mod: true }],
    description: "Open the command palette to search every note, decision and promise in the record",
  },
  {
    id: "today",
    steps: [{ key: "g" }, { key: "t" }],
    description: "Go to today and see what needs your yes, what is stuck and what is due next",
  },
  {
    id: "chat",
    steps: [{ key: "g" }, { key: "c" }],
    description: "Go to chat and ask a question about the family week plan or any other project",
  },
];

const SHORTCUTS_KEY = "GET /api/shortcuts";
const FEEDBACK_KEY = "POST /api/feedback";
const ABOUT_KEY = "GET /api/about";

function errorReply(status: number, message: string): Reply {
  return { status, body: { error: message } };
}

function shortcutsReply(shortcuts: readonly Shortcut[]): Reply {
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

/** A long made-up note near the limit, used to show the note field holding much more text. */
export const longFeedbackNote =
  "The note says the boiler visit is on Wednesday morning, but the letter from the builder says Thursday afternoon. The family week plan also still has the school run on both days and a dentist visit that was moved last week. Move the boiler visit to Thursday and add the school run to both days so the week is right.";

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
    state: "Long descriptions",
    note: "Three shortcuts with long descriptions that wrap to two lines on a phone.",
    replies: {
      [SHORTCUTS_KEY]: shortcutsReply(LONG_SHORTCUTS),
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
    state: "Closed",
    note: "The quiet This was wrong button before the note is opened.",
    replies: {
      [FEEDBACK_KEY]: feedbackSentReply(43),
    },
  },
  {
    surface: "This was wrong",
    state: "Empty",
    note: "The note is open with no words typed and its hint shown.",
    replies: {
      [FEEDBACK_KEY]: feedbackSentReply(44),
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
    state: "Long note",
    note: "The note is open with a long made-up note that fills the field near its limit.",
    replies: {
      [FEEDBACK_KEY]: feedbackSentReply(45),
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
    state: "Loading",
    note: "The account sheet while the running version is still on its way.",
    replies: {
      [ABOUT_KEY]: { wait: true },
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
    state: "No version set",
    note: "The account sheet with no release set and the record schema still shown.",
    replies: {
      [ABOUT_KEY]: { status: 200, body: { release: null, schema: 9 } },
    },
  },
  {
    surface: "Account",
    state: "Long release",
    note: "The account sheet with a long release name that wraps in the appearance sheet.",
    replies: {
      [ABOUT_KEY]: { status: 200, body: { release: LONG_RELEASE, schema: 9 } },
    },
  },
  {
    surface: "Account",
    state: "Large schema",
    note: "The account sheet with a very large record schema number.",
    replies: {
      [ABOUT_KEY]: { status: 200, body: { release: RELEASE, schema: Number.MAX_SAFE_INTEGER } },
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
  {
    surface: "Account",
    state: "Offline",
    note: "The account sheet with no connection, so no version line shows.",
    replies: {
      [ABOUT_KEY]: { fail: true },
    },
  },
];
