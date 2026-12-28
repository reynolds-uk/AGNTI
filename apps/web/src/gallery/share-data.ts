// Sharing a note to AGNTI in every state, with made-up words and replies.
import type { Item } from "../api.ts";
import type { ShareWords } from "../share-model.ts";

interface GalleryReply {
  status: number;
  body: unknown;
}

type Reply = GalleryReply | { fail: true } | { wait: true };

export interface ShareGalleryState {
  surface: string;
  state: string;
  note?: string;
  lead?: boolean;
  replies: Record<string, Reply>;
  words: ShareWords;
  /** True for the sign-in screen the app shows while signed out with a share waiting. */
  signedOut?: boolean;
  /** True when the gallery presses Keep once to reach this state, as a person would. */
  keep?: boolean;
}

const SURFACE = "Share to AGNTI";
const LOADED_AT = "2026-12-20T10:00:00.000Z";
const PROJECTS_REPLY: Reply = {
  status: 200,
  body: {
    projects: [
      { id: 3, name: "Kitchen refit", life: "work" },
      { id: 7, name: "Half-term week", life: "personal" },
    ],
  },
};
// The undo window stays open for five minutes from when the gallery loads.
const UNDO_UNTIL = new Date(Date.now() + 5 * 60_000).toISOString();

const SHORT_NOTE = "Order two boxes of the grey kitchen tiles for Friday.";
const SAVED_NOTE = "Ring the plumber about the leak under the kitchen sink.";
const LONG_NOTE = [
  "Write down the measurements for the kitchen worktop and the hall tiles before the joiner arrives.",
  "The worktop is 240 centimetres along the sink wall and 120 centimetres across the window return.",
  "The hall tiles run from the front door to the kitchen step and need two boxes of grout.",
  "Collect the spare tiles from the timber yard on Thursday morning before the shop closes.",
  "Ring the plumber about the leak under the kitchen sink and ask when the valve can be replaced.",
  "Send the revised quote to the joinery firm and confirm the scaffold delivery for Monday.",
].join("\n");
const TOO_LONG_NOTE =
  "The joiner needs the measurements for the kitchen worktop, the hall tiles and the cupboard doors before Friday. "
    .repeat(300);

function words(input: { title?: string; text?: string; url?: string }): ShareWords {
  return { title: input.title ?? "", text: input.text ?? "", url: input.url ?? "" };
}

function itemFor(id: number, text: string): Item {
  return {
    id,
    kind: "note",
    text,
    origin: "said",
    passage: null,
    importedAt: LOADED_AT,
    retractedAt: null,
    source: { title: "Said in AGNTI", locator: null, kind: "conversation" },
  };
}

function savedReply(text: string, id: number): Reply {
  return {
    status: 201,
    body: {
      item: itemFor(id, text),
      undoUntil: UNDO_UNTIL,
    },
  };
}

export const states: ShareGalleryState[] = [
  {
    surface: SURFACE,
    state: "A short note",
    note: "A short note shared from another app, with only its words and no address.",
    words: words({ text: SHORT_NOTE }),
    replies: {
      "GET /api/projects": PROJECTS_REPLY,
    },
  },
  {
    surface: SURFACE,
    state: "A long note",
    note: "A long note shared from another app, filling the field but still under the limit.",
    words: words({ text: LONG_NOTE }),
    replies: {
      "GET /api/projects": PROJECTS_REPLY,
    },
  },
  {
    surface: SURFACE,
    state: "Too long to keep",
    note: "Shared text past 20,000 characters, so the screen says how long a note may be.",
    words: words({ text: TOO_LONG_NOTE, url: "https://example.test/notes" }),
    replies: {},
  },
  {
    surface: SURFACE,
    state: "A link with a title",
    lead: true,
    note: "A page link shared with its title, so the title is kept and the address shows as its source.",
    words: words({
      title: "Larch cladding for the garden room",
      url: "https://example.test/cladding",
    }),
    replies: {
      "GET /api/projects": PROJECTS_REPLY,
    },
  },
  {
    surface: SURFACE,
    state: "Nothing usable was shared",
    note: "The share sheet sent nothing usable, so the screen says what can be shared.",
    words: words({ title: "   ", text: " \n ", url: "ftp://example.test/not-a-web-page" }),
    replies: {},
  },
  {
    surface: SURFACE,
    state: "Signed out",
    note: "The app is signed out, so it asks for the sign-in code from the data folder.",
    words: words({ text: "Book the scaffold for Thursday morning." }),
    signedOut: true,
    replies: {
      "GET /api/session": { status: 200, body: { signedIn: false } },
    },
  },
  {
    surface: SURFACE,
    state: "Saving",
    note: "The note is on its way to the Record machine and the Keep button waits.",
    words: words({ text: "The tile shop has two boxes of the grey tiles in stock for £48." }),
    keep: true,
    replies: {
      "GET /api/projects": PROJECTS_REPLY,
      "POST /api/records": { wait: true },
    },
  },
  {
    surface: SURFACE,
    state: "Saved",
    note: "The note is kept and the screen says so, with Undo and a way to open the item.",
    words: words({ text: SAVED_NOTE }),
    keep: true,
    replies: {
      "GET /api/projects": PROJECTS_REPLY,
      "POST /api/records": savedReply(SAVED_NOTE, 61),
    },
  },
  {
    surface: SURFACE,
    state: "The server refused it",
    note: "The Record machine refused the note, showing its reason and keeping the words in the field.",
    words: words({ text: "The customer would like the work finished before Easter." }),
    keep: true,
    replies: {
      "GET /api/projects": PROJECTS_REPLY,
      "POST /api/records": {
        status: 400,
        body: { error: "The note could not be saved. Try again." },
      },
    },
  },
  {
    surface: SURFACE,
    state: "Offline",
    note: "The phone has no connection, so Keep is off and says you're offline.",
    words: words({ text: "Order the worktop from the timber yard." }),
    replies: {
      "GET /api/projects": PROJECTS_REPLY,
      "POST /api/records": { fail: true },
    },
  },
];
