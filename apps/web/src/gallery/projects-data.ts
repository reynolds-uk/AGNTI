// The Projects screen and the packs sheet in every state, with made-up data dated near the 20th of December 2026.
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

interface PackSummary {
  name: string;
  files: number;
  items: number;
  lastImported: string;
}

const NEAR_20TH = Date.parse("2026-12-25T18:00:00.000Z");

function hoursAgo(hours: number): string {
  return new Date(NEAR_20TH - hours * 60 * 60_000).toISOString();
}

function daysAgo(days: number): string {
  return hoursAgo(days * 24);
}

function summary(
  id: number,
  name: string,
  life: Life,
  counts: ProjectCounts,
  lastChanged = hoursAgo(5 + id),
): ProjectSummary {
  const total = counts.fact + counts.decision + counts.commitment + counts.note;
  return { id, name, life, counts, total, lastChanged };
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

function projectsReply(projects: ProjectSummary[]): Reply {
  return { status: 200, body: { projects } };
}

function detailReply(project: ProjectSummary, items: ProjectItem[]): Reply {
  return { status: 200, body: { project, items } };
}

function packsReply(packs: PackSummary[]): Reply {
  return { status: 200, body: { packs } };
}

function errorReply(message: string): Reply {
  return { status: 500, body: { error: message } };
}

const KITCHEN: ProjectSummary = summary(1, "Kitchen refit", "work", {
  fact: 3,
  decision: 2,
  commitment: 2,
  note: 1,
}, hoursAgo(4));

const TWELVE_PROJECTS: ProjectSummary[] = [
  KITCHEN,
  summary(2, "Bathroom refit", "work", { fact: 2, decision: 2, commitment: 1, note: 1 }),
  summary(3, "Garden room", "work", { fact: 4, decision: 3, commitment: 2, note: 3 }),
  summary(4, "Roof repair", "work", { fact: 2, decision: 1, commitment: 2, note: 1 }),
  summary(5, "Hall and stairs", "work", { fact: 3, decision: 2, commitment: 1, note: 2 }),
  summary(6, "Driveway quotes", "work", { fact: 2, decision: 2, commitment: 1, note: 1 }),
  summary(7, "Half-term week", "personal", { fact: 4, decision: 3, commitment: 4, note: 3 }),
  summary(8, "Family meal plan", "personal", { fact: 2, decision: 2, commitment: 2, note: 2 }),
  summary(9, "Summer holiday", "personal", { fact: 5, decision: 4, commitment: 3, note: 4 }),
  summary(10, "Loft clear-out", "personal", { fact: 1, decision: 1, commitment: 1, note: 2 }),
  summary(11, "Car service", "personal", { fact: 1, decision: 1, commitment: 1, note: 0 }),
  summary(12, "Workshop sign", "work", { fact: 0, decision: 1, commitment: 0, note: 1 }),
];

const OPEN_KITCHEN: ProjectSummary = summary(1, "Kitchen refit", "work", {
  fact: 8,
  decision: 7,
  commitment: 8,
  note: 7,
}, hoursAgo(3));

const OPEN_KITCHEN_ITEMS: ProjectItem[] = [
  item(30, "commitment", "Clear the old units out of the kitchen.", daysAgo(9), "Site visit notes"),
  item(29, "fact", "The electric cooker has its own circuit.", daysAgo(8), "Electrician's note"),
  item(28, "note", "The new oven is in the garage.", daysAgo(8), "Customer message"),
  item(27, "commitment", "Ring the plumber about the radiator valve.", daysAgo(7), "Call with the joiner"),
  item(26, "decision", "Take the wall out on Tuesday.", daysAgo(7), "Kitchen plan"),
  item(25, "fact", "The ceiling height is two and a half metres.", daysAgo(6), "Site visit notes"),
  item(24, "note", "The waste collection is booked for Wednesday.", daysAgo(6), "Site visit notes"),
  item(23, "commitment", "Collect the tiles from the yard on Tuesday morning.", daysAgo(5), "Order confirmation"),
  item(22, "decision", "Use a light grey tile for the splashback.", daysAgo(5), "Tile sample sheet"),
  item(21, "fact", "The stopcock is under the sink on the right.", daysAgo(4), "Site visit notes"),
  item(20, "note", "The dust sheet needs to stay over the hallway.", daysAgo(4), "Call with the joiner"),
  item(19, "commitment", "Pay the deposit to the joiner.", daysAgo(3), "Order confirmation"),
  item(18, "decision", "Move the fridge to the back wall.", daysAgo(3), "Kitchen plan"),
  item(17, "fact", "The existing tiles are fixed to plasterboard.", daysAgo(2), "Site visit notes"),
  item(16, "note", "The worktop quote includes a sink cut-out.", daysAgo(2), "Supplier quote"),
  item(15, "commitment", "Measure the window for the blind.", daysAgo(1), "Kitchen plan"),
  item(14, "decision", "Order brass handles for the drawers.", daysAgo(1), "Customer message"),
  item(13, "fact", "The window opening is one metre wide.", daysAgo(1), "Site visit notes"),
  item(12, "note", "The tile shop has two boxes in stock.", hoursAgo(56), "Tile sample sheet"),
  item(11, "commitment", "Book the electrician for the first week in March.", hoursAgo(54), "Electrician's note"),
  item(10, "decision", "Keep the sink under the window.", hoursAgo(52), "Kitchen plan"),
  item(9, "fact", "The floor joists under the sink are sound.", hoursAgo(50), "Site visit notes"),
  item(8, "note", "The joiner can start on the 8th.", hoursAgo(32), "Call with the joiner"),
  item(7, "commitment", "Order the worktop by Friday.", hoursAgo(30), "Supplier quote"),
  item(6, "decision", "Fit a full-height cupboard on the left.", hoursAgo(28), "Kitchen plan"),
  item(5, "fact", "The boiler sits on the left-hand wall and cannot be moved.", hoursAgo(26), "Site visit notes"),
  item(4, "note", "The customer would like the work finished before Easter.", hoursAgo(9), "Customer message"),
  item(3, "commitment", "Send the revised plan to the customer.", hoursAgo(7), "Call with the joiner"),
  item(2, "fact", "The kitchen back wall runs to three and a half metres.", hoursAgo(5), "Site visit notes"),
  item(1, "decision", "Use a quartz worktop instead of timber.", hoursAgo(3), "Customer message"),
];

const THREE_PACKS: PackSummary[] = [
  {
    name: "Building quotes",
    files: 3,
    items: 14,
    lastImported: daysAgo(2),
  },
  {
    name: "Family week",
    files: 4,
    items: 22,
    lastImported: daysAgo(5),
  },
  {
    name: "Home repairs",
    files: 2,
    items: 8,
    lastImported: daysAgo(9),
  },
];

// One pack has a negative file count, which the packs reader refuses.
const BROKEN_PACKS: PackSummary[] = [
  THREE_PACKS[0]!,
  THREE_PACKS[1]!,
  {
    name: "Old price list",
    files: -1,
    items: 6,
    lastImported: daysAgo(7),
  },
];

const ONE_PACK: PackSummary = {
  name: "Garden plans",
  files: 2,
  items: 9,
  lastImported: daysAgo(1),
};

const LONG_TITLE_PROJECTS: ProjectSummary[] = [
  summary(41, "Repaint the front room, hall, stairs and landing before the family visit at Easter", "work", {
    fact: 4,
    decision: 3,
    commitment: 2,
    note: 1,
  }, daysAgo(1)),
  summary(42, "Plan the summer trip along the north coast with every castle and garden on the way home", "personal", {
    fact: 2,
    decision: 2,
    commitment: 3,
    note: 2,
  }, daysAgo(6)),
];

const LONG_TITLE_PACKS: PackSummary[] = [
  {
    name: "Quotes and measurements for the whole garden room and roof repair",
    files: 4,
    items: 18,
    lastImported: daysAgo(1),
  },
  {
    name: "Family notes for the summer trip, stopping at every castle and garden",
    files: 2,
    items: 9,
    lastImported: daysAgo(7),
  },
];

const LARGE_PROJECT: ProjectSummary = summary(51, "Whole house inventory", "work", {
  fact: 500000,
  decision: 400000,
  commitment: 300000,
  note: 300000,
}, daysAgo(1));

const LARGE_PACK: PackSummary = {
  name: "Whole house inventory",
  files: 12000,
  items: 1500000,
  lastImported: daysAgo(2),
};

const EMPTY_PROJECT: ProjectSummary = summary(14, "Spare room shelf", "personal", {
  fact: 0,
  decision: 0,
  commitment: 0,
  note: 0,
}, daysAgo(3));

const ONE_ITEM_PROJECT: ProjectSummary = summary(13, "Porch step", "work", {
  fact: 0,
  decision: 1,
  commitment: 0,
  note: 0,
}, daysAgo(2));

const ONE_ITEM: ProjectItem[] = [
  item(1, "decision", "Use a single stone slab for the porch step.", daysAgo(2), "Site visit notes"),
];

export const states: GalleryState[] = [
  {
    surface: "Projects",
    state: "Loading",
    note: "The Projects screen while projects and packs are on their way.",
    replies: {
      "GET /api/projects": { wait: true },
      "GET /api/packs": { wait: true },
    },
  },
  {
    surface: "Projects",
    state: "No projects",
    note: "No projects yet, with the add button ready and no packs loaded.",
    replies: {
      "GET /api/projects": projectsReply([]),
      "GET /api/packs": packsReply([]),
    },
  },
  {
    surface: "Projects",
    state: "One project",
    note: "One work project with its item count and no packs loaded.",
    replies: {
      "GET /api/projects": projectsReply([KITCHEN]),
      "GET /api/packs": packsReply([]),
    },
  },
  {
    surface: "Projects",
    state: "Twelve projects",
    lead: true,
    note: "Twelve work and personal projects with varied counts of every kind.",
    replies: {
      "GET /api/projects": projectsReply(TWELVE_PROJECTS),
      "GET /api/packs": packsReply([]),
    },
  },
  {
    surface: "Projects",
    state: "One project open",
    note: "The kitchen refit panel open with thirty items across every kind.",
    replies: {
      "GET /api/projects": projectsReply([OPEN_KITCHEN]),
      "GET /api/projects/1/items": detailReply(OPEN_KITCHEN, OPEN_KITCHEN_ITEMS),
      "GET /api/packs": packsReply([]),
    },
  },
  {
    surface: "Projects",
    state: "No packs",
    note: "Two projects with the packs section empty and its next step link.",
    replies: {
      "GET /api/projects": projectsReply(TWELVE_PROJECTS.slice(0, 2)),
      "GET /api/packs": packsReply([]),
    },
  },
  {
    surface: "Projects",
    state: "One pack",
    note: "One work project and one loaded pack, with the pack's sheet open.",
    replies: {
      "GET /api/projects": projectsReply([KITCHEN]),
      "GET /api/packs": packsReply([ONE_PACK]),
    },
  },
  {
    surface: "Projects",
    state: "Three packs",
    note: "Three loaded packs, with the first pack's sheet open.",
    replies: {
      "GET /api/projects": projectsReply([KITCHEN]),
      "GET /api/packs": packsReply(THREE_PACKS),
    },
  },
  {
    surface: "Projects",
    state: "Project with no items",
    note: "The spare room shelf project open and its panel says no items yet.",
    replies: {
      "GET /api/projects": projectsReply([EMPTY_PROJECT]),
      "GET /api/projects/14/items": detailReply(EMPTY_PROJECT, []),
      "GET /api/packs": packsReply([]),
    },
  },
  {
    surface: "Projects",
    state: "Project items loading",
    note: "The kitchen refit panel open while its thirty items are on their way.",
    replies: {
      "GET /api/projects": projectsReply([OPEN_KITCHEN]),
      "GET /api/projects/1/items": { wait: true },
      "GET /api/packs": packsReply([]),
    },
  },
  {
    surface: "Projects",
    state: "Project items failed",
    note: "The kitchen refit panel open with the items reply refused and Try again ready.",
    replies: {
      "GET /api/projects": projectsReply([KITCHEN]),
      "GET /api/projects/1/items": errorReply("The project's items could not be loaded."),
      "GET /api/packs": packsReply([]),
    },
  },
  {
    surface: "Projects",
    state: "One item",
    note: "The porch step project open with a single decision item.",
    replies: {
      "GET /api/projects": projectsReply([ONE_ITEM_PROJECT]),
      "GET /api/projects/13/items": detailReply(ONE_ITEM_PROJECT, ONE_ITEM),
      "GET /api/packs": packsReply([]),
    },
  },
  {
    surface: "Projects",
    state: "Project open offline",
    note: "The kitchen refit panel open after the connection drops, with its offline row and Try again.",
    replies: {
      "GET /api/projects": projectsReply([KITCHEN]),
      "GET /api/projects/1/items": { fail: true },
      "GET /api/packs": { fail: true },
    },
  },
  {
    surface: "Projects",
    state: "Long titles",
    note: "Long project and pack names wrap to two lines above their counts and last change.",
    replies: {
      "GET /api/projects": projectsReply(LONG_TITLE_PROJECTS),
      "GET /api/packs": packsReply(LONG_TITLE_PACKS),
    },
  },
  {
    surface: "Projects",
    state: "Large counts",
    note: "A project and pack with very large item and file counts beside their words.",
    replies: {
      "GET /api/projects": projectsReply([LARGE_PROJECT]),
      "GET /api/packs": packsReply([LARGE_PACK]),
    },
  },
  {
    surface: "Projects",
    state: "One broken pack",
    note: "Three packs with one bad file count, so the packs list shows its error.",
    replies: {
      "GET /api/projects": projectsReply([KITCHEN]),
      "GET /api/packs": packsReply(BROKEN_PACKS),
    },
  },
  {
    surface: "Projects",
    state: "Error",
    note: "The projects and packs did not load, with plain reasons from the Record machine.",
    replies: {
      "GET /api/projects": errorReply("The projects could not be loaded."),
      "GET /api/packs": errorReply("The packs could not be loaded."),
    },
  },
  {
    surface: "Projects",
    state: "Offline",
    note: "The Projects screen with no connection.",
    replies: {
      "GET /api/projects": { fail: true },
      "GET /api/packs": { fail: true },
    },
  },
];
