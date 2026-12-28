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

const LOADED_AT = new Date();

function minutesAgo(minutes: number): string {
  return new Date(LOADED_AT.getTime() - minutes * 60_000).toISOString();
}

function minutesAhead(minutes: number): string {
  return new Date(LOADED_AT.getTime() + minutes * 60_000).toISOString();
}

export const states: GalleryState[] = [
  {
    surface: "Job detail",
    state: "Loading",
    note: "The detail sheet while a job's steps and approvals are on their way.",
    replies: {
      "GET /api/jobs/job-kitchen": { wait: true },
    },
  },
  {
    surface: "Job detail",
    state: "Just started",
    note: "A queued job that has no steps or approvals yet.",
    replies: {
      "GET /api/jobs/job-half-term": {
        status: 200,
        body: {
          job: {
            id: "job-half-term",
            title: "Plan the half-term week",
            lane: "research",
            status: "queued",
            model: null,
            budgetPence: 400,
            spentPence: 0,
            lastStep: null,
            verdict: null,
            createdAt: minutesAgo(2),
            startedAt: null,
            endedAt: null,
          },
          approvals: [],
          steps: [],
        },
      },
    },
  },
  {
    surface: "Job detail",
    state: "One step",
    note: "A passed job with one step, one plain result and a small spend.",
    replies: {
      "GET /api/jobs/job-one-step": {
        status: 200,
        body: {
          job: {
            id: "job-one-step",
            title: "Read the meter readings",
            lane: "research",
            status: "passed",
            model: null,
            budgetPence: 600,
            spentPence: 110,
            lastStep: "Checked the meter reading",
            verdict: "The meter reading matches the last bill.",
            createdAt: minutesAgo(80),
            startedAt: minutesAgo(78),
            endedAt: minutesAgo(70),
          },
          approvals: [],
          steps: [
            { at: minutesAgo(76), line: "Read the meter reading from the hallway" },
          ],
        },
      },
    },
  },
  {
    surface: "Job detail",
    state: "Running with eight steps",
    note: "A running job with eight steps, newest first and a spend so far.",
    replies: {
      "GET /api/jobs/job-kitchen": {
        status: 200,
        body: {
          job: {
            id: "job-kitchen",
            title: "Price the kitchen refit",
            lane: "build",
            status: "running",
            model: null,
            budgetPence: 4500,
            spentPence: 620,
            lastStep: "Checking the worktop prices",
            verdict: null,
            createdAt: minutesAgo(42),
            startedAt: minutesAgo(38),
            endedAt: null,
          },
          approvals: [],
          steps: [
            { at: minutesAgo(38), line: "Started on the kitchen refit" },
            { at: minutesAgo(34), line: "Read the measurements from the survey" },
            { at: minutesAgo(30), line: "Opened the kitchen plans" },
            { at: minutesAgo(25), line: "Checked the position of the plumbing" },
            { at: minutesAgo(20), line: "Compared two unit suppliers" },
            { at: minutesAgo(15), line: "Listed the worktop options" },
            { at: minutesAgo(10), line: "Checked delivery times for the units" },
            { at: minutesAgo(4), line: "Checking the worktop prices" },
          ],
        },
      },
    },
  },
  {
    surface: "Job detail",
    state: "Waiting for approval",
    note: "A job that needs your yes before it can spend on scaffold hire.",
    replies: {
      "GET /api/jobs/job-scaffold": {
        status: 200,
        body: {
          job: {
            id: "job-scaffold",
            title: "Book the scaffold hire for the roof repair",
            lane: "build",
            status: "needs-you",
            model: null,
            budgetPence: 3500,
            spentPence: 120,
            lastStep: "Waiting for your yes to spend",
            verdict: null,
            createdAt: minutesAgo(22),
            startedAt: minutesAgo(18),
            endedAt: null,
          },
          approvals: [
            {
              id: "approval-scaffold-1",
              jobId: "job-scaffold",
              kind: "spend",
              amountPence: 3500,
              reason: "Spend up to £35.00 on: Book the scaffold hire for the roof repair",
              state: "waiting",
              createdAt: minutesAgo(4),
              expiresAt: minutesAhead(23 * 60),
              answeredAt: null,
              answeredHow: null,
            },
          ],
          steps: [
            { at: minutesAgo(18), line: "Started on the roof repair quote" },
            { at: minutesAgo(11), line: "Compared two scaffold hire quotes" },
          ],
        },
      },
    },
  },
  {
    surface: "Job detail",
    state: "Finished with a good verdict",
    note: "A passed job with a result and the reasons behind it.",
    replies: {
      "GET /api/jobs/job-floor": {
        status: 200,
        body: {
          job: {
            id: "job-floor",
            title: "Compare three quotes for the garden room floor",
            lane: "research",
            status: "passed",
            model: null,
            budgetPence: 2000,
            spentPence: 480,
            lastStep: "Checking the result",
            verdict: "Found three floor fitters; the best quote is £1,850 and two can start next week.",
            createdAt: minutesAgo(195),
            startedAt: minutesAgo(190),
            endedAt: minutesAgo(150),
          },
          approvals: [],
          steps: [
            { at: minutesAgo(190), line: "Started on the floor quotes" },
            { at: minutesAgo(180), line: "Read the measurements for the garden room" },
            { at: minutesAgo(168), line: "Compared three floor fitters" },
            { at: minutesAgo(154), line: "Checking the result" },
          ],
        },
      },
    },
  },
  {
    surface: "Job detail",
    state: "Finished, long result",
    lead: true,
    note: "A passed job with a long result, a list, a code block and the sources it rests on.",
    replies: {
      "GET /api/jobs/job-garden-room": {
        status: 200,
        body: {
          job: {
            id: "job-garden-room",
            title: "Plan the garden room floor, the roof repair and the paint for the hallway",
            lane: "research",
            status: "passed",
            model: null,
            budgetPence: 2400,
            spentPence: 860,
            lastStep: "Checking the result",
            verdict: "Found three floor fitters and two roofers.",
            result: [
              "The garden room floor can be done in three weeks. The best quote is £1,850 from the fitter who can start next week.",
              "",
              "What to check before you choose:",
              "",
              "- The quote includes removing the old floor and taking it away.",
              "- The damp course is checked before the new floor goes down.",
              "- The roof repair can wait until the spring unless rain gets in.",
              "",
              "Sample estimate line:",
              "",
              "```",
              "floor + roof = 1850 + 640",
              "```",
              "",
              "Keep the written quotes together so the figures can be compared later. Ask each fitter to confirm the start date in writing.",
            ].join("\n"),
            createdAt: minutesAgo(195),
            startedAt: minutesAgo(190),
            endedAt: minutesAgo(150),
            ask: "Plan the garden room floor, the roof repair and the paint for the hallway.",
            projectId: 3,
            projectName: "Kitchen refit",
          },
          approvals: [],
          steps: [
            { at: minutesAgo(190), line: "Started on the garden room and roof quotes" },
            { at: minutesAgo(180), line: "Read the measurements for the garden room" },
            { at: minutesAgo(168), line: "Compared three floor fitters" },
            { at: minutesAgo(154), line: "Checking the result" },
          ],
          sources: [
            {
              n: 1,
              id: 101,
              kind: "note",
              text: "The garden room faces south and needs a floor that takes the sun.",
              origin: "said",
              source: {
                title: "Garden room measurements",
                locator: "garden-room.md, line 12",
                kind: "conversation",
              },
              passage: "The floor takes the sun all afternoon.",
              at: minutesAgo(300),
            },
            {
              n: 2,
              id: 102,
              kind: "decision",
              text: "Use the fitter who can start next week.",
              origin: "said",
              source: {
                title: "Roof repair quotes",
                locator: "roof-quotes.md, line 4",
                kind: "file",
              },
              passage: null,
              at: minutesAgo(288),
            },
          ],
        },
      },
    },
  },
  {
    surface: "Job detail",
    state: "Kept in the record",
    note: "A passed job whose result has been kept as a note in the job's project, with Undo.",
    replies: {
      "GET /api/jobs/job-porch-paint": {
        status: 200,
        body: {
          job: {
            id: "job-porch-paint",
            title: "Check the paint match for the porch",
            lane: "build",
            status: "passed",
            model: null,
            budgetPence: 800,
            spentPence: 210,
            lastStep: "Checking the result",
            verdict: "The porch paint matches the front door.",
            result: "The porch paint matches the front door. The nearest match is the satin finish, and one coat covers the porch rail.",
            createdAt: minutesAgo(90),
            startedAt: minutesAgo(88),
            endedAt: minutesAgo(72),
            ask: "Check the paint match for the porch and the front door.",
            projectId: 3,
            projectName: "Kitchen refit",
          },
          approvals: [],
          steps: [
            { at: minutesAgo(88), line: "Started on the porch paint match" },
            { at: minutesAgo(76), line: "Checking the result" },
          ],
          sources: [
            {
              n: 1,
              id: 103,
              kind: "fact",
              text: "The front door is painted satin black.",
              origin: "said",
              source: {
                title: "Front door paint",
                locator: "front-door.md, line 2",
                kind: "conversation",
              },
              passage: null,
              at: minutesAgo(160),
            },
          ],
        },
      },
      "POST /api/records": {
        status: 201,
        body: {
          item: {
            id: 77,
            kind: "note",
            text: "The porch paint matches the front door. The nearest match is the satin finish, and one coat covers the porch rail.",
            origin: "said",
            passage: null,
            importedAt: minutesAgo(0),
            retractedAt: null,
            source: { title: "Said in AGNTI", locator: null, kind: "conversation" },
          },
          undoUntil: minutesAhead(5),
        },
      },
      "POST /api/records/77/undo": {
        status: 200,
        body: { undone: true },
      },
    },
  },
  {
    surface: "Job detail",
    state: "Finished with a poor verdict",
    note: "A failed job whose verdict gives two reasons.",
    replies: {
      "GET /api/jobs/job-hallway-paint": {
        status: 200,
        body: {
          job: {
            id: "job-hallway-paint",
            title: "Check which paint suits the damp hallway",
            lane: "research",
            status: "failed",
            model: null,
            budgetPence: 1200,
            spentPence: 360,
            lastStep: "Checked the paint samples",
            verdict: "The paint match could not be confirmed; the samples were too different in daylight.",
            createdAt: minutesAgo(122),
            startedAt: minutesAgo(120),
            endedAt: minutesAgo(85),
          },
          approvals: [],
          steps: [
            { at: minutesAgo(120), line: "Started on the hallway paint check" },
            { at: minutesAgo(108), line: "Read the colour notes from the survey" },
            { at: minutesAgo(92), line: "Checked the paint samples" },
          ],
        },
      },
    },
  },
  {
    surface: "Job detail",
    state: "Stopped by the person",
    note: "A job stopped on purpose, with no verdict or reasons.",
    replies: {
      "GET /api/jobs/job-front-door": {
        status: 200,
        body: {
          job: {
            id: "job-front-door",
            title: "Check the paint colour match for the front door",
            lane: "build",
            status: "stopped",
            model: null,
            budgetPence: 1000,
            spentPence: 150,
            lastStep: "Checking the paint sample",
            verdict: null,
            createdAt: minutesAgo(72),
            startedAt: minutesAgo(70),
            endedAt: minutesAgo(62),
          },
          approvals: [],
          steps: [
            { at: minutesAgo(70), line: "Started on the front door colour check" },
            { at: minutesAgo(64), line: "Checking the paint sample" },
          ],
        },
      },
    },
  },
  {
    surface: "Job detail",
    state: "Failed with a plain reason",
    note: "A job that failed with one plain sentence as its reason.",
    replies: {
      "GET /api/jobs/job-porch-list": {
        status: 200,
        body: {
          job: {
            id: "job-porch-list",
            title: "Draft the snagging list for the new porch",
            lane: "build",
            status: "failed",
            model: null,
            budgetPence: 800,
            spentPence: 0,
            lastStep: "Started on the snagging list",
            verdict: "The workshop could not be reached.",
            createdAt: minutesAgo(37),
            startedAt: minutesAgo(35),
            endedAt: minutesAgo(30),
          },
          approvals: [],
          steps: [
            { at: minutesAgo(35), line: "Started on the snagging list" },
          ],
        },
      },
    },
  },
  {
    surface: "Job detail",
    state: "Long titles",
    note: "A job with a long title, a long last step and long step lines that wrap to two lines.",
    replies: {
      "GET /api/jobs/job-long-title": {
        status: 200,
        body: {
          job: {
            id: "job-long-title",
            title: "Compare three quotes for repairing the garden wall, replacing the gate and repainting the shed",
            lane: "build",
            status: "running",
            model: null,
            budgetPence: 2600,
            spentPence: 390,
            lastStep: "Checking which quote includes removing the old gate posts and the broken panel",
            verdict: null,
            createdAt: minutesAgo(52),
            startedAt: minutesAgo(49),
            endedAt: null,
          },
          approvals: [],
          steps: [
            { at: minutesAgo(49), line: "Started on the garden wall, gate and shed quotes" },
            { at: minutesAgo(44), line: "Read the measurements for the wall, the gate posts and the shed panels" },
            { at: minutesAgo(38), line: "Listed what each quote leaves out, including rubble removal and paint" },
            { at: minutesAgo(30), line: "Checking which quote includes removing the old gate posts and the broken panel" },
          ],
        },
      },
    },
  },
  {
    surface: "Job detail",
    state: "Error",
    note: "The steps and approvals did not load, with the server's plain reason.",
    replies: {
      "GET /api/jobs/job-scaffold": {
        status: 500,
        body: { error: "The job's steps could not be loaded." },
      },
    },
  },
  {
    surface: "Job detail",
    state: "Offline",
    note: "The detail sheet with no connection.",
    replies: {
      "GET /api/jobs/job-half-term": { fail: true },
    },
  },
];
