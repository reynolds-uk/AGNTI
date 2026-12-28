// The item reader in every state, with made-up items of a small building firm's record.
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
];
