// The Add a note sheet in every state, with made-up projects, drafts and replies.
import { checkCapture } from "../capture-model.ts";
import type { CaptureDraft } from "../capture-model.ts";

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

interface GalleryProject {
  id: number;
  name: string;
  life: "work" | "personal";
}

// Made-up dates sit near the 20th of December 2026.
const LOADED_AT = new Date("2026-12-20T10:00:00.000Z");
const PROMISE_DUE = "2026-12-23";
const LONG_PROJECT_NAME =
  "Repaint the front room, hall, stairs and landing before the family visit";
const TOO_LONG_TEXT =
  "Write down the measurements for the kitchen worktop and the hall tiles before the joiner arrives. "
    .repeat(300);

export const projects: GalleryProject[] = [
  { id: 3, name: "Kitchen refit", life: "work" },
  { id: 7, name: "Half-term week", life: "personal" },
];

const PROJECTS_REPLY: Reply = { status: 200, body: { projects } };

function project(id: number): { id: number; name: string } {
  const found = projects.find((item) => item.id === id) ?? projects[0];
  return { id: found.id, name: found.name };
}

function draft(input: {
  text: string;
  kind?: CaptureDraft["kind"];
  projectId?: number | null;
  projectName?: string;
  due?: string;
}): CaptureDraft {
  let projectId: number | null;
  let projectName: string;
  if (input.projectId === null) {
    projectId = null;
    projectName = "";
  } else if (input.projectName !== undefined) {
    projectId = input.projectId ?? 3;
    projectName = input.projectName;
  } else {
    const chosen = project(input.projectId ?? 3);
    projectId = chosen.id;
    projectName = chosen.name;
  }
  return {
    text: input.text,
    kind: input.kind ?? "note",
    projectId,
    projectName,
    due: input.due ?? "",
  };
}

export const drafts: Record<string, CaptureDraft> = {
  Empty: draft({ text: "" }),
  "Typing a decision": draft({
    text: "Use the grey tiles for the kitchen floor.",
    kind: "decision",
  }),
  "Typing a promise with a due day": draft({
    text: "Ring the joiner about the worktop template",
    kind: "promise",
    due: PROMISE_DUE,
  }),
  "Promise without a due day": draft({
    text: "Ring the tiler to confirm the start date.",
    kind: "promise",
  }),
  "Note past the limit": draft({ text: TOO_LONG_TEXT }),
  Saving: draft({ text: "The tile shop has two boxes of the grey tiles in stock for £48." }),
  "Saved with Undo": draft({ text: "Book the scaffold for Thursday morning." }),
  "Saved to your record": draft({
    text: "Collect the spare tiles from the timber yard for £36.",
    projectId: null,
  }),
  "Long project name": draft({
    text: "Order the masking tape and the dust sheets for Monday.",
    projectId: 9,
    projectName: LONG_PROJECT_NAME,
  }),
  Refused: draft({ text: "The customer would like the work finished before Easter." }),
  Offline: draft({ text: "Order the worktop from the timber yard." }),
};

/** Older tests and the gallery's other surfaces call these forms; the drafts are the same thing. */
export const forms = drafts;

function itemFor(state: string, text: string, id: number): Record<string, unknown> {
  const source = drafts[state];
  const kind = source?.kind === "promise" ? "commitment"
    : source?.kind === "decision" ? "decision"
      : source?.kind === "fact" ? "fact" : "note";
  return {
    id,
    kind,
    text,
    origin: "said",
    passage: null,
    importedAt: LOADED_AT.toISOString(),
    retractedAt: null,
    source: { title: "Said in AGNTI", locator: null, kind: "conversation" },
  };
}

function savedReply(state: string, id: number): Reply {
  const source = drafts[state] ?? draft({ text: "A note" });
  const checked = checkCapture(source, LOADED_AT);
  const text = checked.ok ? checked.body.text : source.text;
  return {
    status: 201,
    body: {
      item: itemFor(state, text, id),
      undoUntil: new Date(LOADED_AT.getTime() + 300_000).toISOString(),
    },
  };
}

function undoneReply(): Reply {
  return { status: 200, body: { undone: true } };
}

export const states: GalleryState[] = [
  {
    surface: "Add a note",
    state: "Empty",
    note: "The sheet with nothing typed yet, on the last project used.",
    replies: {
      "GET /api/projects": PROJECTS_REPLY,
      "POST /api/records": { status: 400, body: { error: "Text must be 1 to 20,000 characters" } },
    },
  },
  {
    surface: "Add a note",
    state: "Typing a decision",
    note: "A decision chosen and its note typed, with no due day to fill in.",
    replies: {
      "GET /api/projects": PROJECTS_REPLY,
      "POST /api/records": savedReply("Typing a decision", 41),
    },
  },
  {
    surface: "Add a note",
    state: "Typing a promise with a due day",
    note: "A promise with its due day chosen, shown in words under the field.",
    replies: {
      "GET /api/projects": PROJECTS_REPLY,
      "POST /api/records": savedReply("Typing a promise with a due day", 42),
    },
  },
  {
    surface: "Add a note",
    state: "Promise without a due day",
    note: "A promise with no due day chosen, so the sheet asks for one and Save is off.",
    replies: {
      "GET /api/projects": PROJECTS_REPLY,
      "POST /api/records": {
        status: 400,
        body: { error: "Choose a due day for the promise." },
      },
    },
  },
  {
    surface: "Add a note",
    state: "Note past the limit",
    note: "A note well past 20,000 characters, so the sheet asks for it to be kept under the limit.",
    replies: {
      "GET /api/projects": PROJECTS_REPLY,
      "POST /api/records": { status: 400, body: { error: "Text must be 1 to 20,000 characters" } },
    },
  },
  {
    surface: "Add a note",
    state: "Saving",
    note: "The sheet while the note is on its way to the Record machine.",
    replies: {
      "GET /api/projects": PROJECTS_REPLY,
      "POST /api/records": { wait: true },
    },
  },
  {
    surface: "Add a note",
    state: "Saved with Undo",
    lead: true,
    note: "The note is saved, with a quiet Saved to Kitchen refit line and Undo for ten seconds.",
    replies: {
      "GET /api/projects": PROJECTS_REPLY,
      "POST /api/records": savedReply("Saved with Undo", 43),
      "POST /api/records/43/undo": undoneReply(),
    },
  },
  {
    surface: "Add a note",
    state: "Saved to your record",
    note: "The note is saved with no project chosen, so the line says Saved to your record with Undo.",
    replies: {
      "GET /api/projects": PROJECTS_REPLY,
      "POST /api/records": savedReply("Saved to your record", 44),
      "POST /api/records/44/undo": undoneReply(),
    },
  },
  {
    surface: "Add a note",
    state: "Long project name",
    note: "The note is saved to a project whose long name wraps beside Undo.",
    replies: {
      "GET /api/projects": PROJECTS_REPLY,
      "POST /api/records": savedReply("Long project name", 45),
      "POST /api/records/45/undo": undoneReply(),
    },
  },
  {
    surface: "Add a note",
    state: "Refused",
    note: "The Record machine refused the note, with its reason and the text still here.",
    replies: {
      "GET /api/projects": PROJECTS_REPLY,
      "POST /api/records": {
        status: 400,
        body: { error: "The note could not be saved. Try again." },
      },
    },
  },
  {
    surface: "Add a note",
    state: "Offline",
    note: "The sheet with no connection, saying plainly that it cannot save and keeping the text.",
    replies: {
      "GET /api/projects": { fail: true },
      "POST /api/records": { fail: true },
    },
  },
];
