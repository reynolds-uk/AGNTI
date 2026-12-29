// Chat in every state, with made-up data relative to today.
import type { Item } from "../api.ts";
import type { AnswerSource } from "../answer.tsx";
import type { ChatProject, Said } from "../chat-store.ts";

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
  project?: ChatProject;
  replies: Record<string, Reply>;
}

export type ChatTurn = Said & { asked?: boolean };

const SURFACE = "Chat";
const MODEL = "local model";
// Made-up dates sit near the 20th of December 2026, written as ISO strings.
const LOADED_AT = new Date("2026-12-24T09:00:00.000Z");
const NOW_MS = LOADED_AT.getTime();
const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

function hoursAgo(hours: number): string {
  return new Date(NOW_MS - hours * HOUR_MS).toISOString();
}

function daysAgo(days: number): string {
  return new Date(NOW_MS - days * DAY_MS).toISOString();
}

function chatOn(): Reply {
  return { status: 200, body: { on: true, model: MODEL } };
}

const SUGGESTIONS = [
  {
    text: 'What is still to do on "Ring the builder about the garden room quote"?',
    about: "Ring the builder about the garden room quote",
  },
  {
    text: "Where did we get to on Kitchen refit?",
    about: "Kitchen refit",
  },
  {
    text: 'Why did we decide "Use a quartz worktop"?',
    about: "Use a quartz worktop",
  },
  {
    text: "Summarise Kitchen plan",
    about: "Kitchen plan",
  },
];

const PROJECT_SUGGESTIONS = [
  {
    text: 'What is still to do on "Fit the quartz worktop"?',
    about: "Fit the quartz worktop",
  },
  {
    text: "Where did we get to on Kitchen refit?",
    about: "Kitchen refit",
  },
  {
    text: 'Why did we decide "Use a quartz worktop"?',
    about: "Use a quartz worktop",
  },
  {
    text: "Summarise Kitchen plan",
    about: "Kitchen plan",
  },
];

function suggestionsReply(suggestions: typeof SUGGESTIONS): Reply {
  return { status: 200, body: { suggestions } };
}

const THREE_SOURCES: AnswerSource[] = [
  {
    n: 1,
    id: 101,
    kind: "decision",
    text: "Accept the roof quote from the joinery firm for the full repair.",
    origin: "said",
    source: { title: "Roof repair", locator: null, kind: "conversation" },
    passage: null,
    at: daysAgo(2),
  },
  {
    n: 2,
    id: 102,
    kind: "fact",
    text: "The roof quote includes the scaffold hire for two days.",
    origin: "inferred",
    source: { title: "Roof repair quotes", locator: "quotes.md, line 4", kind: "pack" },
    passage: "Scaffold hire is included for two working days.",
    at: daysAgo(5),
  },
  {
    n: 3,
    id: 103,
    kind: "note",
    text: "The roof quote does not include clearing the gutter.",
    origin: "checked",
    source: { title: "Roof repair notes", locator: "page 2", kind: "document" },
    passage: "Gutter clearance is priced separately.",
    at: hoursAgo(26),
  },
];

const THREE_SOURCE_ANSWER =
  "The joinery firm's quote is the one to accept [1]. It includes the scaffold hire for two days [2], but it leaves the gutter clearance out [3]. Ask them to add the gutter to the quote before the work starts.";

const FAMILY_SOURCE: AnswerSource = {
  n: 1,
  id: 104,
  kind: "commitment",
  text: "Keep Wednesday morning free for the boiler service.",
  origin: "said",
  source: { title: "Family week", locator: null, kind: "conversation" },
  passage: null,
  at: hoursAgo(20),
};

const KITCHEN_SOURCE: AnswerSource = {
  n: 1,
  id: 105,
  kind: "decision",
  text: "Use a quartz worktop for the kitchen.",
  origin: "said",
  source: { title: "Kitchen refit", locator: null, kind: "conversation" },
  passage: null,
  at: daysAgo(1),
};

const LONG_ANSWER = [
  "Here is a simple plan for the family's week, with the boiler visit on Wednesday as the fixed point [1]:",
  "",
  "- Monday: put the recycling out and check the bus times.",
  "- Tuesday: collect the shopping after work and pack the school bags.",
  "- Wednesday: stay in for the boiler service between 08:00 and 12:00.",
  "- Thursday: ring the builder about the garden room quote.",
  "- Friday: take the library books back before tea.",
  "",
  "A small checklist can be copied into a note:",
  "",
  "```",
  "Boiler visit: Wednesday morning",
  "School bags: Tuesday evening",
  "Library books: Friday [1]",
  "```",
  "",
  "The builder's quote for the garden room is still open, so ring on Thursday to confirm the start date.",
].join("\n");

const LONG_THREAD: ChatTurn[] = [
  {
    key: 1,
    text: "What did we decide about the roof quote?",
    kind: "note",
    state: "kept",
    asked: true,
    answer: {
      text: "Accept the joinery firm's quote [1].",
      sources: [THREE_SOURCES[0]],
      used: [1],
      writing: false,
      error: null,
    },
  },
  {
    key: 2,
    text: "Is scaffold hire part of the quote?",
    kind: "note",
    state: "kept",
    asked: true,
    answer: {
      text: "The quote includes scaffold hire for two days [2].",
      sources: [THREE_SOURCES[1]],
      used: [2],
      writing: false,
      error: null,
    },
  },
  {
    key: 3,
    text: "Does it include clearing the gutter?",
    kind: "note",
    state: "kept",
    asked: true,
    answer: {
      text: "The roof quote leaves the gutter clearance out [3]. Ask for it to be added before work starts.",
      sources: [THREE_SOURCES[2]],
      used: [3],
      writing: false,
      error: null,
    },
  },
  {
    key: 4,
    text: "When should I ring the builder?",
    kind: "note",
    state: "kept",
    asked: true,
    answer: {
      text: "Ring the builder on Thursday about the garden room quote.",
      sources: [],
      used: [],
      writing: false,
      error: null,
    },
  },
  {
    key: 5,
    text: "What is on for Wednesday?",
    kind: "note",
    state: "kept",
    asked: true,
    answer: {
      text: "Keep Wednesday morning free for the boiler service [1].",
      sources: [FAMILY_SOURCE],
      used: [1],
      writing: false,
      error: null,
    },
  },
  {
    key: 6,
    text: "Can you sum up the week?",
    kind: "note",
    state: "kept",
    asked: true,
    answer: {
      text: "Keep Wednesday morning for the boiler service [1], ring the builder on Thursday, and take the library books back on Friday.",
      sources: [FAMILY_SOURCE],
      used: [1],
      writing: false,
      error: null,
    },
  },
];

const KEPT_ID = 501;
const KEPT_TEXT =
  "Ring the builder on Thursday about the garden room quote and ask whether the scaffold hire is still included in the price.";
// The Undo window stays open for four minutes from when the gallery loads.
const KEPT_UNDO_MS = Date.now() + 4 * MINUTE_MS;

const KEPT_ITEM: Item = {
  id: KEPT_ID,
  kind: "note",
  text: KEPT_TEXT,
  origin: "said",
  passage: null,
  importedAt: hoursAgo(0.05),
  retractedAt: null,
  source: {
    title: "Family week notes and the garden room quote from the joinery firm",
    locator: null,
    kind: "conversation",
  },
};

const RICH_ANSWER = [
  "Three things matter most, and **price** is not one of them.",
  "## What to compare",
  "| Heat pump | Quiet? | Price | Service each year |\n|:--|:-:|--:|--:|\n| Harbour 8 | Yes | £7,450 | £180 |\n| Meadow Compact | *Mostly* | £6,900 | £210 |\n| Old Mill Pro with a longer name | No | £8,120 | £150 |",
  "1. **Noise.** Ask for the figure at one metre.\n\n   The number on the first page is often at three.\n2. **Size.** A survey should give:\n   - the heat each room loses\n   - the flow temperature, such as `45°C`\n3. **Who mends it.** See [the makers' list](https://pumps.example/makers) first.",
  "> The cheapest quote is the one that leaves something out.",
  "### A sum to try",
  "```python\ndef yearly(kwh, price=0.27, cop=3.4):\n    return round(kwh / cop * price, 2)  # pounds in a year, before the standing charge\n```",
].join("\n\n");

/** The made-up conversation kept on the device in each state, oldest turn first. */
export const conversations: Record<string, ChatTurn[]> = {
  "New conversation": [],
  "Empty, with suggestions": [],
  "Empty record": [],
  "Asking in a project": [],
  "Answer in a project": [
    {
      key: 1,
      text: "What did we agree about the worktop?",
      kind: "note",
      state: "kept",
      asked: true,
      answer: {
        text: "We agreed to use a quartz worktop [1].",
        sources: [KITCHEN_SOURCE],
        used: [1],
        writing: false,
        error: null,
      },
    },
  ],
  "Answer on its way": [
    {
      key: 1,
      text: "When is the boiler service booked for?",
      kind: "note",
      state: "kept",
      asked: true,
      answer: { text: "", sources: [], used: [], writing: true, error: null },
    },
  ],
  "Answer with three sources": [
    {
      key: 1,
      text: "What did we decide about the roof quote?",
      kind: "note",
      state: "kept",
      asked: true,
      answer: {
        text: THREE_SOURCE_ANSWER,
        sources: THREE_SOURCES,
        used: [1, 2, 3],
        writing: false,
        error: null,
      },
    },
  ],
  "Long answer with list and code": [
    {
      key: 1,
      text: "Can you put together a simple plan for the family's week around the boiler visit on Wednesday morning and the builder's quote for the garden room?",
      kind: "note",
      state: "kept",
      asked: true,
      answer: {
        text: LONG_ANSWER,
        sources: [FAMILY_SOURCE],
        used: [1],
        writing: false,
        error: null,
      },
    },
  ],
  "Answer from another AI": [
    {
      key: 1,
      text: "Which heat pump should I get?",
      kind: "note",
      state: "kept",
      asked: true,
      answer: {
        text: RICH_ANSWER,
        sources: [],
        used: [],
        writing: false,
        error: null,
        by: { name: "Harbour", notes: false },
        unseen: true,
      },
    },
  ],
  "A long thread": LONG_THREAD,
  "Answer marked unsupported": [
    {
      key: 1,
      text: "Did we agree to replace the kitchen worktop this month?",
      kind: "note",
      state: "kept",
      asked: true,
      answer: {
        text: "",
        sources: [],
        used: [],
        writing: false,
        error: "This answer is not supported by the notes in your record.",
      },
    },
  ],
  "No chat model": [
    {
      key: 1,
      text: "What did the electrician say about the hallway sockets?",
      kind: "note",
      state: "kept",
      asked: true,
      answer: {
        text: "",
        sources: [],
        used: [],
        writing: false,
        error: "The model is not running.",
      },
    },
  ],
  "Note kept with Undo": [
    {
      key: 1,
      text: KEPT_TEXT,
      kind: "note",
      state: "kept",
      item: KEPT_ITEM,
      undoUntil: KEPT_UNDO_MS,
    },
  ],
  "Composer at rest": [
    {
      key: 1,
      text: "Where is the spare key kept?",
      kind: "note",
      state: "kept",
      asked: true,
      answer: {
        text: "The spare key is kept in the kitchen drawer by the back door.",
        sources: [],
        used: [],
        writing: false,
        error: null,
      },
    },
  ],
  "Composer in use": [
    {
      key: 1,
      text: "When is the parcel being collected?",
      kind: "note",
      state: "kept",
      asked: true,
      answer: {
        text: "The parcel is collected on Tuesday afternoon.",
        sources: [],
        used: [],
        writing: false,
        error: null,
      },
    },
  ],
  Offline: [],
};

export const states: GalleryState[] = [
  {
    surface: SURFACE,
    state: "New conversation",
    note: "A new conversation with nothing said yet, while Chat and its questions load.",
    replies: {
      "GET /api/chat": { wait: true },
      "GET /api/chat/suggestions": { wait: true },
    },
  },
  {
    surface: SURFACE,
    state: "Empty, with suggestions",
    note: "An empty Chat with four questions from the record to tap and send.",
    replies: {
      "GET /api/chat": chatOn(),
      "GET /api/chat/suggestions": suggestionsReply(SUGGESTIONS),
    },
  },
  {
    surface: SURFACE,
    state: "Empty record",
    note: "An empty Chat with nothing in the record yet, saying so and offering two rows to add a note or load the sample project.",
    replies: {
      "GET /api/chat": chatOn(),
      "GET /api/chat/suggestions": suggestionsReply([]),
    },
  },
  {
    surface: SURFACE,
    state: "Asking in a project",
    project: { id: 1, name: "Kitchen refit" },
    note: "An empty Chat asking inside Kitchen refit, with the project line above the composer.",
    replies: {
      "GET /api/chat": chatOn(),
      "GET /api/chat/suggestions": suggestionsReply(PROJECT_SUGGESTIONS),
    },
  },
  {
    surface: SURFACE,
    state: "Answer on its way",
    note: "A question sent, with the answer still being written and Stop ready.",
    replies: {
      "GET /api/chat": chatOn(),
      "POST /api/chat": { wait: true },
    },
  },
  {
    surface: SURFACE,
    state: "Answer with three sources",
    note: "A finished answer about the roof quote that cites three notes, with their sources beside it on a desk.",
    replies: {
      "GET /api/chat": chatOn(),
    },
  },
  {
    surface: SURFACE,
    state: "Answer in a project",
    project: { id: 1, name: "Kitchen refit" },
    note: "An answer given inside Kitchen refit, with the project line above the composer.",
    replies: {
      "GET /api/chat": chatOn(),
    },
  },
  {
    surface: SURFACE,
    state: "Long answer with list and code",
    note: "A long question that wraps, and a longer answer about the family's week with a list and a code block.",
    replies: {
      "GET /api/chat": chatOn(),
    },
  },
  {
    surface: SURFACE,
    state: "Answer from another AI",
    note: "An AI that cannot see the notes, asked after another one, with a heading, a table, lists, a quote, a link and code.",
    replies: {
      "GET /api/chat": { status: 200, body: { on: true, model: "harbour-large", limit: 60000, ai: { name: "Harbour", outside: true, notes: false } } },
    },
  },
  {
    surface: SURFACE,
    state: "A long thread",
    lead: true,
    note: "Six exchanges back and forth, with the newest one at the bottom and their sources beside them on a desk.",
    replies: {
      "GET /api/chat": chatOn(),
    },
  },
  {
    surface: SURFACE,
    state: "Answer marked unsupported",
    note: "An answer the check marked as unsupported, with its plain reason and Try again.",
    replies: {
      "GET /api/chat": chatOn(),
    },
  },
  {
    surface: SURFACE,
    state: "No chat model",
    note: "No chat model is set, so a calm line points to System before anything is sent and a question's answer stopped because the model is not running.",
    replies: {
      "GET /api/chat": {
        status: 200,
        body: { on: false, reason: "Chat needs a model server running on this machine, with one of its models chosen. AGNTI looks for it at http://127.0.0.1:11434." },
      },
      "POST /api/chat": {
        status: 200,
        body: {
          type: "error",
          kind: "unreachable",
          message: "The model is not running.",
        },
      },
    },
  },
  {
    surface: SURFACE,
    state: "Note kept with Undo",
    note: "A note kept in the record, with Undo ready for the next few minutes.",
    replies: {
      "GET /api/chat": chatOn(),
      "POST /api/records": {
        status: 201,
        body: {
          item: KEPT_ITEM,
          undoUntil: new Date(KEPT_UNDO_MS).toISOString(),
        },
      },
      "POST /api/records/501/undo": {
        status: 200,
        body: { undone: true },
      },
    },
  },
  {
    surface: SURFACE,
    state: "Composer at rest",
    note: "An empty composer at rest: one quiet line with the field and the send button, before the kinds appear.",
    replies: {
      "GET /api/chat": chatOn(),
    },
  },
  {
    surface: SURFACE,
    state: "Composer in use",
    note: "The composer in use, with its field focused and the row of kinds open under it.",
    replies: {
      "GET /api/chat": chatOn(),
    },
  },
  {
    surface: SURFACE,
    state: "Offline",
    note: "The Chat screen with no connection, keeping what is typed in the box.",
    replies: {
      "GET /api/chat": { fail: true },
    },
  },
];
