// Search in every state, with made-up replies relative to today.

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
type Origin = "said" | "inferred" | "checked";
type Match = "exact" | "words";

interface Item {
  id: number;
  projectId: number | null;
  kind: Kind;
  text: string;
  origin: Origin;
  passage: string | null;
  importedAt: string;
  retractedAt: string | null;
  source: {
    title: string;
    locator: string | null;
    kind: string;
  };
}

interface Hit {
  item: Item;
  match: Match;
}

const projectIds = new Map<string, number>();

function projectIdFor(project: string): number {
  const found = projectIds.get(project);
  if (found !== undefined) return found;
  const id = projectIds.size + 1;
  projectIds.set(project, id);
  return id;
}

const LOADED_AT = new Date();
const NOW_MS = LOADED_AT.getTime();
const HOUR_MS = 60 * 60_000;

function hoursAgo(hours: number): string {
  return new Date(NOW_MS - hours * HOUR_MS).toISOString();
}

function daysAgo(days: number): string {
  return hoursAgo(days * 24);
}

function spoken(
  id: number,
  kind: Kind,
  text: string,
  project: string,
  importedAt: string,
  match: Match = "words",
): Hit {
  return {
    match,
    item: {
      id,
      projectId: projectIdFor(project),
      kind,
      text,
      origin: "said",
      passage: null,
      importedAt,
      retractedAt: null,
      source: { title: project, locator: null, kind: "conversation" },
    },
  };
}

function filed(
  id: number,
  kind: Kind,
  text: string,
  project: string,
  file: string,
  importedAt: string,
  match: Match = "words",
): Hit {
  return {
    match,
    item: {
      id,
      projectId: projectIdFor(project),
      kind,
      text,
      origin: "inferred",
      passage: `${file}:3`,
      importedAt,
      retractedAt: null,
      source: { title: `${project}/${file}`, locator: "line 3", kind: "pack" },
    },
  };
}

function checked(
  id: number,
  kind: Kind,
  text: string,
  project: string,
  importedAt: string,
  match: Match = "words",
): Hit {
  return {
    match,
    item: {
      id,
      projectId: projectIdFor(project),
      kind,
      text,
      origin: "checked",
      passage: null,
      importedAt,
      retractedAt: null,
      source: { title: `${project} notes`, locator: "page 2", kind: "document" },
    },
  };
}

function hitsReply(hits: Hit[]): Reply {
  return { status: 200, body: { hits } };
}

function refused(status: number, message: string): Reply {
  return { status, body: { error: message } };
}

const ONE_RESULT: Hit = spoken(
  90,
  "decision",
  "Accept the roof quote from the joinery firm for the full repair.",
  "Roof repair",
  daysAgo(2),
  "exact",
);

const LONG_TITLES: Hit[] = [
  spoken(
    93,
    "decision",
    "Accept the lower quote for the long-life oak floor throughout the hallway, the stairs, the landing and the kitchen.",
    "Hall, stairs, landing, kitchen and downstairs cloakroom refit for the whole house",
    daysAgo(1),
    "exact",
  ),
  filed(
    92,
    "commitment",
    "Send the revised quote for the roof repair to the joinery firm before Friday so they can order the scaffold for the full week.",
    "Roof repair",
    "roof-repair-quotes-and-measurements-for-the-full-house.md",
    daysAgo(2),
  ),
  checked(
    91,
    "note",
    "The bathroom quote for the upstairs tiles needs two more boxes because the wall is wider than the plan showed.",
    "Bathroom refit and upstairs family bathroom notes for the whole house",
    daysAgo(3),
  ),
];

const TWENTY_RESULTS: Hit[] = [
  spoken(220, "commitment", "Send the kitchen quote to the customer by Friday.", "Kitchen refit", hoursAgo(2), "exact"),
  filed(219, "decision", "Accept the lower quote for the bathroom tiles.", "Bathroom refit", "tiles.md", hoursAgo(5)),
  spoken(218, "fact", "The roof quote includes the scaffold hire for two days.", "Roof repair", hoursAgo(9)),
  filed(217, "note", "The garden room quote came in higher than last month.", "Garden room", "quotes.md", hoursAgo(26)),
  checked(216, "commitment", "Ask the joiner for a written quote for the hallway.", "Hall and stairs", hoursAgo(30)),
  spoken(215, "decision", "Use the second driveway quote with the drain cover included.", "Driveway quotes", hoursAgo(33), "exact"),
  filed(214, "fact", "The school trip quote covers the coach and the lunch.", "Half-term week", "plan.md", hoursAgo(49)),
  checked(213, "note", "The boiler service quote is due back on Thursday.", "Family meal plan", hoursAgo(52)),
  spoken(212, "commitment", "Compare two quotes for the summer cottage.", "Summer holiday", daysAgo(3)),
  filed(211, "decision", "Take the garage quote that includes two new tyres.", "Car service", "tyres.md", daysAgo(4)),
  spoken(210, "fact", "The workshop sign quote includes fitting on the wall.", "Workshop sign", daysAgo(5)),
  checked(209, "note", "The loft clearance quote was left on the kitchen table.", "Loft clear-out", daysAgo(6)),
  filed(208, "commitment", "Pay the deposit once the worktop quote is confirmed.", "Kitchen refit", "worktop.md", daysAgo(7)),
  spoken(207, "decision", "Use the same firm for the bathroom and hallway quote.", "Bathroom refit", daysAgo(8)),
  checked(206, "fact", "The garden room quote allows six weeks for the build.", "Garden room", daysAgo(10)),
  filed(205, "note", "The roof quote does not include clearing the gutter.", "Roof repair", "gutter.md", daysAgo(13)),
  spoken(204, "commitment", "Ring the office about the driveway quote on Monday.", "Driveway quotes", daysAgo(16)),
  filed(203, "decision", "Keep the cheaper quote for the half-term coach.", "Half-term week", "coach.md", daysAgo(20)),
  spoken(202, "fact", "The car service quote lists the brake fluid and filters.", "Car service", daysAgo(26)),
  checked(201, "note", "The workshop sign quote needs a new picture.", "Workshop sign", daysAgo(33)),
];

const PAST_LIMIT_QUERY = Array.from({ length: 18 }, () => "kitchen quote").join(" ");

/** The projects used by the made-up results. */
export const projects = [...projectIds.entries()].map(([name, id]) => ({
  id,
  name,
  life: id % 2 === 0 ? "work" : "personal",
}));

/** The five made-up recent searches shown on this device. */
export const recentSearches = [
  "roof quote",
  "kitchen quote",
  "hallway tiles",
  "boiler service",
  "driveway quote",
];

function projectsReply(): Reply {
  return { status: 200, body: { projects } };
}

/** The made-up query typed into each state's Find box. */
export const queries: Record<string, string> = {
  "Before typing": "",
  "Recent searches": "",
  Searching: "kitchen quote",
  "Nothing found": "underfloor heating quote",
  "One result": "roof quote",
  "Twenty results": "quote",
  "Narrowed to decisions": "quote",
  "Long titles": "quote",
  "Query past the limit": PAST_LIMIT_QUERY,
  Error: "boiler service",
  Offline: "boiler service",
};

export const states: GalleryState[] = [
  {
    surface: "Search",
    state: "Before typing",
    note: "The search sheet before anything is typed, with Find disabled.",
    replies: {
      "GET /api/search": hitsReply([]),
    },
  },
  {
    surface: "Search",
    state: "Recent searches",
    note: "The last five searches on this device, with Clear to forget them.",
    replies: {
      "GET /api/search": hitsReply([]),
    },
  },
  {
    surface: "Search",
    state: "Searching",
    note: "The search sheet while the Record machine is looking for kitchen quotes.",
    replies: {
      "GET /api/search": { wait: true },
    },
  },
  {
    surface: "Search",
    state: "Nothing found",
    note: "No notes match the words, with Ask in Chat as the next step.",
    replies: {
      "GET /api/search": hitsReply([]),
    },
  },
  {
    surface: "Search",
    state: "One result",
    note: "One decision about the roof quote, with its date and source.",
    replies: {
      "GET /api/search": hitsReply([ONE_RESULT]),
    },
  },
  {
    surface: "Search",
    state: "Twenty results",
    lead: true,
    note: "Twenty results of every kind across the building firm's projects and the family's week.",
    replies: {
      "GET /api/search": hitsReply(TWENTY_RESULTS),
      "GET /api/projects": projectsReply(),
    },
  },
  {
    surface: "Search",
    state: "Narrowed to decisions",
    note: "Results narrowed to decisions, with the count on each chip for the words typed.",
    replies: {
      "GET /api/search": hitsReply(TWENTY_RESULTS),
      "GET /api/projects": projectsReply(),
    },
  },
  {
    surface: "Search",
    state: "Long titles",
    note: "Three results with long words and long source titles that wrap to two lines.",
    replies: {
      "GET /api/search": hitsReply(LONG_TITLES),
      "GET /api/projects": projectsReply(),
    },
  },
  {
    surface: "Search",
    state: "Query past the limit",
    note: "A query over 200 characters is refused with the server's plain reason.",
    replies: {
      "GET /api/search": refused(400, "Search must be 200 characters or fewer"),
    },
  },
  {
    surface: "Search",
    state: "Error",
    note: "The search could not run, with its reason and Try again.",
    replies: {
      "GET /api/search": refused(500, "The search could not run. Try again."),
    },
  },
  {
    surface: "Search",
    state: "Offline",
    note: "The search sheet with no connection, keeping what was typed.",
    replies: {
      "GET /api/search": { fail: true },
    },
  },
];
