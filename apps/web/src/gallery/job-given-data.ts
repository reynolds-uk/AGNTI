// The job detail sheet for a job that was given notes to read, in each of its states, with made-up data.
interface GivenState {
  surface: string;
  state: string;
  note: string;
  replies: Record<string, { status: number; body: unknown }>;
}

const NOW_MS = Date.parse("2026-12-20T09:00:00.000Z");

function minutesAgo(minutes: number): string {
  return new Date(NOW_MS - minutes * 60_000).toISOString();
}

const QUESTION = "What do my notes say about the boiler, and what is still to be done?";

const GIVEN = [
  { id: 412, name: "item-412.md", kind: "fact", title: "The boiler was fitted in 2014 and its guarantee ended in 2024.", current: true },
  { id: 398, name: "item-398.md", kind: "note", title: "The engineer said the boiler pressure drops because the expansion vessel is worn.", current: true },
  { id: 371, name: "item-371.md", kind: "decision", title: "Service the boiler every September, before the heating goes on.", current: true },
];

const ANSWER = [
  "The boiler is out of guarantee and loses pressure because its expansion vessel is worn. The vessel still has to be replaced.",
  "",
  "- The guarantee ended in 2024. [1]",
  "- The pressure drops because the expansion vessel is worn. [2]",
  "- It should be serviced every September. [3]",
  "",
  "Sources:",
  "1. item-412.md: \"its guarantee ended in 2024\"",
  "2. item-398.md: \"the expansion vessel is worn\"",
  "3. item-371.md: \"Service the boiler every September\"",
].join("\n");

function detail(job: Record<string, unknown>, steps: { at: string; line: string }[], rest: Record<string, unknown>) {
  return {
    status: 200,
    body: {
      job: {
        title: QUESTION,
        lane: "research",
        model: null,
        budgetPence: 0,
        spentPence: 0,
        lastStep: steps[steps.length - 1]?.line ?? null,
        verdict: null,
        createdAt: minutesAgo(12),
        startedAt: minutesAgo(11),
        endedAt: null,
        ask: QUESTION,
        projectId: null,
        ...job,
      },
      approvals: [],
      steps,
      ...rest,
    },
  };
}

const GIVEN_STEP = { at: minutesAgo(12), line: "Given 3 items you said are public: 412, 398, 371" };
const SENT_STEP = { at: minutesAgo(11), line: "Sent to the workshop: 3 items, no web, no tools, may spend £0.00" };

export const givenStates: GivenState[] = [
  {
    surface: "Job detail",
    state: "Reading your notes",
    note: "A research job at work, with the notes it was given listed under it.",
    replies: {
      "GET /api/jobs/job-boiler-reading": detail(
        { id: "job-boiler-reading", status: "running" },
        [GIVEN_STEP, SENT_STEP, { at: minutesAgo(9), line: "writing the answer" }],
        { given: GIVEN, answerItemId: null },
      ),
    },
  },
  {
    surface: "Job detail",
    state: "Answer kept in the record",
    note: "A passed research job with its answer, which is already kept, and the notes it was given.",
    replies: {
      "GET /api/jobs/job-boiler-kept": detail(
        { id: "job-boiler-kept", status: "passed", endedAt: minutesAgo(5), result: ANSWER },
        [
          GIVEN_STEP,
          SENT_STEP,
          { at: minutesAgo(9), line: "writing the answer" },
          { at: minutesAgo(6), line: "checked: passed" },
          { at: minutesAgo(5), line: "Kept the checked answer in the record as item 430" },
        ],
        { given: GIVEN, answerItemId: 430 },
      ),
    },
  },
  {
    surface: "Job detail",
    state: "Answer taken back",
    note: "A passed research job whose kept answer was taken back later, so its words are not shown.",
    replies: {
      "GET /api/jobs/job-boiler-gone": detail(
        { id: "job-boiler-gone", status: "passed", endedAt: minutesAgo(5) },
        [GIVEN_STEP, SENT_STEP, { at: minutesAgo(5), line: "Kept the checked answer in the record as item 430" }],
        { given: GIVEN.slice(0, 1), answerItemId: null },
      ),
    },
  },
  {
    surface: "Job detail",
    state: "Notes changed before it was sent",
    note: "A job that was not sent, with one note since replaced and one no longer readable, and Start again.",
    replies: {
      "GET /api/jobs/job-boiler-not-sent": detail(
        {
          id: "job-boiler-not-sent",
          status: "failed",
          endedAt: minutesAgo(10),
          verdict: "not sent: item 398 has been replaced by a newer version: choose the current one",
        },
        [GIVEN_STEP],
        {
          given: [GIVEN[0], { ...GIVEN[1], current: false }, { id: 207, name: "item-207.md", kind: null, title: null, current: false }],
          answerItemId: null,
        },
      ),
    },
  },
];
