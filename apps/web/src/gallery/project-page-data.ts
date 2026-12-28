// One project's own page in every state, with made-up data dated near the 20th of December 2026.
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
  /** How the gallery drives the real Rename a project sheet for this state. */
  /** The sample's own card: "asked" opens its question, "taken out" answers it. */
  sample?: "asked" | "taken out";
  rename?: {
    /** The name typed into the sheet's Name field, when the state shows typing. */
    type?: string;
    /** Whether Save is chosen after typing, to show the server's reply. */
    save?: boolean;
  };
}

type Kind = "fact" | "decision" | "commitment" | "note";
type Life = "work" | "personal";

interface ProjectCounts {
  fact: number;
  decision: number;
  commitment: number;
  note: number;
}

interface ProjectSummary {
  id: number;
  name: string;
  life: Life;
  counts: ProjectCounts;
  total: number;
  lastChanged: string;
}

interface ProjectItem {
  id: number;
  kind: Kind;
  text: string;
  importedAt: string;
  source: { title: string };
}

interface ProjectDue {
  id: number;
  text: string;
  due: string;
}

interface JobRow {
  id: string;
  title: string;
  lane: "research" | "build";
  status: "queued" | "running" | "needs-you" | "stopping";
  spentPence: number;
  budgetPence: number;
  model: string | null;
  lastStep: string | null;
  verdict: string | null;
  createdAt: string;
  startedAt: string | null;
  endedAt: string | null;
}

interface ProjectPageReply {
  project: ProjectSummary;
  due: ProjectDue[];
  recent: ProjectItem[];
  jobs: { running: JobRow[]; waiting: JobRow[] };
  lastChanged: string;
}

const NOW = new Date("2026-12-20T09:00:00.000Z");
const NOW_MS = NOW.getTime();

function hoursAgo(hours: number): string {
  return new Date(NOW_MS - hours * 60 * 60_000).toISOString();
}

/** A local calendar day around the 20th of December 2026, as YYYY-MM-DD. */
function dayOffset(days: number): string {
  const date = new Date(Date.UTC(2026, 11, 20 + days));
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

function item(
  id: number,
  kind: Kind,
  text: string,
  importedAt: string,
  source: string,
): ProjectItem {
  return { id, kind, text, importedAt, source: { title: source } };
}

const EMPTY_PROJECT: ProjectSummary = {
  id: 1,
  name: "Porch steps",
  life: "personal",
  counts: { fact: 0, decision: 0, commitment: 0, note: 0 },
  total: 0,
  lastChanged: hoursAgo(3),
};

const ONE_PROJECT: ProjectSummary = {
  id: 1,
  name: "Porch step",
  life: "work",
  counts: { fact: 0, decision: 1, commitment: 0, note: 0 },
  total: 1,
  lastChanged: hoursAgo(5),
};

const ONE_ITEMS: ProjectItem[] = [
  item(1, "decision", "Use a single stone slab for the porch step.", hoursAgo(4), "Site visit notes"),
];

const KITCHEN: ProjectSummary = {
  id: 1,
  name: "Kitchen refit",
  life: "work",
  counts: { fact: 1, decision: 1, commitment: 6, note: 0 },
  total: 8,
  lastChanged: hoursAgo(2),
};

const KITCHEN_ITEMS: ProjectItem[] = [
  item(8, "commitment", "Send the revised plan to the customer by Friday.", hoursAgo(2), "Call with the joiner"),
  item(7, "commitment", "Pay the deposit to the joiner today.", hoursAgo(4), "Order confirmation"),
  item(6, "fact", "The stopcock is under the sink on the right.", hoursAgo(6), "Site visit notes"),
  item(5, "commitment", "Order the worktop by Friday.", hoursAgo(8), "Supplier quote"),
  item(4, "decision", "Use a quartz worktop instead of timber.", hoursAgo(10), "Customer message"),
  item(3, "commitment", "Book the electrician for the first week in March.", hoursAgo(30), "Electrician's note"),
  item(2, "commitment", "Clear the old units out of the kitchen.", hoursAgo(52), "Site visit notes"),
  item(1, "commitment", "Measure the window for the blind.", hoursAgo(74), "Kitchen plan"),
];

const KITCHEN_DUE: ProjectDue[] = [
  { id: 2, text: "Clear the old units out of the kitchen.", due: dayOffset(-3) },
  { id: 1, text: "Measure the window for the blind.", due: dayOffset(-1) },
  { id: 7, text: "Pay the deposit to the joiner today.", due: dayOffset(0) },
  { id: 8, text: "Send the revised plan to the customer by Friday.", due: dayOffset(2) },
  { id: 5, text: "Order the worktop by Friday.", due: dayOffset(4) },
  { id: 3, text: "Book the electrician for the first week in March.", due: dayOffset(6) },
];

const KITCHEN_JOBS: { running: JobRow[]; waiting: JobRow[] } = {
  running: [
    {
      id: "job-quotes",
      title: "Compare worktop quotes from the tile yard",
      lane: "research",
      status: "running",
      spentPence: 80,
      budgetPence: 200,
      model: "local-model",
      lastStep: "Reading the supplier quotes",
      verdict: null,
      createdAt: hoursAgo(2),
      startedAt: hoursAgo(1),
      endedAt: null,
    },
    {
      id: "job-plan",
      title: "Check the revised kitchen plan against the notes",
      lane: "build",
      status: "queued",
      spentPence: 0,
      budgetPence: 0,
      model: null,
      lastStep: null,
      verdict: null,
      createdAt: hoursAgo(1),
      startedAt: null,
      endedAt: null,
    },
  ],
  waiting: [
    {
      id: "job-order",
      title: "Draft the worktop order for the supplier",
      lane: "build",
      status: "needs-you",
      spentPence: 0,
      budgetPence: 120,
      model: null,
      lastStep: "Waiting for your yes to spend",
      verdict: null,
      createdAt: hoursAgo(3),
      startedAt: null,
      endedAt: null,
    },
  ],
};

const WAITING_PROJECT: ProjectSummary = {
  id: 1,
  name: "Garden gate",
  life: "work",
  counts: { fact: 0, decision: 0, commitment: 1, note: 1 },
  total: 2,
  lastChanged: hoursAgo(1),
};

const WAITING_ITEMS: ProjectItem[] = [
  item(2, "commitment", "Pay the joiner for the gate posts on Friday.", hoursAgo(1), "Order confirmation"),
  item(1, "note", "The hinges arrived on Tuesday.", hoursAgo(6), "Supplier note"),
];

const WAITING_JOB: JobRow = {
  id: "job-gate-order",
  title: "Draft the order for the gate timber",
  lane: "build",
  status: "needs-you",
  spentPence: 0,
  budgetPence: 120,
  model: null,
  lastStep: "Waiting for your yes to spend",
  verdict: null,
  createdAt: hoursAgo(2),
  startedAt: null,
  endedAt: null,
};

const LONG_PROJECT: ProjectSummary = {
  id: 1,
  name: "Repaint the front room, hall, stairs and landing before the family visit at Easter",
  life: "work",
  counts: { fact: 1, decision: 1, commitment: 1, note: 0 },
  total: 3,
  lastChanged: hoursAgo(4),
};

const LONG_ITEMS: ProjectItem[] = [
  item(
    3,
    "commitment",
    "Order the paint for the hallway, stairs and landing before the joiner arrives on Monday morning.",
    hoursAgo(4),
    "Customer message",
  ),
  item(
    2,
    "decision",
    "Use the washable paint for the hall walls and the stairs because everyone walks through there every day.",
    hoursAgo(7),
    "Customer message",
  ),
  item(
    1,
    "fact",
    "The landing wall needs a coat of primer before the fresh paint goes on.",
    hoursAgo(10),
    "Site visit notes",
  ),
];

const LONG_DUE: ProjectDue[] = [
  {
    id: 4,
    text: "Order the paint for the hallway, stairs and landing before Monday morning.",
    due: dayOffset(2),
  },
];

const LONG_JOB: JobRow = {
  id: "job-long-paint",
  title: "Check which paint matches the hallway walls, the stairs and the landing before Monday",
  lane: "research",
  status: "running",
  spentPence: 120,
  budgetPence: 400,
  model: "local-model",
  lastStep: "Comparing the paint samples",
  verdict: null,
  createdAt: hoursAgo(3),
  startedAt: hoursAgo(2),
  endedAt: null,
};

const LARGE_PROJECT: ProjectSummary = {
  id: 1,
  name: "Whole house inventory",
  life: "work",
  counts: { fact: 500000, decision: 400000, commitment: 300000, note: 300000 },
  total: 1500000,
  lastChanged: hoursAgo(6),
};

const RENAME_PROJECT: ProjectSummary = {
  id: 1,
  name: "Hallway cupboard",
  life: "work",
  counts: { fact: 1, decision: 0, commitment: 0, note: 0 },
  total: 1,
  lastChanged: hoursAgo(5),
};

const RENAME_ITEMS: ProjectItem[] = [
  item(1, "fact", "The cupboard door hinges on the left.", hoursAgo(5), "Site visit notes"),
];

/** A name over the 80 character limit, as it is being typed into the rename sheet. */
const LONG_RENAME_NAME =
  "Paint the hallway, stairs and landing, replace the skirting boards and fit a new cupboard before Easter";

function pageReply(page: ProjectPageReply): Reply {
  return { status: 200, body: page };
}

function emptyPage(): ProjectPageReply {
  return {
    project: EMPTY_PROJECT,
    due: [],
    recent: [],
    jobs: { running: [], waiting: [] },
    lastChanged: EMPTY_PROJECT.lastChanged,
  };
}

function onePage(): ProjectPageReply {
  return {
    project: ONE_PROJECT,
    due: [],
    recent: ONE_ITEMS,
    jobs: { running: [], waiting: [] },
    lastChanged: ONE_PROJECT.lastChanged,
  };
}

function busyPage(): ProjectPageReply {
  return {
    project: KITCHEN,
    due: KITCHEN_DUE,
    recent: KITCHEN_ITEMS.slice(0, 5),
    jobs: KITCHEN_JOBS,
    lastChanged: KITCHEN.lastChanged,
  };
}

function samplePage(): ProjectPageReply {
  const project: ProjectSummary = {
    ...ONE_PROJECT,
    id: 1,
    name: "Garden room",
    life: "personal",
    counts: { fact: 8, decision: 8, commitment: 6, note: 8 },
    total: 30,
  };
  return {
    project,
    due: [],
    recent: [
      "The fence panel by the side path is loose.",
      "The patio gets sun until late afternoon.",
      "The outside tap is behind the bin store.",
      "There is a drain cover under the gravel near the gate.",
      "The clay soil holds water after heavy rain.",
    ].map((text, index) => ({
      ...ONE_ITEMS[0]!,
      id: 930 - index,
      kind: "note" as const,
      text,
      source: { title: "Sample garden project/notes.md", locator: null, kind: "pack" },
    })),
    jobs: { running: [], waiting: [] },
    lastChanged: ONE_PROJECT.lastChanged,
  };
}

function waitingPage(): ProjectPageReply {
  return {
    project: WAITING_PROJECT,
    due: [],
    recent: WAITING_ITEMS,
    jobs: { running: [], waiting: [WAITING_JOB] },
    lastChanged: WAITING_PROJECT.lastChanged,
  };
}

function longPage(): ProjectPageReply {
  return {
    project: LONG_PROJECT,
    due: LONG_DUE,
    recent: LONG_ITEMS,
    jobs: { running: [LONG_JOB], waiting: [] },
    lastChanged: LONG_PROJECT.lastChanged,
  };
}

function largePage(): ProjectPageReply {
  return {
    project: LARGE_PROJECT,
    due: [],
    recent: [],
    jobs: { running: [], waiting: [] },
    lastChanged: LARGE_PROJECT.lastChanged,
  };
}

function renamePage(): ProjectPageReply {
  return {
    project: RENAME_PROJECT,
    due: [],
    recent: RENAME_ITEMS,
    jobs: { running: [], waiting: [] },
    lastChanged: RENAME_PROJECT.lastChanged,
  };
}

export const states: GalleryState[] = [
  {
    surface: "Project",
    state: "Loading",
    note: "The project page while its counts, promises and jobs are on their way.",
    replies: {
      "GET /api/projects/1": { wait: true },
    },
  },
  {
    surface: "Project",
    state: "New and empty",
    note: "A newly made project with no items, no promises due and no jobs, ready for its first note.",
    replies: {
      "GET /api/projects/1": pageReply(emptyPage()),
    },
  },
  {
    surface: "Project",
    state: "One item",
    note: "A project with one decision and nothing else yet.",
    replies: {
      "GET /api/projects/1": pageReply(onePage()),
    },
  },
  {
    surface: "Project",
    state: "Busy",
    lead: true,
    note: "A project with promises due, recent items and jobs both running and waiting, under its four actions; every row opens what it shows.",
    replies: {
      "GET /api/projects/1": pageReply(busyPage()),
      "GET /api/projects/1/items": {
        status: 200,
        body: { project: KITCHEN, items: KITCHEN_ITEMS },
      },
    },
  },
  {
    surface: "Project",
    state: "Waiting for your yes",
    note: "A project with one job waiting for your yes to spend and nothing running.",
    replies: {
      "GET /api/projects/1": pageReply(waitingPage()),
    },
  },
  {
    surface: "Project",
    state: "Long titles",
    note: "A project with a long name and long due, recent and job titles that wrap.",
    replies: {
      "GET /api/projects/1": pageReply(longPage()),
    },
  },
  {
    surface: "Project",
    state: "Large counts",
    note: "A project with very large counts of every kind beside its words.",
    replies: {
      "GET /api/projects/1": pageReply(largePage()),
    },
  },
  {
    surface: "Project",
    state: "The sample project",
    note: "The sample's own page says that everything in it is made up, with one button to take it out.",
    replies: {
      "GET /api/projects/1": { status: 200, body: { ...samplePage(), sample: true } },
    },
  },
  {
    surface: "Project",
    state: "Taking the sample out",
    note: "The question before the sample goes, which says what stays.",
    sample: "asked",
    replies: {
      "GET /api/projects/1": { status: 200, body: { ...samplePage(), sample: true } },
      "POST /api/sample/take-out": { status: 200, body: { items: 30 } },
    },
  },
  {
    surface: "Project",
    state: "Sample not taken out",
    note: "The sample could not be taken out: the card says so and nothing has changed.",
    sample: "taken out",
    replies: {
      "GET /api/projects/1": { status: 200, body: { ...samplePage(), sample: true } },
      "POST /api/sample/take-out": {
        status: 500,
        body: { error: "The sample could not be taken out, so nothing was changed." },
      },
    },
  },
  {
    surface: "Project",
    state: "Rename open",
    note: "The Rename a project sheet is open with Hallway cupboard in its box, and Save is off because nothing changed.",
    replies: {
      "GET /api/projects/1": pageReply(renamePage()),
    },
    rename: {},
  },
  {
    surface: "Project",
    state: "Rename refused",
    note: "Another project already has the name Kitchen refit, so the rename sheet shows the server's words and keeps what was typed.",
    replies: {
      "GET /api/projects/1": pageReply(renamePage()),
      "PUT /api/projects/1": {
        status: 409,
        body: { error: "A project with that name already exists." },
      },
    },
    rename: { type: "Kitchen refit", save: true },
  },
  {
    surface: "Project",
    state: "Rename long name",
    note: "A name over 80 characters is being typed into the Rename a project sheet, so Save is off with its reason.",
    replies: {
      "GET /api/projects/1": pageReply(busyPage()),
    },
    rename: { type: LONG_RENAME_NAME },
  },
  {
    surface: "Project",
    state: "Broken reply",
    note: "The project reply could not be read, so the page shows its plain error and Try again.",
    replies: {
      "GET /api/projects/1": { status: 200, body: { project: {} } },
    },
  },
  {
    surface: "Project",
    state: "Error",
    note: "The project did not load, with a plain reason from the Record machine.",
    replies: {
      "GET /api/projects/1": { status: 500, body: { error: "The project could not be loaded." } },
    },
  },
  {
    surface: "Project",
    state: "Offline",
    note: "The project page with no connection.",
    replies: {
      "GET /api/projects/1": { fail: true },
    },
  },
];
