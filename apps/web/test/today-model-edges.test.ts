import test from "node:test";
import assert from "node:assert/strict";
import { clock, money } from "../src/dates.ts";
import {
  TODAY_BAD_DATA_REASON,
  TODAY_BRIEF_ERROR_REASON,
  TODAY_BRIEF_ERROR_TITLE,
  TODAY_EMPTY_TITLE,
  TODAY_ERROR_REASON,
  TODAY_ERROR_TITLE,
  TODAY_LOADING_LABEL,
  runFor,
  todayAnnouncement,
  todayLines,
  todaySurface,
} from "../src/today-model.ts";
import type {
  TodayInput,
  TodaySurfaceInput,
  TodaySurfaceState,
} from "../src/today-model.ts";

const NOW = new Date(2026, 11, 16, 12, 0, 0);

function hoursFromNow(hours: number): string {
  return new Date(NOW.getTime() + hours * 60 * 60 * 1000).toISOString();
}

test("empty input and an answer with every list empty give no lines", () => {
  assert.deepEqual(todayLines({} as unknown as TodayInput, NOW), []);
  assert.deepEqual(
    todayLines({ approvals: [], stuck: [], jobs: [], commitments: [] }, NOW),
    [],
  );
});

test("seven lines is the largest the default answer shows and an eighth is left out", () => {
  const jobs = Array.from({ length: 8 }, (_, index) => ({
    id: `job-${index + 1}`,
    title: `Job ${index + 1}`,
    status: "running" as const,
    endedAt: null,
  }));
  const seven = todayLines({ approvals: [], jobs: jobs.slice(0, 7) }, NOW);
  assert.equal(seven.length, 7);
  assert.deepEqual(
    seven.map((line) => [line.key, line.rank]),
    jobs.slice(0, 7).map((job, index) => [`job:${job.id}`, index + 1]),
  );

  const eight = todayLines({ approvals: [], jobs }, NOW);
  assert.equal(eight.length, 7);
  assert.equal(eight[6]?.key, "job:job-7");
  assert.equal(todayLines({ approvals: [], jobs }, NOW, 8).length, 8);
});

// Fault: a null, missing or wrong-shaped input or list threw while todayLines read it; it now gives an empty list.
test("wrong top-level types and shapes give an empty list instead of throwing", () => {
  const shapes: unknown[] = [
    null,
    undefined,
    [],
    [1, 2],
    "today",
    "",
    0,
    42,
    Number.NaN,
    true,
    false,
    () => [],
    Symbol("today"),
    0n,
  ];
  for (const shape of shapes) {
    assert.deepEqual(todayLines(shape as TodayInput, NOW), [], String(shape));
  }

  const wrongLists = {
    approvals: "none",
    jobs: {},
    stuck: 42,
    commitments: { id: 1 },
  } as unknown as TodayInput;
  assert.deepEqual(todayLines(wrongLists, NOW), []);

  const wrongRows = {
    approvals: [null, 7, "approval"],
    jobs: [null, "job", 3],
    stuck: [null, 5],
    commitments: [null, "promise"],
  } as unknown as TodayInput;
  assert.deepEqual(todayLines(wrongRows, NOW), []);
});

// Fault: a row with missing fields made todayLines throw or print undefined and NaN; missing fields now become plain safe values.
test("missing fields in rows become plain safe values", () => {
  const expiresAt = hoursFromNow(1);
  const recent = new Date(NOW.getTime() - 1000).toISOString();
  const input = {
    approvals: [{ id: "a1", expiresAt }],
    stuck: [{ id: "s1" }],
    jobs: [
      { id: "j1", status: "needs-you" },
      { id: "j2", status: "failed", endedAt: recent },
      { id: "j3", status: "running" },
      { id: "j4", status: "passed", endedAt: recent },
    ],
    commitments: [{ id: 1 }, { id: 2, due: "2026-12-16" }],
  } as unknown as TodayInput;

  const lines = todayLines(input, NOW, 20);
  for (const line of lines) {
    assert.ok(!/undefined|NaN|\[object/.test(line.words), line.words);
  }
  assert.deepEqual(
    lines.map((line) => [line.key, line.words]),
    [
      ["approval:a1", `Approve ${money(0)} for a job by ${clock(new Date(expiresAt))}`],
      ["stuck-s1", "A job has run for 0 minutes, longer than expected"],
      ["commitment-2", "A promise · due today"],
      ["job:j1", "A job needs you"],
      ["job:j2", "A job failed"],
      ["job:j3", "A job is running"],
      ["job:j4", "A job is done"],
      ["commitment-1", "A promise"],
    ],
  );
});

// Fault: non-text and non-number fields from the record were passed through or coerced; they now become safe text, zero numbers or skipped rows.
test("wrong field types in rows are ignored or shown as plain text", () => {
  const expiresAt = hoursFromNow(1);
  const input = {
    approvals: [
      { id: "good", jobTitle: { words: "no" }, amountPence: "250", expiresAt },
      { id: "bad-time", jobTitle: "Bad", amountPence: 100, expiresAt: 12345 },
    ],
    stuck: [{ id: 7, title: ["Slow"], minutes: "45" }],
    jobs: [
      { id: "j1", title: { words: "no" }, status: "running", endedAt: null },
      { id: "j2", title: "Odd", status: { kind: "failed" }, endedAt: 123 },
    ],
    commitments: [{ id: { n: 1 }, text: 42, due: 20261216 }],
  } as unknown as TodayInput;

  const lines = todayLines(input, NOW, 20);
  assert.deepEqual(lines.map((line) => line.key), [
    "approval:good",
    "stuck-7",
    "job:j1",
    "commitment-",
  ]);
  assert.equal(
    lines[0]?.words,
    `Approve ${money(0)} for a job by ${clock(new Date(expiresAt))}`,
  );
  assert.equal(lines[1]?.words, "A job has run for 0 minutes, longer than expected");
  assert.equal(lines[2]?.words, "A job is running");
  assert.equal(lines[3]?.words, "A promise");
});

test("quotes, emoji and non-English letters in text are kept whole", () => {
  const title = '  "Café" — 日本語 😀 O\'Brien  ';
  const promise = "Оплатить счёт — 付款 💸";
  const expiresAt = hoursFromNow(1);
  const input: TodayInput = {
    approvals: [
      { id: "a1", jobTitle: title, amountPence: 120, expiresAt },
    ],
    stuck: [{ id: "s1", title, minutes: 45 }],
    jobs: [{ id: "j1", title, status: "needs-you", endedAt: null }],
    commitments: [{ id: 1, text: promise, due: "2026-12-16" }],
  };

  const lines = todayLines(input, NOW, 20);
  assert.equal(
    lines[0]?.words,
    `Approve ${money(120)} for ${title} by ${clock(new Date(expiresAt))}`,
  );
  assert.equal(lines[1]?.words, `${title} has run for 45 minutes, longer than expected`);
  assert.equal(lines[2]?.words, `${promise} · due today`);
  assert.equal(lines[3]?.words, `${title} needs you`);
});

test("toString and __proto__ used as ids, titles and extra keys stay plain text", () => {
  const expiresAt = hoursFromNow(1);
  const input: TodayInput = {
    approvals: [
      { id: "__proto__", jobTitle: "toString", amountPence: 100, expiresAt },
    ],
    stuck: [{ id: "toString", title: "__proto__", minutes: 45 }],
    jobs: [
      { id: "__proto__", title: "toString", status: "needs-you", endedAt: null },
      { id: "toString", title: "constructor", status: "running", endedAt: null },
    ],
    commitments: [{ id: 1, text: "__proto__", due: "2026-12-16" }],
  };

  const lines = todayLines(input, NOW, 20);
  assert.deepEqual(lines.map((line) => line.key), [
    "approval:__proto__",
    "stuck-toString",
    "commitment-1",
    "job:__proto__",
    "job:toString",
  ]);
  assert.equal(
    lines[0]?.words,
    `Approve ${money(100)} for toString by ${clock(new Date(expiresAt))}`,
  );
  assert.equal(lines[1]?.words, "__proto__ has run for 45 minutes, longer than expected");
  assert.equal(({} as Record<string, unknown>).polluted, undefined);

  const extra = JSON.parse(
    '{"toString":"x","__proto__":{"approvals":[]},"approvals":[],"jobs":[]}',
  ) as TodayInput;
  assert.deepEqual(todayLines(extra, NOW), []);
});

// Fault: fields inherited from the prototype were read as approvals and jobs; only own fields now count.
test("fields inherited from the prototype are ignored", () => {
  const expiresAt = hoursFromNow(1);
  const inherited = Object.create({
    approvals: [{ id: "a1", jobTitle: "Old", amountPence: 100, expiresAt }],
    jobs: [{ id: "j1", title: "Old", status: "running", endedAt: null }],
  }) as TodayInput;
  assert.deepEqual(todayLines(inherited, NOW), []);

  const mixed = Object.create({
    jobs: [{ id: "ghost", title: "Ghost", status: "running", endedAt: null }],
  }) as Record<string, unknown>;
  mixed.approvals = [];
  mixed.jobs = [{ id: "real", title: "Real", status: "running", endedAt: null }];
  assert.deepEqual(
    todayLines(mixed as unknown as TodayInput, NOW).map((line) => line.key),
    ["job:real"],
  );
});

test("repeated calls give the same answer and leave the input unchanged", () => {
  const input: TodayInput = {
    approvals: [
      { id: "a1", jobTitle: "Rent run", amountPence: 120, expiresAt: hoursFromNow(2) },
    ],
    stuck: [{ id: "s1", title: "Slow job", minutes: 45 }],
    jobs: [
      { id: "j1", title: "Waiting", status: "needs-you", endedAt: null },
      { id: "j2", title: "Running", status: "running", endedAt: null },
    ],
    commitments: [
      { id: 1, text: "Send invoice", due: "2026-12-14" },
      { id: 2, text: "Think about goals", due: null },
    ],
  };
  const snapshot = JSON.parse(JSON.stringify(input)) as TodayInput;

  const first = todayLines(input, NOW, 20);
  const second = todayLines(input, NOW, 20);
  assert.deepEqual(first, second);
  assert.deepEqual(input, snapshot);

  first[0].words = "Changed";
  first.length = 0;
  assert.deepEqual(todayLines(input, NOW, 20), second);
});

test("a list of three hundred jobs gives three hundred lines when asked and seven by default", () => {
  const jobs = Array.from({ length: 300 }, (_, index) => ({
    id: `job-${index + 1}`,
    title: `Job ${index + 1}`,
    status: "needs-you" as const,
    endedAt: null,
  }));

  const all = todayLines({ approvals: [], jobs }, NOW, 300);
  assert.equal(all.length, 300);
  assert.equal(all[0]?.rank, 1);
  assert.equal(all[299]?.rank, 300);
  assert.equal(all[299]?.key, "job:job-300");
  assert.equal(all[299]?.words, "Job 300 needs you");

  const capped = todayLines({ approvals: [], jobs }, NOW);
  assert.equal(capped.length, 7);
  assert.equal(capped[6]?.key, "job:job-7");
});

test("a row with no title still gets plain words", () => {
  const expiresAt = hoursFromNow(1);
  const lines = todayLines(
    {
      approvals: [{ id: "a1", jobTitle: "", amountPence: 50, expiresAt }],
      stuck: [{ id: "s1", title: "", minutes: 45 }],
      jobs: [{ id: "j1", title: "", status: "needs-you", endedAt: null }],
      commitments: [{ id: 1, text: "", due: null }],
    },
    NOW,
    20,
  );

  assert.deepEqual(lines.map((line) => line.words), [
    `Approve ${money(50)} for a job by ${clock(new Date(expiresAt))}`,
    "A job has run for 45 minutes, longer than expected",
    "A job needs you",
    "A promise",
  ]);
});

test("a promise overdue by a second and one overdue by a year are both marked overdue", () => {
  const justAfterMidnight = new Date(2026, 11, 16, 0, 0, 1);
  const input: TodayInput = {
    approvals: [],
    jobs: [],
    commitments: [
      { id: 1, text: "Last night", due: "2026-12-15" },
      { id: 2, text: "Last year", due: "2025-12-16" },
      { id: 3, text: "Today", due: "2026-12-16" },
    ],
  };

  assert.deepEqual(todayLines(input, justAfterMidnight).map((line) => line.words), [
    "Last year · overdue",
    "Last night · overdue",
    "Today · due today",
  ]);
});

// Fault: non-text times were coerced by Date.parse or parseDue; they now leave the row out or make the promise undated.
test("rows whose times are not dates are left out or shown as undated", () => {
  const input = {
    approvals: [
      { id: "word", jobTitle: "Word", amountPence: 100, expiresAt: "not a date" },
      { id: "number", jobTitle: "Number", amountPence: 100, expiresAt: 12345 },
      { id: "none", jobTitle: "None", amountPence: 100, expiresAt: null },
    ],
    stuck: [],
    jobs: [
      { id: "failed", title: "Failed", status: "failed", endedAt: "not a date" },
      { id: "passed", title: "Passed", status: "passed", endedAt: "not a date" },
      { id: "running", title: "Running", status: "running", endedAt: null },
    ],
    commitments: [
      { id: 1, text: "Impossible day", due: "2026-02-30" },
      { id: 2, text: "Not a date", due: "tomorrow" },
    ],
  } as unknown as TodayInput;

  const lines = todayLines(input, NOW, 20);
  assert.deepEqual(lines.map((line) => line.key), [
    "job:running",
    "commitment-1",
    "commitment-2",
  ]);
  assert.deepEqual(lines.map((line) => line.words), [
    "Running is running",
    "Impossible day",
    "Not a date",
  ]);
});

test("the same id in an approval, a stuck list and a job keeps a line for each with different keys", () => {
  const expiresAt = hoursFromNow(1);
  const lines = todayLines(
    {
      approvals: [
        { id: "same", jobTitle: "Approve me", amountPence: 100, expiresAt },
      ],
      stuck: [{ id: "same", title: "Stuck", minutes: 45 }],
      jobs: [{ id: "same", title: "Needs", status: "needs-you", endedAt: null }],
    },
    NOW,
    20,
  );

  assert.deepEqual(lines.map((line) => line.key), [
    "approval:same",
    "stuck-same",
    "job:same",
  ]);
  assert.equal(new Set(lines.map((line) => line.key)).size, 3);
});

// Fault: the same job with two statuses in the job list made two lines with the same key; repeated keys are now left out.
test("the same job repeated with two statuses is shown once with one key", () => {
  const recent = new Date(NOW.getTime() - 1000).toISOString();
  const lines = todayLines(
    {
      approvals: [],
      jobs: [
        { id: "j1", title: "Same", status: "needs-you", endedAt: null },
        { id: "j1", title: "Same", status: "failed", endedAt: recent },
      ],
    },
    NOW,
    20,
  );

  assert.deepEqual(
    lines.map((line) => ({ key: line.key, words: line.words })),
    [{ key: "job:j1", words: "Same needs you" }],
  );
});

test("an answer of the older shape without the stuck list gives the same lines", () => {
  const expiresAt = hoursFromNow(1);
  const older = {
    approvals: [
      { id: "a1", jobTitle: "Rent run", amountPence: 120, expiresAt },
    ],
    jobs: [{ id: "j1", title: "Waiting", status: "needs-you", endedAt: null }],
  } as TodayInput;
  const full = {
    ...older,
    stuck: [],
    commitments: [],
  } as TodayInput;

  const olderLines = todayLines(older, NOW);
  assert.ok(olderLines.length > 0);
  assert.deepEqual(olderLines, todayLines(full, NOW));
});

test("an approval expiring exactly now is left out and one millisecond later is kept", () => {
  const atNow = new Date(NOW.getTime()).toISOString();
  const later = new Date(NOW.getTime() + 1).toISOString();
  const lines = todayLines(
    {
      approvals: [
        { id: "now", jobTitle: "Now", amountPence: 100, expiresAt: atNow },
        { id: "later", jobTitle: "Later", amountPence: 200, expiresAt: later },
      ],
      jobs: [],
    },
    NOW,
  );

  assert.deepEqual(lines.map((line) => line.key), ["approval:later"]);
});

test("a finished job at the edge of the last day is kept and one millisecond older is left out", () => {
  const day = 24 * 60 * 60 * 1000;
  const edge = new Date(NOW.getTime() - day).toISOString();
  const past = new Date(NOW.getTime() - day - 1).toISOString();
  const future = new Date(NOW.getTime() + 1).toISOString();
  const lines = todayLines(
    {
      approvals: [],
      jobs: [
        { id: "edge", title: "Edge", status: "passed", endedAt: edge },
        { id: "past", title: "Past", status: "passed", endedAt: past },
        { id: "future", title: "Future", status: "passed", endedAt: future },
      ],
    },
    NOW,
  );

  assert.deepEqual(lines.map((line) => line.key), ["job:edge"]);
});

// Fault: a non-finite or non-number duration produced NaN or Infinity in the words; it now falls back to 0 minutes.
test("runFor gives plain words for zero, one, small, large and wrong values", () => {
  assert.equal(runFor(0), "0 minutes");
  assert.equal(runFor(1), "1 minute");
  assert.equal(runFor(59), "59 minutes");
  assert.equal(runFor(60), "60 minutes");
  assert.equal(runFor(119), "119 minutes");
  assert.equal(runFor(120), "2 hours");
  assert.equal(runFor(180), "3 hours");
  assert.equal(runFor(-5), "0 minutes");
  assert.equal(runFor(1.9), "1 minute");
  assert.equal(runFor(Number.NaN), "0 minutes");
  assert.equal(runFor(Number.POSITIVE_INFINITY), "0 minutes");
  assert.equal(runFor("45" as unknown as number), "0 minutes");
});

test("an invalid date or an unusable max gives no lines", () => {
  const input: TodayInput = {
    approvals: [],
    jobs: [{ id: "j1", title: "Run", status: "running", endedAt: null }],
  };

  assert.deepEqual(todayLines(input, new Date(Number.NaN)), []);
  assert.deepEqual(todayLines(input, null as unknown as Date), []);
  assert.deepEqual(todayLines(input, NOW, Number.NaN), []);
  assert.deepEqual(todayLines(input, NOW, Number.POSITIVE_INFINITY), []);
  assert.deepEqual(todayLines(input, NOW, -1), []);
  assert.deepEqual(todayLines(input, NOW, "2" as unknown as number), []);
});

// Fault: a missing error or lines field threw or became an error state with an undefined reason; missing fields now give loading and a wrong lines shape gives a plain error.
test("todaySurface reads missing fields and wrong list shapes as plain states", () => {
  const missingError = todaySurface({
    online: true,
    loading: false,
    lines: [],
  } as unknown as TodaySurfaceInput);
  assert.equal(missingError.kind, "empty");
  if (missingError.kind === "empty") {
    assert.equal(missingError.title, TODAY_EMPTY_TITLE);
  }

  const missingLines = todaySurface({
    online: true,
    loading: false,
    error: null,
  } as unknown as TodaySurfaceInput);
  assert.equal(missingLines.kind, "loading");
  if (missingLines.kind === "loading") {
    assert.equal(missingLines.label, TODAY_LOADING_LABEL);
  }

  const badShape = todaySurface({
    online: true,
    loading: false,
    error: null,
    lines: {},
  } as unknown as TodaySurfaceInput);
  assert.equal(badShape.kind, "error");
  if (badShape.kind === "error") {
    assert.equal(badShape.title, TODAY_ERROR_TITLE);
    assert.equal(badShape.reason, TODAY_BAD_DATA_REASON);
    assert.doesNotMatch(badShape.reason, /!/);
  }

  const badRows = todaySurface({
    online: true,
    loading: false,
    error: null,
    lines: [],
    startHereRows: "rows",
  } as unknown as TodaySurfaceInput);
  assert.equal(badRows.kind, "empty");
  if (badRows.kind === "empty") {
    assert.deepEqual(badRows.startHereRows, []);
  }
});

// Fault: a non-object surface input threw, and blank or non-text error reasons came through as undefined; they now give plain states and words.
test("todaySurface keeps wrong shapes and blank errors plain", () => {
  for (const bad of [null, undefined, "today", 7, true, []]) {
    const state = todaySurface(bad as unknown as TodaySurfaceInput);
    assert.equal(state.kind, "offline", String(bad));
  }

  for (const bad of ["", "   ", 42, {}, []]) {
    const state = todaySurface({
      online: true,
      loading: false,
      error: bad as unknown as string,
      lines: [],
    });
    assert.equal(state.kind, "error", String(bad));
    if (state.kind === "error") {
      assert.equal(state.reason, TODAY_ERROR_REASON);
      assert.doesNotMatch(state.reason, /!/);
    }
  }
});

test("blank or non-text brief errors get plain fallback words", () => {
  for (const bad of ["", "   ", 42, {}, []]) {
    const state = todaySurface({
      online: true,
      loading: false,
      error: null,
      lines: [],
      briefError: bad as unknown as string,
    });
    assert.equal(state.kind, "empty", String(bad));
    if (state.kind === "empty") {
      assert.deepEqual(state.brief, {
        kind: "error",
        title: TODAY_BRIEF_ERROR_TITLE,
        reason: TODAY_BRIEF_ERROR_REASON,
      });
      assert.doesNotMatch(state.brief.reason, /!/);
    }
  }
});

// Fault: todayAnnouncement threw on null and on non-object states; it now answers plain words or an empty line.
test("todayAnnouncement answers safely for malformed states", () => {
  for (const bad of [null, undefined, "loading", 7, [], {}]) {
    assert.equal(todayAnnouncement(bad as unknown as TodaySurfaceState), "");
  }
  assert.equal(
    todayAnnouncement({ kind: "unknown" } as unknown as TodaySurfaceState),
    "",
  );
  assert.equal(
    todayAnnouncement({ kind: "loading", label: " " } as unknown as TodaySurfaceState),
    TODAY_LOADING_LABEL,
  );
  assert.equal(
    todayAnnouncement({ kind: "empty", title: "" } as unknown as TodaySurfaceState),
    "",
  );
  assert.equal(
    todayAnnouncement({
      kind: "error",
      title: "x",
      reason: "y",
    } as unknown as TodaySurfaceState),
    "",
  );
});
