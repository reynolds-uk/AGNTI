import { test } from "node:test";
import assert from "node:assert/strict";
import { when } from "../src/dates.ts";
import {
  BRIEF_EMPTY_BODY,
  BRIEF_EMPTY_TITLE,
  BRIEF_ERROR_REASON,
  BRIEF_ERROR_TITLE,
  BRIEF_LOADING_LABEL,
  BRIEF_OFFLINE_BODY,
  BRIEF_OFFLINE_TITLE,
  BRIEF_OFFLINE_WHY,
  briefAnnouncement,
  briefSurface,
  briefView,
} from "../src/brief-model.ts";
import type {
  Brief,
  BriefSurfaceInput,
  BriefSurfaceState,
} from "../src/brief-model.ts";

function at(hours: number, minutes: number): Date {
  return new Date(2026, 11, 17, hours, minutes, 0, 0);
}

function brief(overrides: Partial<Brief> = {}): Brief {
  return {
    headline: "Two things are waiting.",
    sections: [{ title: "Work", lines: ["Send the invoice."] }],
    madeAt: at(9, 0).toISOString(),
    ...overrides,
  };
}

function input(overrides: Partial<BriefSurfaceInput> = {}): BriefSurfaceInput {
  return {
    online: true,
    brief: null,
    now: at(10, 0),
    loading: false,
    error: null,
    ...overrides,
  };
}

test("an empty brief object is the empty state with plain words and no stale note", () => {
  const empty = brief({ headline: "", sections: [], madeAt: "" });
  const view = briefView(empty, at(10, 0));

  assert.deepEqual(view, {
    title: "Good morning",
    headline: "",
    time: "",
    sections: [],
    stale: false,
  });

  const state = briefSurface(input({ brief: empty }));
  assert.equal(state.kind, "empty");
  if (state.kind !== "empty") throw new Error("expected empty");
  assert.equal(state.title, BRIEF_EMPTY_TITLE);
  assert.equal(state.body, BRIEF_EMPTY_BODY);
  assert.equal("action" in state, false);
  assert.equal(briefAnnouncement(state), `${BRIEF_EMPTY_TITLE}.`);
});

// Fault: a null or non-object surface input threw instead of giving the plain offline state.
test("a null or wrongly shaped surface input falls back to offline without throwing", () => {
  for (const bad of [null, undefined, [], "brief", 7, true]) {
    const state = briefSurface(bad as unknown as BriefSurfaceInput);
    assert.equal(state.kind, "offline", String(bad));
    if (state.kind !== "offline") throw new Error("expected offline");
    assert.equal(state.title, BRIEF_OFFLINE_TITLE);
    assert.equal(state.body, BRIEF_OFFLINE_BODY);
    assert.equal(state.why, BRIEF_OFFLINE_WHY);
  }

  for (const online of ["yes", 1, {}, null, undefined]) {
    const state = briefSurface(
      input({ online: online as unknown as boolean }),
    );
    assert.equal(state.kind, "offline", String(online));
  }
});

// Fault: a null or wrongly shaped brief threw when the view read its fields.
test("a null, array or wrongly shaped brief view input gives a safe empty view", () => {
  for (const bad of [null, undefined, [], "brief", 7, true]) {
    const view = briefView(bad as unknown as Brief, at(10, 0));
    assert.deepEqual(view, {
      title: "Good morning",
      headline: "",
      time: "",
      sections: [],
      stale: false,
    });
  }
});

test("missing fields in a brief and its sections become plain empty values", () => {
  const bare = briefView({} as unknown as Brief, at(10, 0));
  assert.deepEqual(bare, {
    title: "Good morning",
    headline: "",
    time: "",
    sections: [],
    stale: false,
  });

  const partial = briefView(
    {
      sections: [{}, { title: "Work" }, { lines: ["One"] }],
    } as unknown as Brief,
    at(10, 0),
  );
  assert.deepEqual(partial.sections, [
    { title: "", lines: [], more: 0 },
    { title: "Work", lines: [], more: 0 },
    { title: "", lines: ["One"], more: 0 },
  ]);

  const missingNow = briefSurface({
    online: true,
    brief: brief(),
    loading: false,
    error: null,
  } as unknown as BriefSurfaceInput);
  assert.equal(missingNow.kind, "one");
});

// Fault: wrong types and shapes in a brief threw while the view mapped its sections and lines.
test("wrong types and shapes in a brief become plain safe text and lists", () => {
  const raw = {
    headline: 42,
    sections: [
      null,
      undefined,
      "Work",
      7,
      [],
      { title: 9, lines: "no" },
      { title: "__proto__", lines: ["Kept", null, 3, {}, true] },
    ],
    madeAt: { at: "now" },
  } as unknown as Brief;

  const view = briefView(raw, at(10, 0));
  assert.equal(view.headline, "");
  assert.deepEqual(view.sections, [
    { title: "", lines: [], more: 0 },
    { title: "__proto__", lines: ["Kept"], more: 0 },
  ]);
  assert.equal(view.stale, false);

  for (const sections of [null, {}, "Work", 7, true]) {
    const checked = briefView(
      brief({ sections: sections as unknown as Brief["sections"] }),
      at(10, 0),
    );
    assert.deepEqual(checked.sections, []);
  }
});

test("five lines are the largest kept per section and six is cut to five with one more", () => {
  const five = ["One", "Two", "Three", "Four", "Five"];
  const six = [...five, "Six"];

  const [kept] = briefView(
    brief({ sections: [{ title: "Work", lines: five }] }),
    at(10, 0),
  ).sections;
  assert.deepEqual(kept, { title: "Work", lines: five, more: 0 });

  const [cut] = briefView(
    brief({ sections: [{ title: "Work", lines: six }] }),
    at(10, 0),
  ).sections;
  assert.deepEqual(cut, { title: "Work", lines: five, more: 1 });

  const state = briefSurface(
    input({ brief: brief({ sections: [{ title: "Work", lines: six }] }) }),
  );
  assert.equal(state.kind, "many");
  if (state.kind !== "many") throw new Error("expected many");
  assert.equal(state.lines, 6);
});

test("a brief of 200 lines keeps five and counts the other 195 as more", () => {
  const lines = Array.from({ length: 200 }, (_, i) => `Line ${i + 1}`);
  const value = brief({ sections: [{ title: "Work", lines }] });
  const view = briefView(value, at(10, 0));

  assert.equal(view.sections.length, 1);
  assert.equal(view.sections[0].lines.length, 5);
  assert.deepEqual(view.sections[0].lines, lines.slice(0, 5));
  assert.equal(view.sections[0].more, 195);

  const state = briefSurface(input({ brief: value }));
  assert.equal(state.kind, "many");
  if (state.kind !== "many") throw new Error("expected many");
  assert.equal(state.lines, 200);
  assert.equal(state.view.sections[0].more, 195);
});

test("a brief with no lines or only empty sections is the empty state", () => {
  const cases: Brief[] = [
    brief({ sections: [] }),
    brief({ sections: [{ title: "Work", lines: [] }] }),
    brief({
      sections: [
        { title: "Work", lines: [] },
        { title: "Today", lines: [] },
      ],
    }),
  ];

  for (const value of cases) {
    const state = briefSurface(input({ brief: value }));
    assert.equal(state.kind, "empty");
    if (state.kind !== "empty") throw new Error("expected empty");
    assert.equal(state.title, BRIEF_EMPTY_TITLE);
    assert.equal(briefAnnouncement(state), `${BRIEF_EMPTY_TITLE}.`);
  }
});

test("a brief dated tomorrow is not stale and a brief from a year ago is stale", () => {
  const now = at(10, 0);
  const day = 24 * 60 * 60 * 1000;
  const tomorrow = brief({
    madeAt: new Date(now.getTime() + day).toISOString(),
  });
  const yearAgo = brief({
    madeAt: new Date(now.getTime() - 365 * day).toISOString(),
  });

  assert.equal(briefView(tomorrow, now).stale, false);
  assert.equal(briefView(yearAgo, now).stale, true);

  const state = briefSurface(input({ brief: yearAgo, now }));
  assert.equal(state.kind, "one");
  if (state.kind !== "one") throw new Error("expected one");
  assert.equal(state.view.stale, true);
});

// Fault: a non-string madeAt such as a symbol threw while building the view.
test("an unreadable or wrongly typed madeAt is never stale and never throws", () => {
  const values: unknown[] = [
    "not a date",
    "",
    0,
    null,
    undefined,
    {},
    [],
    true,
    Symbol("date"),
    10n,
  ];
  for (const madeAt of values) {
    const view = briefView(
      brief({ madeAt: madeAt as unknown as string }),
      at(10, 0),
    );
    assert.equal(view.stale, false, String(madeAt));
  }
});

// Fault: a missing or unreadable now clock threw in the greeting and brief surface.
test("a missing or unreadable clock gives a plain greeting and no stale note without throwing", () => {
  const titles = ["Good morning", "Good afternoon", "Good evening"];
  const values: unknown[] = [
    null,
    undefined,
    new Date("not a date"),
    123,
    "2026-12-17",
  ];
  for (const now of values) {
    const view = briefView(brief(), now as Date);
    assert.equal(titles.includes(view.title), true, String(now));
    assert.equal(view.stale, false, String(now));

    const state = briefSurface(input({ brief: brief(), now: now as Date }));
    assert.equal(state.kind, "one", String(now));
  }
});

test("quotes, emoji and non-English letters in brief text are kept as written", () => {
  const headline = '  «Café» "quoted" 😀 日本語  ';
  const title = 'Привет — "Work" 🚀';
  const line = "Il a dit « oui » — 回答なし 🙏";
  const state = briefSurface(
    input({
      brief: brief({ headline, sections: [{ title, lines: [line] }] }),
    }),
  );

  assert.equal(state.kind, "one");
  if (state.kind !== "one") throw new Error("expected one");
  assert.equal(state.view.headline, headline);
  assert.equal(state.view.sections[0].title, title);
  assert.equal(state.view.sections[0].lines[0], line);
});

test("lines with Markdown and HTML stay plain text and are never rewritten", () => {
  const lines = [
    "**bold** _italic_ [link](https://example.test)",
    "<script>alert('x')</script>",
    "<img src=x onerror=alert(1)> & <b>bold</b>",
    "`code` \\ and | table |",
  ];
  const view = briefView(
    brief({ sections: [{ title: "<b>Work</b>", lines }] }),
    at(10, 0),
  );

  assert.deepEqual(view.sections[0], {
    title: "<b>Work</b>",
    lines,
    more: 0,
  });
  for (const line of view.sections[0].lines) {
    assert.equal(typeof line, "string");
  }
});

// Fault: fields and keys read through the prototype chain counted as brief text or as online input.
test("names such as toString and __proto__ used as values or keys stay plain text", () => {
  const raw = JSON.parse(
    '{"headline":"__proto__","sections":[{"title":"toString","lines":["constructor","__proto__","toString"]}],"madeAt":"2026-12-17T09:00:00.000Z","__proto__":{"polluted":true},"toString":"ignored"}',
  );
  const view = briefView(raw as Brief, at(10, 0));

  assert.equal(view.headline, "__proto__");
  assert.deepEqual(view.sections, [
    {
      title: "toString",
      lines: ["constructor", "__proto__", "toString"],
      more: 0,
    },
  ]);
  assert.equal(({} as Record<string, unknown>).polluted, undefined);

  const withKeys = briefView(
    {
      headline: "toString",
      sections: [{ title: "__proto__", lines: ["constructor"], toString: "ignored" }],
      madeAt: "2026-12-17T09:00:00.000Z",
      constructor: "ignored",
    } as unknown as Brief,
    at(10, 0),
  );
  assert.equal(withKeys.headline, "toString");
  assert.equal(withKeys.sections[0].title, "__proto__");
  assert.equal(
    Object.prototype.hasOwnProperty.call(withKeys.sections[0], "toString"),
    false,
  );

  const inheritedBrief = Object.create({
    headline: "Inherited headline",
    sections: [{ title: "Inherited", lines: ["Secret"] }],
    madeAt: "2026-12-17T09:00:00.000Z",
  });
  const inheritedView = briefView(inheritedBrief as Brief, at(10, 0));
  assert.equal(inheritedView.headline, "");
  assert.deepEqual(inheritedView.sections, []);
  assert.equal(inheritedView.stale, false);

  const inheritedInput = Object.create({
    online: true,
    brief: brief(),
    loading: false,
    error: null,
    now: at(10, 0),
  });
  assert.equal(
    briefSurface(inheritedInput as BriefSurfaceInput).kind,
    "offline",
  );
});

test("a brief marked confidential keeps its known text and drops unknown fields", () => {
  const marked = {
    headline: "Visible headline.",
    sections: [
      {
        title: "Work",
        lines: ["Visible line.", { text: "Hidden line.", confidential: true }],
        confidential: true,
      },
    ],
    madeAt: at(9, 0).toISOString(),
    confidential: true,
  } as unknown as Brief;
  const before = structuredClone(marked);

  const state = briefSurface(input({ brief: marked }));
  assert.equal(state.kind, "one");
  if (state.kind !== "one") throw new Error("expected one");
  assert.deepEqual(state.view, {
    title: "Good morning",
    headline: "Visible headline.",
    time: when(new Date(at(9, 0).toISOString())),
    sections: [{ title: "Work", lines: ["Visible line."], more: 0 }],
    stale: false,
  });
  assert.equal("confidential" in state.view, false);
  assert.equal("confidential" in state.view.sections[0], false);
  assert.equal(JSON.stringify(state).includes("confidential"), false);
  assert.equal(JSON.stringify(state).includes("Hidden line"), false);
  assert.deepEqual(marked, before);
});

// Fault: wrong error reason types and malformed surfaces threw or gave blank reasons.
test("every error path gives a plain reason and never throws", () => {
  const reason = "The Record machine did not answer.";
  const state = briefSurface(input({ error: reason, loading: true }));

  assert.equal(state.kind, "error");
  if (state.kind !== "error") throw new Error("expected error");
  assert.equal(state.title, BRIEF_ERROR_TITLE);
  assert.equal(BRIEF_ERROR_TITLE, "The brief did not load");
  assert.equal(state.reason, reason);
  assert.equal(briefAnnouncement(state), "");

  const badReasons: unknown[] = [
    "",
    "   ",
    "\n\t",
    42,
    0,
    false,
    true,
    {},
    [],
    { message: reason },
    Symbol("x"),
  ];
  for (const bad of badReasons) {
    const fallback = briefSurface(
      input({ error: bad as unknown as string }),
    );
    assert.equal(fallback.kind, "error", String(bad));
    if (fallback.kind !== "error") throw new Error("expected error");
    assert.equal(fallback.title, BRIEF_ERROR_TITLE);
    assert.equal(fallback.reason, BRIEF_ERROR_REASON);
    assert.doesNotMatch(fallback.reason, /!/);
    assert.equal(briefAnnouncement(fallback), "");
  }

  const none = briefSurface(
    input({ error: undefined as unknown as string | null }),
  );
  assert.equal(none.kind, "empty");
});

// Fault: a malformed brief or wrong loading value made the surface throw instead of giving a safe state.
test("malformed brief values in the surface give safe plain states without throwing", () => {
  const values: unknown[] = [
    null,
    undefined,
    42,
    "brief",
    [],
    true,
    {},
    { headline: "Only headline" },
  ];
  for (const value of values) {
    const state = briefSurface(
      input({ brief: value as Brief | null }),
    );
    assert.equal(state.kind, "empty", String(value));
    if (state.kind !== "empty") throw new Error("expected empty");
    assert.equal(state.title, BRIEF_EMPTY_TITLE);
  }

  const loading = briefSurface(
    input({ loading: true, brief: brief() }),
  );
  assert.deepEqual(loading, {
    kind: "loading",
    label: BRIEF_LOADING_LABEL,
  });

  const oddLoading = briefSurface(
    input({ loading: "yes" as unknown as boolean }),
  );
  assert.deepEqual(oddLoading, {
    kind: "loading",
    label: BRIEF_LOADING_LABEL,
  });
});

// Fault: an unknown or malformed announcement state returned undefined or read an inherited kind.
test("briefAnnouncement gives plain words for every state and empty for malformed or unknown kinds", () => {
  const offline = briefSurface(input({ online: false }));
  assert.equal(briefAnnouncement(offline), "You're offline.");

  const loading = briefSurface(input({ loading: true }));
  assert.equal(briefAnnouncement(loading), BRIEF_LOADING_LABEL);

  const empty = briefSurface(
    input({ brief: brief({ sections: [] }) }),
  );
  assert.equal(briefAnnouncement(empty), `${BRIEF_EMPTY_TITLE}.`);

  const one = briefSurface(input({ brief: brief() }));
  assert.equal(briefAnnouncement(one), "Brief loaded.");

  const many = briefSurface(
    input({
      brief: brief({
        sections: [{ title: "Work", lines: ["One", "Two"] }],
      }),
    }),
  );
  assert.equal(briefAnnouncement(many), "Brief loaded.");

  const error = briefSurface(input({ error: "Network down." }));
  assert.equal(briefAnnouncement(error), "");

  const badStates: unknown[] = [
    null,
    undefined,
    [],
    42,
    "loading",
    {},
    { kind: "unknown" },
    { kind: "toString" },
    { kind: "__proto__" },
    { kind: "constructor" },
    Object.create({ kind: "offline" }),
  ];
  for (const bad of badStates) {
    assert.equal(
      briefAnnouncement(bad as BriefSurfaceState),
      "",
      String(bad),
    );
  }

  assert.equal(
    briefAnnouncement({ kind: "loading" } as unknown as BriefSurfaceState),
    BRIEF_LOADING_LABEL,
  );
  assert.equal(
    briefAnnouncement({
      kind: "empty",
      title: "",
    } as unknown as BriefSurfaceState),
    "",
  );
});

test("offline wins over every other state and over malformed fields without throwing", () => {
  const values = [
    input({ online: false, loading: true }),
    input({ online: false, error: "The Record machine did not answer." }),
    input({ online: false, brief: brief() }),
    input({
      online: false,
      brief: { sections: "bad" } as unknown as Brief,
    }),
  ];
  for (const value of values) {
    const state = briefSurface(value);
    assert.equal(state.kind, "offline");
    if (state.kind !== "offline") throw new Error("expected offline");
    assert.equal(state.title, BRIEF_OFFLINE_TITLE);
    assert.equal(state.body, BRIEF_OFFLINE_BODY);
    assert.equal(state.why, BRIEF_OFFLINE_WHY);
    assert.equal(briefAnnouncement(state), "You're offline.");
  }
});

test("repeated calls give the same answer and leave brief and surface inputs unchanged", () => {
  const value = brief({
    headline: '"Café" 😀',
    sections: [
      {
        title: "Work",
        lines: ["One", "Two", "Three", "Four", "Five", "Six"],
      },
      { title: "Today", lines: ["Seven"] },
    ],
  });
  const before = structuredClone(value);
  const now = at(15, 0);

  assert.deepEqual(briefView(value, now), briefView(value, now));
  assert.deepEqual(value, before);

  const surfaceInput = input({ brief: value, now });
  const surfaceBefore = structuredClone(surfaceInput);
  assert.deepEqual(briefSurface(surfaceInput), briefSurface(surfaceInput));
  assert.deepEqual(surfaceInput, surfaceBefore);
});
