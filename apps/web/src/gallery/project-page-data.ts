// One project's own page in every state, with made-up data relative to today.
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

const LOADED_AT = new Date();
const NOW_MS = LOADED_AT.getTime();

function hoursAgo(hours: number): string {
  return new Date(NOW_MS - hours * 60 * 60_000).toISOString();
}

function dateDaysFromToday(days: number): string {
  const date = new Date(
    LOADED_AT.getFullYear(),
    LOADED_AT.getMonth(),
    LOADED_AT.getDate() + days,
  );
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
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
  { id: 2, text: "Clear the old units out of the kitchen.", due: dateDaysFromToday(-3) },
  { id: 1, text: "Measure the window for the blind.", due: dateDaysFromToday(-1) },
  { id: 7, text: "Pay the deposit to the joiner today.", due: dateDaysFromToday(0) },
  { id: 8, text: "Send the revised plan to the customer by Friday.", due: dateDaysFromToday(2) },
  { id: 5, text: "Order the worktop by Friday.", due: dateDaysFromToday(4) },
  { id: 3, text: "Book the electrician for the first week in March.", due: dateDaysFromToday(9) },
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

function busyPage(): ProjectPageReply {
  return {
    project: KITCHEN,
    due: KITCHEN_DUE,
    recent: KITCHEN_ITEMS.slice(0, 5),
    jobs: KITCHEN_JOBS,
    lastChanged: KITCHEN.lastChanged,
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
    note: "A newly made project with no items, no promises due and no jobs.",
    replies: {
      "GET /api/projects/1": pageReply(emptyPage()),
    },
  },
  {
    surface: "Project",
    state: "Busy",
    lead: true,
    note: "A project with promises due, recent items and jobs both running and waiting.",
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
