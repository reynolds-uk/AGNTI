// The Choose notes sheet in every state, with made-up notes and replies.
import { MAX_NOTES, noteFromHit } from "../job-notes-model.ts";
import type { ChosenNote } from "../job-notes-model.ts";
import type { Hit } from "../api.ts";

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

const NOW_MS = Date.parse("2026-12-20T09:00:00.000Z");

function daysAgo(days: number): string {
  return new Date(NOW_MS - days * 24 * 60 * 60_000).toISOString();
}

function hit(id: number, kind: Hit["item"]["kind"], text: string, title: string, days: number): Hit {
  return {
    item: {
      id,
      kind,
      text,
      origin: "said",
      passage: null,
      importedAt: daysAgo(days),
      retractedAt: null,
      source: { title, locator: null, kind: "conversation" },
    },
    match: "words",
  };
}

/** The made-up notes about a boiler that the sheet finds. */
export const BOILER_HITS: Hit[] = [
  hit(412, "fact", "The boiler was fitted in 2014 and its guarantee ended in 2024.", "Boiler handbook", 5),
  hit(398, "note", "The engineer said the boiler pressure drops because the expansion vessel is worn.\nHe can fit a new one in an hour.", "Said in AGNTI", 4),
  hit(371, "decision", "Service the boiler every September, before the heating goes on.", "House plan", 3),
  hit(365, "commitment", "Ring the heating firm about a quote for a new boiler.", "Said in AGNTI", 2),
  hit(340, "note", "Two quotes so far for a new boiler: one with a ten-year guarantee, one with seven.", "Heating quotes", 1),
];

const LONG_HITS: Hit[] = [
  hit(501, "note", "The survey says the north wall of the garden room needs new lead flashing where it meets the old brickwork, and that the gutter above it should be moved along by half a metre before anyone paints", "Garden room survey, second visit, with the photographs and the builder's notes", 5),
  hit(502, "note", `Everything the surveyor sent about the garden room.\n${"One more line about the damp in the garden room. ".repeat(420)}`, "Garden room survey", 4),
];

const MANY_HITS: Hit[] = Array.from({ length: 20 }, (_, index) => hit(
  600 + index,
  index % 3 === 0 ? "decision" : index % 3 === 1 ? "note" : "fact",
  `Kitchen refit, note ${index + 1}: ${["the worktop is oak", "the sink stays by the window", "the fitter starts on a Monday", "the tiles are matt white"][index % 4]}.`,
  "Kitchen refit",
  1 + (index % 5),
));

const TEN_CHOSEN: ChosenNote[] = MANY_HITS.slice(0, MAX_NOTES).map(noteFromHit);

export interface ChooseStart {
  chosen: ChosenNote[];
  query?: string;
}

/** What is chosen, and what is searched for, as each state's sheet opens. */
export const starts: Record<string, ChooseStart> = {
  "Nothing typed": { chosen: [] },
  "Nothing typed, three chosen": { chosen: BOILER_HITS.slice(0, 3).map(noteFromHit) },
  Searching: { chosen: [], query: "boiler" },
  "Notes found, two ticked": { chosen: [BOILER_HITS[0], BOILER_HITS[1]].map(noteFromHit), query: "boiler" },
  "Ten chosen": { chosen: TEN_CHOSEN, query: "kitchen" },
  "Long notes": { chosen: [], query: "garden room" },
  "Nothing found": { chosen: [], query: "lighthouse" },
  "Couldn't search": { chosen: [], query: "boiler" },
  Offline: { chosen: BOILER_HITS.slice(0, 1).map(noteFromHit) },
};

const SEARCH = "GET /api/search";

function found(hits: Hit[]): Record<string, Reply> {
  return { [SEARCH]: { status: 200, body: { hits } } };
}

export const states: GalleryState[] = [
  {
    surface: "Choose notes",
    state: "Nothing typed",
    note: "The sheet as it opens, with nothing chosen and one line on what to do.",
    replies: found(BOILER_HITS),
  },
  {
    surface: "Choose notes",
    state: "Nothing typed, three chosen",
    note: "Opened again with three notes chosen, so one can be unticked without a search.",
    replies: found(BOILER_HITS),
  },
  {
    surface: "Choose notes",
    state: "Searching",
    note: "The sheet while the record is being searched.",
    replies: { [SEARCH]: { wait: true } },
  },
  {
    surface: "Choose notes",
    state: "Notes found, two ticked",
    lead: true,
    note: "Five notes found, two of them ticked, with the count beside Done.",
    replies: found(BOILER_HITS),
  },
  {
    surface: "Choose notes",
    state: "Ten chosen",
    note: "Ten notes are ticked, so the others can't be until one is taken out.",
    replies: found(MANY_HITS),
  },
  {
    surface: "Choose notes",
    state: "Long notes",
    note: "A long note is cut to two lines, and one too long for a job to read says so.",
    replies: found(LONG_HITS),
  },
  {
    surface: "Choose notes",
    state: "Nothing found",
    note: "No note matches the word, and the sheet says confidential notes are never listed.",
    replies: found([]),
  },
  {
    surface: "Choose notes",
    state: "Couldn't search",
    note: "The Record machine could not run the search, with Try again.",
    replies: { [SEARCH]: { status: 500, body: { error: "The Record machine did not answer." } } },
  },
  {
    surface: "Choose notes",
    state: "Offline",
    note: "The device has no connection, and what was chosen stays chosen.",
    replies: { [SEARCH]: { fail: true } },
  },
];
