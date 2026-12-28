// Search in every state, with made-up replies and dates near the 20th of December 2026.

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
  "2026-12-24T10:00:00.000Z",
  "exact",
);

const LONG_TITLES: Hit[] = [
  spoken(
    93,
    "decision",
    "Accept the lower quote for the long-life oak floor throughout the hallway, the stairs, the landing and the kitchen.",
    "Hall, stairs, landing, kitchen and downstairs cloakroom refit for the whole house",
    "2026-12-25T10:00:00.000Z",
    "exact",
  ),
  filed(
    92,
    "commitment",
    "Send the revised quote for the roof repair to the joinery firm before Friday so they can order the scaffold for the full week.",
    "Roof repair",
    "roof-repair-quotes-and-measurements-for-the-full-house.md",
    "2026-12-24T10:00:00.000Z",
  ),
  checked(
    91,
    "note",
    "The bathroom quote for the upstairs tiles needs two more boxes because the wall is wider than the plan showed.",
    "Bathroom refit and upstairs family bathroom notes for the whole house",
    "2026-12-23T10:00:00.000Z",
  ),
];

const TWENTY_RESULTS: Hit[] = [
  spoken(220, "commitment", "Send the kitchen quote to the customer by Friday.", "Kitchen refit", "2026-12-26T10:00:00.000Z", "exact"),
  filed(219, "decision", "Accept the lower quote for the bathroom tiles.", "Bathroom refit", "tiles.md", "2026-12-26T07:00:00.000Z"),
  spoken(218, "fact", "The roof quote includes the scaffold hire for two days.", "Roof repair", "2026-12-26T03:00:00.000Z"),
  filed(217, "note", "The garden room quote came in higher than last month.", "Garden room", "quotes.md", "2026-12-25T10:00:00.000Z"),
  checked(216, "commitment", "Ask the joiner for a written quote for the hallway.", "Hall and stairs", "2026-12-25T06:00:00.000Z"),
  spoken(215, "decision", "Use the second driveway quote with the drain cover included.", "Driveway quotes", "2026-12-25T03:00:00.000Z", "exact"),
  filed(214, "fact", "The school trip quote covers the coach and the lunch.", "Half-term week", "plan.md", "2026-12-24T11:00:00.000Z"),
  checked(213, "note", "The boiler service quote is due back on Thursday.", "Family meal plan", "2026-12-24T08:00:00.000Z"),
  spoken(212, "commitment", "Compare two quotes for the summer cottage.", "Summer holiday", "2026-12-23T12:00:00.000Z"),
  filed(211, "decision", "Take the garage quote that includes two new tyres.", "Car service", "tyres.md", "2026-12-22T12:00:00.000Z"),
  spoken(210, "fact", "The workshop sign quote includes fitting on the wall.", "Workshop sign", "2026-12-21T12:00:00.000Z"),
  checked(209, "note", "The loft clearance quote was left on the kitchen table.", "Loft clear-out", "2026-12-20T12:00:00.000Z"),
  filed(208, "commitment", "Pay the deposit once the worktop quote is confirmed.", "Kitchen refit", "worktop.md", "2026-12-19T12:00:00.000Z"),
  spoken(207, "decision", "Use the same firm for the bathroom and hallway quote.", "Bathroom refit", "2026-12-18T12:00:00.000Z"),
  checked(206, "fact", "The garden room quote allows six weeks for the build.", "Garden room", "2026-12-16T12:00:00.000Z"),
  filed(205, "note", "The roof quote does not include clearing the gutter.", "Roof repair", "gutter.md", "2026-12-15T12:00:00.000Z"),
  spoken(204, "commitment", "Ring the office about the driveway quote on Monday.", "Driveway quotes", "2026-12-17T12:00:00.000Z"),
  filed(203, "decision", "Keep the cheaper quote for the half-term coach.", "Half-term week", "coach.md", "2026-12-17T09:00:00.000Z"),
  spoken(202, "fact", "The car service quote lists the brake fluid and filters.", "Car service", "2026-12-16T09:00:00.000Z"),
  checked(201, "note", "The workshop sign quote needs a new picture.", "Workshop sign", "2026-12-15T09:00:00.000Z"),
];

const KEPT_HITS: Hit[] = [
  spoken(
    230,
    "decision",
    "Take the second garden room quote with the roof lantern included.",
    "Garden room",
    "2026-12-22T09:00:00.000Z",
    "exact",
  ),
  checked(
    229,
    "note",
    "The kitchen worktop waits for the same fitter as the garden room quote.",
    "Kitchen refit",
    "2026-12-20T15:00:00.000Z",
  ),
];

/** The last search kept on this device, shown again when the sheet reopens. */
export const keptSearch = {
  query: "garden room quote",
  hits: KEPT_HITS,
};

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
  "Last search kept": keptSearch.query,
  Searching: "kitchen quote",
  "Nothing found": "underfloor heating quote",
  "One result": "roof quote",
  "Twenty results": "quote",
  "Project found by name": "kitchen",
  "Narrowed to decisions": "quote",
  "Narrowed to a project": "quote",
  "Long titles": "quote",
  "Query past the limit": PAST_LIMIT_QUERY,
  Error: "boiler service",
  Offline: "boiler service",
};

/** The chip pressed in each narrowed state and the filter it applies. */
export const filterTargets: Record<
  string,
  { chip: string; selection: { kinds: Kind[]; projects: string[] } }
> = {
  "Narrowed to decisions": {
    chip: "Decisions",
    selection: { kinds: ["decision"], projects: [] },
  },
  "Narrowed to a project": {
    chip: "Kitchen refit",
    selection: { kinds: [], projects: ["Kitchen refit"] },
  },
};

export const states: GalleryState[] = [
  {
    surface: "Search",
    state: "Before typing",
    note: "The search sheet before anything is typed, with Find disabled.",
    replies: {},
  },
  {
    surface: "Search",
    state: "Recent searches",
    note: "The last five searches on this device, with Clear to forget them.",
    replies: {},
  },
  {
    surface: "Search",
    state: "Last search kept",
    note: "The search sheet reopened with the last search still showing and no new search run.",
    replies: {
      "GET /api/projects": projectsReply(),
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
    state: "Project found by name",
    note: "Kitchen refit shown above the results when kitchen is typed.",
    replies: {
      "GET /api/search": hitsReply([TWENTY_RESULTS[0], LONG_TITLES[0]]),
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
    state: "Narrowed to a project",
    note: "Results narrowed to Kitchen refit, chosen from the Project list.",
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
