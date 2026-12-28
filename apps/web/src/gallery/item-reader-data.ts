// The item reader in every state, with made-up items of a small building firm's record.
import { ITEM_HISTORY_ERROR_REASON } from "../item-history-model.ts";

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
  openHistory?: boolean;
  correct?: "open" | "edit" | "refuse" | "move";
  correctText?: string;
  correctProjectId?: number;
  checked?: "done" | "refuse";
}

type Kind = "fact" | "decision" | "commitment" | "note";

interface ItemRef {
  id: number;
  kind: Kind;
  text: string;
  importedAt: string;
}

interface ItemProject {
  id: number;
  name: string;
  life: "work" | "personal";
}

interface RecordItem {
  id: number;
  projectId: number | null;
  kind: Kind;
  text: string;
  origin: "said" | "inferred" | "checked";
  passage: string | null;
  eventDate: string | null;
  validFrom: string;
  validUntil: string | null;
  lastChecked: string | null;
  importedAt: string;
  supersededBy: number | null;
  confidential: boolean;
  retractedAt: string | null;
  source: {
    id: number;
    kind: string;
    title: string;
    locator: string | null;
    contentHash: string | null;
    sourceDate: string | null;
    importedAt: string;
  };
}

// Made-up dates sit near the 20th of December 2026, written as ISO strings.
const LOADED_AT = new Date("2026-12-24T10:00:00.000Z");
const NOW_MS = LOADED_AT.getTime();
const HOUR_MS = 60 * 60_000;

function hoursAgo(hours: number): string {
  return new Date(NOW_MS - hours * HOUR_MS).toISOString();
}

function daysAgo(days: number): string {
  return hoursAgo(days * 24);
}

function dateDaysFromToday(days: number): string {
  const date = new Date(
    Date.UTC(LOADED_AT.getUTCFullYear(), LOADED_AT.getUTCMonth(), LOADED_AT.getUTCDate() + days),
  );
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

function noteItem(input: {
  id: number;
  kind?: Kind;
  text: string;
  projectId: number | null;
  importedAt: string;
  sourceTitle: string;
  sourceKind?: string;
  sourceLocator?: string | null;
  origin?: "said" | "inferred" | "checked";
  passage?: string | null;
  eventDate?: string | null;
  validUntil?: string | null;
  lastChecked?: string | null;
  supersededBy?: number | null;
  confidential?: boolean;
  retractedAt?: string | null;
}): RecordItem {
  return {
    id: input.id,
    projectId: input.projectId,
    kind: input.kind ?? "note",
    text: input.text,
    origin: input.origin ?? "said",
    passage: input.passage ?? null,
    eventDate: input.eventDate ?? null,
    validFrom: input.importedAt,
    validUntil: input.validUntil ?? null,
    lastChecked: input.lastChecked ?? null,
    importedAt: input.importedAt,
    supersededBy: input.supersededBy ?? null,
    confidential: input.confidential ?? false,
    retractedAt: input.retractedAt ?? null,
    source: {
      id: input.id + 500,
      kind: input.sourceKind ?? "conversation",
      title: input.sourceTitle,
      locator: input.sourceLocator ?? null,
      contentHash: null,
      sourceDate: null,
      importedAt: input.importedAt,
    },
  };
}

const GARDEN_PROJECT: ItemProject = { id: 7, name: "Garden room", life: "work" };
const ROOF_PROJECT: ItemProject = {
  id: 8,
  name: "Roof repair and the long garden room quote for the whole summer",
  life: "work",
};
const KITCHEN_PROJECT: ItemProject = { id: 6, name: "Kitchen", life: "personal" };
const ALL_PROJECTS = [GARDEN_PROJECT, ROOF_PROJECT];

const NOTE_ITEM = noteItem({
  id: 302,
  text: "The oak bench is ready to collect from the timber yard on Friday morning.",
  projectId: GARDEN_PROJECT.id,
  importedAt: daysAgo(1),
  sourceTitle: "Call with the joiner",
  sourceLocator: "Phone call",
  eventDate: dateDaysFromToday(1),
  lastChecked: hoursAgo(20),
});

const LONG_SOURCE_ITEM = noteItem({
  id: 303,
  kind: "fact",
  text: "The scaffold hire is included in the roof quote for two working days, but clearing the gutter and the old felt is priced separately.",
  projectId: ROOF_PROJECT.id,
  importedAt: daysAgo(2),
  sourceTitle: "Quotes and measurements for the roof repair, the garden room and the long hallway",
  sourceKind: "pack",
  sourceLocator: "quotes-and-measurements-for-the-roof-repair-and-garden-room.md, line 42",
  origin: "checked",
  passage: "Scaffold hire is included for two working days. Clearing the gutters, removing the old felt and disposing of the waste are priced separately and are not part of the fixed quote.",
  eventDate: dateDaysFromToday(-2),
  lastChecked: daysAgo(1),
});

const BIRCH_ITEM = noteItem({
  id: 305,
  kind: "decision",
  text: "Use birch cladding on the garden room instead of cedar.",
  projectId: GARDEN_PROJECT.id,
  importedAt: hoursAgo(5),
  sourceTitle: "Garden room plan",
  sourceLocator: "Page 4",
  eventDate: dateDaysFromToday(-1),
});

const REPLACEMENT: ItemRef = {
  id: BIRCH_ITEM.id,
  kind: BIRCH_ITEM.kind,
  text: BIRCH_ITEM.text,
  importedAt: BIRCH_ITEM.importedAt,
};

const OLD_DECISION: ItemRef = {
  id: 304,
  kind: "decision",
  text: "Use cedar cladding on the garden room.",
  importedAt: daysAgo(4),
};

const SUPERSEDED_ITEM = noteItem({
  id: 304,
  kind: "decision",
  text: OLD_DECISION.text,
  projectId: GARDEN_PROJECT.id,
  importedAt: OLD_DECISION.importedAt,
  sourceTitle: "Garden room plan",
  sourceLocator: "Page 3",
  validUntil: REPLACEMENT.importedAt,
  supersededBy: REPLACEMENT.id,
});

const CONFIDENTIAL_ITEM = noteItem({
  id: 309,
  text: "The revised quote for the porch door is £1,240, and the firm asked for it to stay private until the contract is signed.",
  projectId: GARDEN_PROJECT.id,
  importedAt: daysAgo(1),
  sourceTitle: "Call about the porch quote",
  sourceLocator: "Phone call",
  eventDate: dateDaysFromToday(-1),
  confidential: true,
});

const RETRACTED_ITEM = noteItem({
  id: 310,
  kind: "fact",
  text: "The scaffold hire costs £45 a day from the timber yard.",
  projectId: ROOF_PROJECT.id,
  importedAt: daysAgo(3),
  sourceTitle: "Scaffold quote",
  sourceLocator: "Email from the hire yard",
  origin: "checked",
  lastChecked: daysAgo(2),
  retractedAt: hoursAgo(4),
});

function refOf(item: RecordItem): ItemRef {
  return { id: item.id, kind: item.kind, text: item.text, importedAt: item.importedAt };
}

const VERSION_A_OLD = noteItem({
  id: 311,
  kind: "decision",
  text: "Use cedar cladding on the garden room.",
  projectId: GARDEN_PROJECT.id,
  importedAt: daysAgo(6),
  sourceTitle: "Garden room plan",
  sourceLocator: "Page 2",
  validUntil: daysAgo(4),
  supersededBy: 312,
});

const VERSION_A_MIDDLE = noteItem({
  id: 312,
  kind: "note",
  text: "The cedar cladding quote is held until Friday.",
  projectId: GARDEN_PROJECT.id,
  importedAt: daysAgo(4),
  sourceTitle: "Call with the joiner",
  sourceLocator: "Phone call",
  validUntil: daysAgo(1),
  supersededBy: 313,
});

const VERSION_A_NEW = noteItem({
  id: 313,
  kind: "decision",
  text: "Use birch cladding on the garden room instead of cedar.",
  projectId: GARDEN_PROJECT.id,
  importedAt: daysAgo(1),
  sourceTitle: "Garden room plan",
  sourceLocator: "Page 4",
  eventDate: dateDaysFromToday(-2),
});

const VERSION_A_OLD_REF = refOf(VERSION_A_OLD);
const VERSION_A_MIDDLE_REF = refOf(VERSION_A_MIDDLE);
const VERSION_A_NEW_REF = refOf(VERSION_A_NEW);
const VERSION_A_HISTORY = [VERSION_A_OLD, VERSION_A_MIDDLE, VERSION_A_NEW];

const VERSION_B_OLD = noteItem({
  id: 321,
  kind: "fact",
  text: "The scaffold hire is priced separately from the roof quote.",
  projectId: ROOF_PROJECT.id,
  importedAt: daysAgo(6),
  sourceTitle: "Roof quote",
  sourceLocator: "Page 1",
  origin: "checked",
  validUntil: daysAgo(4),
  supersededBy: 322,
});

const VERSION_B_MIDDLE = noteItem({
  id: 322,
  kind: "note",
  text: "The hire yard said the scaffold would arrive on Monday.",
  projectId: ROOF_PROJECT.id,
  importedAt: daysAgo(4),
  sourceTitle: "Call with the hire yard",
  sourceLocator: "Phone call",
  validUntil: daysAgo(1),
  supersededBy: 323,
});

const VERSION_B_NEW = noteItem({
  id: 323,
  kind: "fact",
  text: "The scaffold hire is included in the roof quote for two working days.",
  projectId: ROOF_PROJECT.id,
  importedAt: daysAgo(1),
  sourceTitle: "Roof quote",
  sourceLocator: "Page 4",
  origin: "checked",
});

const VERSION_B_MIDDLE_REF = refOf(VERSION_B_MIDDLE);
const VERSION_B_HISTORY = [VERSION_B_OLD, VERSION_B_MIDDLE, VERSION_B_NEW];

const LOADING_VERSION_OLD_REF: ItemRef = {
  id: 332,
  kind: "fact",
  text: "The porch quote was checked from memory.",
  importedAt: daysAgo(4),
};

const LOADING_VERSION_ITEM = noteItem({
  id: 333,
  kind: "fact",
  text: "The porch quote was checked against the plans.",
  projectId: GARDEN_PROJECT.id,
  importedAt: daysAgo(1),
  sourceTitle: "Porch plans",
  sourceLocator: "Page 2",
  origin: "checked",
});

const FAILED_VERSION_OLD_REF: ItemRef = {
  id: 342,
  kind: "fact",
  text: "The gutter clearing was included in the quote.",
  importedAt: daysAgo(4),
};

const FAILED_VERSION_ITEM = noteItem({
  id: 343,
  kind: "fact",
  text: "The gutter clearing is priced separately from the quote.",
  projectId: ROOF_PROJECT.id,
  importedAt: daysAgo(1),
  sourceTitle: "Roof quote",
  sourceLocator: "Page 5",
  origin: "checked",
});

const CORRECT_FACT = noteItem({
  id: 314,
  kind: "fact",
  text: "The scaffold hire is included in the roof quote for two working days.",
  projectId: ROOF_PROJECT.id,
  importedAt: daysAgo(1),
  sourceTitle: "Roof quote",
  sourceLocator: "Page 4",
  origin: "checked",
});

const CORRECT_FACT_TEXT =
  "The scaffold hire is included in the roof quote for three working days.";

const UNCHANGED_FACT = noteItem({
  id: 315,
  kind: "fact",
  text: "The oak bench is ready to collect from the timber yard on Friday morning.",
  projectId: GARDEN_PROJECT.id,
  importedAt: daysAgo(1),
  sourceTitle: "Call with the joiner",
  sourceLocator: "Phone call",
  eventDate: dateDaysFromToday(1),
});

const CORRECTION_REFUSED_WORDS =
  "The item changed while this correction was being written. Read it again and try once more.";

const REFUSED_FACT = noteItem({
  id: 316,
  kind: "fact",
  text: "The porch door quote includes the frame and the fitting.",
  projectId: GARDEN_PROJECT.id,
  importedAt: daysAgo(1),
  sourceTitle: "Porch quote",
  sourceLocator: "Page 1",
  origin: "checked",
});

const REFUSED_FACT_TEXT =
  "The porch door quote includes the frame, the fitting and the delivery.";

const PROMISE_ITEM = noteItem({
  id: 317,
  kind: "commitment",
  text: "Call the joiner back about the oak bench on Friday morning.",
  projectId: GARDEN_PROJECT.id,
  importedAt: daysAgo(1),
  sourceTitle: "Call with the joiner",
  sourceLocator: "Phone call",
  eventDate: dateDaysFromToday(1),
});

const CONFIDENTIAL_CORRECT_ITEM = noteItem({
  id: 318,
  kind: "fact",
  text: "The revised quote for the porch door is £1,240, and the firm asked for it to stay private until the contract is signed.",
  projectId: GARDEN_PROJECT.id,
  importedAt: daysAgo(1),
  sourceTitle: "Call about the porch quote",
  sourceLocator: "Phone call",
  eventDate: dateDaysFromToday(-1),
  confidential: true,
});

const MOVE_CHOICE_FACT = noteItem({
  id: 319,
  kind: "fact",
  text: "The scaffold hire is included in the roof quote for two working days.",
  projectId: ROOF_PROJECT.id,
  importedAt: daysAgo(1),
  sourceTitle: "Roof quote",
  sourceLocator: "Page 4",
  origin: "checked",
});

const MOVE_CHOICE_FACT_TEXT =
  "The scaffold hire is included in the roof quote for three working days.";

const MOVED_OLD = noteItem({
  id: 351,
  kind: "note",
  text: "Order the tiles for the kitchen floor.",
  projectId: KITCHEN_PROJECT.id,
  importedAt: daysAgo(5),
  sourceTitle: "Call with the tiler",
  sourceLocator: "Phone call",
  validUntil: daysAgo(2),
  supersededBy: 352,
});

const MOVED_NEW = noteItem({
  id: 352,
  kind: "note",
  text: "Order the tiles for the kitchen floor and the hall.",
  projectId: GARDEN_PROJECT.id,
  importedAt: daysAgo(2),
  sourceTitle: "Call with the tiler",
  sourceLocator: "Phone call",
});

const MOVED_OLD_REF = refOf(MOVED_OLD);
const MOVED_HISTORY = [MOVED_OLD, MOVED_NEW];

const CHECKED_NOTE = noteItem({
  id: 324,
  text: "The oak bench is ready to collect from the timber yard on Friday morning.",
  projectId: GARDEN_PROJECT.id,
  importedAt: daysAgo(1),
  sourceTitle: "Call with the joiner",
  sourceLocator: "Phone call",
});

const CHECKED_REFUSED_FACT = noteItem({
  id: 325,
  kind: "fact",
  text: "The porch door quote includes the frame and the fitting.",
  projectId: GARDEN_PROJECT.id,
  importedAt: daysAgo(1),
  sourceTitle: "Porch quote",
  sourceLocator: "Page 1",
  origin: "checked",
});

const CHECKED_REFUSED_WORDS = "this item has already been replaced";

function projectsReply(list: ItemProject[]): Reply {
  return { status: 200, body: { projects: list } };
}

function itemReply(item: RecordItem, extra: {
  project?: ItemProject | null;
  supersedes?: ItemRef | null;
  supersededBy?: ItemRef | null;
} = {}): Reply {
  const project = extra.project ?? null;
  const supersedes = extra.supersedes ?? null;
  const supersededBy = extra.supersededBy ?? null;
  return {
    status: 200,
    body: {
      item: {
        ...item,
        title: item.text.split("\n")[0] ?? item.text,
        project,
        supersedes,
        replacedBy: supersededBy,
      },
      title: item.text.split("\n")[0] ?? item.text,
      project,
      source: item.source,
      supersedes,
      supersededBy,
    },
  };
}

export const states: GalleryState[] = [
  {
    surface: "Item reader",
    state: "Loading",
    note: "The item reader while one item of the record is on its way.",
    replies: {
      "GET /api/records/301": { wait: true },
    },
  },
  {
    surface: "Item reader",
    state: "A note",
    note: "A note kept from a call with the joiner, with its project and date.",
    replies: {
      "GET /api/records/302": itemReply(NOTE_ITEM, { project: GARDEN_PROJECT }),
    },
  },
  {
    surface: "Item reader",
    state: "A long source",
    lead: true,
    note: "A fact from a long pack file, with a long source title, locator, passage and project name.",
    replies: {
      "GET /api/records/303": itemReply(LONG_SOURCE_ITEM, { project: ROOF_PROJECT }),
    },
  },
  {
    surface: "Item reader",
    state: "A superseded decision",
    note: "An old decision replaced by a newer one, with the replacement ready to open.",
    replies: {
      "GET /api/records/304": itemReply(SUPERSEDED_ITEM, {
        project: GARDEN_PROJECT,
        supersededBy: REPLACEMENT,
      }),
    },
  },
  {
    surface: "Item reader",
    state: "Replaces an old decision",
    note: "A decision that replaces an older cedar cladding choice, with the old one ready to open.",
    replies: {
      "GET /api/records/305": itemReply(BIRCH_ITEM, {
        project: GARDEN_PROJECT,
        supersedes: OLD_DECISION,
      }),
    },
  },
  {
    surface: "Item reader",
    state: "A confidential note",
    note: "A note marked confidential, kept private until the contract is signed.",
    replies: {
      "GET /api/records/309": itemReply(CONFIDENTIAL_ITEM, { project: GARDEN_PROJECT }),
    },
  },
  {
    surface: "Item reader",
    state: "A taken-back item",
    note: "An item that was taken back, so the reader says it stays in the record but leaves search.",
    replies: {
      "GET /api/records/310": itemReply(RETRACTED_ITEM, { project: ROOF_PROJECT }),
    },
  },
  {
    surface: "Item reader",
    state: "Not found",
    note: "An item number that is not in the record, with a plain reason.",
    replies: {
      "GET /api/records/306": {
        status: 404,
        body: { error: "no such record" },
      },
    },
  },
  {
    surface: "Item reader",
    state: "Couldn't load the item",
    note: "The item did not load, with a plain reason and a way to try again.",
    replies: {
      "GET /api/records/308": {
        status: 500,
        body: { error: "The item could not be loaded." },
      },
    },
  },
  {
    surface: "Item reader",
    state: "Offline",
    note: "The item reader with no connection.",
    replies: {
      "GET /api/records/307": { fail: true },
    },
  },
  {
    surface: "Item reader",
    state: "Three versions, closed",
    note: "An item with three versions, with its earlier versions list closed.",
    replies: {
      "GET /api/records/313": itemReply(VERSION_A_NEW, {
        project: GARDEN_PROJECT,
        supersedes: VERSION_A_MIDDLE_REF,
      }),
      "GET /api/records/313/history": {
        status: 200,
        body: { history: VERSION_A_HISTORY },
      },
    },
  },
  {
    surface: "Item reader",
    state: "Earlier versions open",
    note: "An item with three versions and its earlier versions list open, newest first.",
    openHistory: true,
    replies: {
      "GET /api/records/323": itemReply(VERSION_B_NEW, {
        project: ROOF_PROJECT,
        supersedes: VERSION_B_MIDDLE_REF,
      }),
      "GET /api/records/323/history": {
        status: 200,
        body: { history: VERSION_B_HISTORY },
      },
      "GET /api/projects": projectsReply(ALL_PROJECTS),
    },
  },
  {
    surface: "Item reader",
    state: "Earlier versions loading",
    note: "The earlier versions list open while its versions are on their way.",
    openHistory: true,
    replies: {
      "GET /api/records/333": itemReply(LOADING_VERSION_ITEM, {
        project: GARDEN_PROJECT,
        supersedes: LOADING_VERSION_OLD_REF,
      }),
      "GET /api/records/333/history": { wait: true },
      "GET /api/projects": projectsReply(ALL_PROJECTS),
    },
  },
  {
    surface: "Item reader",
    state: "Earlier versions failed",
    note: "The earlier versions list open when its versions could not be read, with a plain reason and a way to try again.",
    openHistory: true,
    replies: {
      "GET /api/records/343": itemReply(FAILED_VERSION_ITEM, {
        project: ROOF_PROJECT,
        supersedes: FAILED_VERSION_OLD_REF,
      }),
      "GET /api/records/343/history": {
        status: 500,
        body: { error: ITEM_HISTORY_ERROR_REASON },
      },
      "GET /api/projects": projectsReply(ALL_PROJECTS),
    },
  },
  {
    surface: "Item reader",
    state: "An old version",
    note: "An old version being read, with the new version ready to open and the line that says it has been replaced.",
    replies: {
      "GET /api/records/312": itemReply(VERSION_A_MIDDLE, {
        project: GARDEN_PROJECT,
        supersedes: VERSION_A_OLD_REF,
        supersededBy: VERSION_A_NEW_REF,
      }),
      "GET /api/records/312/history": {
        status: 200,
        body: { history: VERSION_A_HISTORY },
      },
    },
  },
  {
    surface: "Item reader",
    state: "Correcting a fact",
    note: "The correction sheet open on a fact, with new words typed and Save ready.",
    correct: "edit",
    correctText: CORRECT_FACT_TEXT,
    replies: {
      "GET /api/records/314": itemReply(CORRECT_FACT, { project: ROOF_PROJECT }),
      "GET /api/projects": projectsReply(ALL_PROJECTS),
    },
  },
  {
    surface: "Item reader",
    state: "Correct, nothing changed",
    note: "The correction sheet on a fact with nothing changed, so Save is off and says why.",
    correct: "open",
    replies: {
      "GET /api/records/315": itemReply(UNCHANGED_FACT, { project: GARDEN_PROJECT }),
      "GET /api/projects": projectsReply(ALL_PROJECTS),
    },
  },
  {
    surface: "Item reader",
    state: "Correction refused",
    note: "The correction sheet after the server refused the correction, with its words.",
    correct: "refuse",
    correctText: REFUSED_FACT_TEXT,
    replies: {
      "GET /api/records/316": itemReply(REFUSED_FACT, { project: GARDEN_PROJECT }),
      "GET /api/projects": projectsReply(ALL_PROJECTS),
      "POST /api/records/316/replace": {
        status: 422,
        body: { error: CORRECTION_REFUSED_WORDS },
      },
    },
  },
  {
    surface: "Item reader",
    state: "A promise",
    note: "A promise, with no Correct button and the line that says why.",
    replies: {
      "GET /api/records/317": itemReply(PROMISE_ITEM, { project: GARDEN_PROJECT }),
    },
  },
  {
    surface: "Item reader",
    state: "A confidential correction",
    note: "The correction sheet open on a confidential item, with the line that says it stays confidential.",
    correct: "open",
    replies: {
      "GET /api/records/318": itemReply(CONFIDENTIAL_CORRECT_ITEM, { project: GARDEN_PROJECT }),
      "GET /api/projects": projectsReply(ALL_PROJECTS),
    },
  },
  {
    surface: "Item reader",
    state: "Correct, another project chosen",
    note: "The correction sheet open on a fact with another project chosen, so Save is ready.",
    correct: "move",
    correctText: MOVE_CHOICE_FACT_TEXT,
    correctProjectId: GARDEN_PROJECT.id,
    replies: {
      "GET /api/records/319": itemReply(MOVE_CHOICE_FACT, { project: ROOF_PROJECT }),
      "GET /api/projects": projectsReply([GARDEN_PROJECT, ROOF_PROJECT, KITCHEN_PROJECT]),
    },
  },
  {
    surface: "Item reader",
    state: "Earlier versions after a move",
    note: "An item moved to another project, with its earlier version saying which project it was in.",
    openHistory: true,
    replies: {
      "GET /api/records/352": itemReply(MOVED_NEW, {
        project: GARDEN_PROJECT,
        supersedes: MOVED_OLD_REF,
      }),
      "GET /api/records/352/history": {
        status: 200,
        body: { history: MOVED_HISTORY },
      },
      "GET /api/projects": projectsReply([KITCHEN_PROJECT, GARDEN_PROJECT]),
    },
  },
  {
    surface: "Item reader",
    state: "Just marked as checked",
    note: "A current item just marked as checked, with its Checked line reading Checked today.",
    checked: "done",
    replies: {
      "GET /api/records/324": itemReply(CHECKED_NOTE, { project: GARDEN_PROJECT }),
      "POST /api/records/324/checked": {
        status: 200,
        body: { item: { ...CHECKED_NOTE, lastChecked: LOADED_AT.toISOString() } },
      },
    },
  },
  {
    surface: "Item reader",
    state: "Checked refused",
    note: "The server refused to mark an item as checked, with its plain words beside the actions.",
    checked: "refuse",
    replies: {
      "GET /api/records/325": itemReply(CHECKED_REFUSED_FACT, { project: GARDEN_PROJECT }),
      "POST /api/records/325/checked": {
        status: 409,
        body: { error: CHECKED_REFUSED_WORDS },
      },
    },
  },
];
