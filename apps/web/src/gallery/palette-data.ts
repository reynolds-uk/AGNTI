// The command palette in every state, with made-up words typed into it.

interface GalleryReply {
  status: number;
  body: unknown;
}

type Reply = GalleryReply | { fail: true } | { wait: true };

export interface GalleryState {
  surface: string;
  state: string;
  note?: string;
  lead?: boolean;
  replies: Record<string, Reply>;
  query: string;
}

const LONG_WORD = "reconciliation".repeat(12);

const FACTORY_SET_UP: Reply = {
  status: 200,
  body: {
    on: true,
    status: {
      updatedAt: "2026-12-26T08:00:00.000Z",
      loop: "running",
      today: { passed: 2, failed: 0 },
      tasks: [
        { id: "quote-kitchen", title: "Price the kitchen refit", state: "passed" },
      ],
    },
  },
};

const TWO_FACTORIES: Reply = {
  status: 200,
  body: {
    factories: [
      {
        name: "cloud-runner",
        on: true,
        loop: "running",
        updatedAt: "2026-12-26T08:00:00.000Z",
        running: 2,
        waiting: 0,
        needsYou: 0,
      },
      {
        name: "desk-two",
        on: true,
        loop: "paused",
        updatedAt: "2026-12-26T08:00:00.000Z",
        running: 0,
        waiting: 0,
        needsYou: 0,
      },
    ],
    more: 0,
    problem: null,
  },
};

const ONE_JOB_NEEDS_YOU: Reply = {
  status: 200,
  body: {
    jobs: [
      {
        id: "job-bathroom-tiles",
        title: "Order the bathroom tiles",
        lane: "build",
        status: "needs-you",
        spentPence: 0,
        budgetPence: 6400,
        model: "small model",
        lastStep: "Waiting for your yes to pay the tile shop",
        verdict: null,
        createdAt: "2026-12-26T07:15:00.000Z",
        startedAt: "2026-12-26T07:20:00.000Z",
        endedAt: null,
      },
    ],
  },
};

const TWO_PROJECTS: Reply = {
  status: 200,
  body: {
    projects: [
      { id: 3, name: "Kitchen", life: "work" },
      { id: 7, name: "Half-term week", life: "personal" },
    ],
  },
};

export const states: GalleryState[] = [
  {
    surface: "The command palette",
    state: "Just opened",
    lead: true,
    note: "The palette just opened on the full list with nothing typed and the first row active.",
    replies: {},
    query: "",
  },
  {
    surface: "The command palette",
    state: "A word that finds several commands",
    note: "Typing settings finds three commands, with Settings first.",
    replies: {},
    query: "settings",
  },
  {
    surface: "The command palette",
    state: "A word that finds one command",
    note: "Typing shortcuts finds only the Shortcuts command.",
    replies: {},
    query: "shortcuts",
  },
  {
    surface: "The command palette",
    state: "A word that finds nothing",
    note: "Typing scaffold matches no command, so the one row searches the record for it.",
    replies: {},
    query: "scaffold",
  },
  {
    surface: "The command palette",
    state: "Factory set up",
    note: "The palette opened with the factory set up, so Open the factory is offered.",
    replies: {
      "GET /api/factory": FACTORY_SET_UP,
    },
    query: "",
  },
  {
    surface: "The command palette",
    state: "Two factories set up",
    note: "The palette opened with two factories, so each has its own Factory command.",
    replies: {
      "GET /api/factory": FACTORY_SET_UP,
      "GET /api/factories": TWO_FACTORIES,
    },
    query: "",
  },
  {
    surface: "The command palette",
    state: "A job needs you",
    note: "The palette opened with one job waiting for an answer, so it comes before the screens.",
    replies: {
      "GET /api/jobs?filter=needs-you": ONE_JOB_NEEDS_YOU,
    },
    query: "",
  },
  {
    surface: "The command palette",
    state: "A project found by name",
    note: "Typing kitchen finds the Kitchen project, with Work beneath its name.",
    replies: {
      "GET /api/projects": TWO_PROJECTS,
    },
    query: "kitchen",
  },
  {
    surface: "The command palette",
    state: "A very long word",
    note: "A single made-up word with no spaces is wrapped to two lines in the search row.",
    replies: {},
    query: LONG_WORD,
  },
];
