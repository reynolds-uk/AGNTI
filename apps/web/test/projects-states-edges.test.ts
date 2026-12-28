import test from "node:test";
import assert from "node:assert/strict";
import {
  PROJECTS_EMPTY_ACTION,
  PROJECTS_EMPTY_BODY,
  PROJECTS_EMPTY_TITLE,
  PROJECTS_ERROR_REASON,
  PROJECTS_ERROR_TITLE,
  PROJECTS_BAD_DATA_REASON,
  PROJECTS_LOADING_LABEL,
  PROJECTS_OFFLINE_BODY,
  PROJECTS_OFFLINE_TITLE,
  PROJECTS_OFFLINE_WHY,
  PROJECT_DETAIL_EMPTY_ACTION,
  PROJECT_DETAIL_EMPTY_BODY,
  PROJECT_DETAIL_EMPTY_TITLE,
  PROJECT_DETAIL_ERROR_REASON,
  PROJECT_DETAIL_ERROR_TITLE,
  PROJECT_DETAIL_BAD_DATA_REASON,
  PROJECT_DETAIL_LOADING_LABEL,
  PROJECT_DETAIL_OFFLINE_BODY,
  PROJECT_DETAIL_OFFLINE_TITLE,
  PROJECT_DETAIL_OFFLINE_WHY,
  itemCountWords,
  lifeWords,
  projectCountsLine,
  projectDetailAnnouncement,
  projectDetailSurface,
  projectItemView,
  projectLines,
  projectsAnnouncement,
  projectsSurface,
} from "../src/projects-model.ts";
import type {
  ProjectDetailSurfaceInput,
  ProjectItem,
  ProjectSummary,
  ProjectsSurfaceInput,
} from "../src/projects-model.ts";

const NOW = new Date(2026, 11, 23, 12, 0, 0);
const EARLIER = new Date(2026, 11, 15, 9, 0, 0).toISOString();

function project(overrides: Partial<ProjectSummary> = {}): ProjectSummary {
  const counts = overrides.counts ?? { fact: 0, decision: 0, commitment: 0, note: 0 };
  const total = overrides.total ?? counts.fact + counts.decision + counts.commitment + counts.note;
  return {
    id: 1,
    name: "Kitchen",
    life: "work",
    ...overrides,
    counts,
    total,
  };
}

function item(overrides: Partial<ProjectItem> = {}): ProjectItem {
  return {
    id: 1,
    kind: "note",
    text: "The floor is oak.",
    importedAt: EARLIER,
    source: { title: "Said in AGNTI", locator: null, kind: "conversation" },
    ...overrides,
  };
}

function input(overrides: Partial<ProjectsSurfaceInput> = {}): ProjectsSurfaceInput {
  return {
    online: true,
    loading: false,
    error: null,
    projects: null,
    ...overrides,
  };
}

function detailInput(overrides: Partial<ProjectDetailSurfaceInput> = {}): ProjectDetailSurfaceInput {
  return {
    online: true,
    loading: false,
    error: null,
    project: project(),
    items: null,
    now: NOW,
    ...overrides,
  };
}

test("empty lists and missing fields give plain empty states and safe blank values", () => {
  assert.deepEqual(projectLines([]), []);
  assert.equal(projectsSurface(input({ projects: [] })).kind, "empty");

  const detail = projectDetailSurface(detailInput({ items: [] }));
  assert.equal(detail.kind, "empty");
  if (detail.kind !== "empty") throw new Error("expected empty");
  assert.equal(detail.title, PROJECT_DETAIL_EMPTY_TITLE);
  assert.equal(detail.body, PROJECT_DETAIL_EMPTY_BODY);
  assert.equal(detail.action, PROJECT_DETAIL_EMPTY_ACTION);
  assert.equal(detail.project.name, "Kitchen");

  assert.deepEqual(projectItemView({} as unknown as ProjectItem, NOW), {
    id: 0,
    kind: "note",
    kindWords: "Note",
    text: "",
    sourceTitle: "",
    dateWords: "",
    dateLine: "",
    label: "Note",
  });
  assert.equal(
    projectCountsLine({} as unknown as Pick<ProjectSummary, "counts" | "total">),
    "No items yet.",
  );
  assert.equal(itemCountWords(0), "0 items");
});

test("zero, one and three hundred projects give the empty, one and many states in order", () => {
  const none = projectsSurface(input({ projects: [] }));
  assert.equal(none.kind, "empty");
  if (none.kind !== "empty") throw new Error("expected empty");
  assert.equal(none.title, PROJECTS_EMPTY_TITLE);
  assert.equal(none.body, PROJECTS_EMPTY_BODY);
  assert.equal(none.action, PROJECTS_EMPTY_ACTION);

  const one = projectsSurface(input({ projects: [project({ id: 4, name: "Only" })] }));
  assert.equal(one.kind, "one");

  const threeHundred = Array.from({ length: 300 }, (_, index) =>
    project({
      id: index + 1,
      name: `Project ${index + 1}`,
      life: index % 2 === 0 ? "work" : "personal",
      counts: { fact: index, decision: 0, commitment: 0, note: 0 },
      total: index,
    })
  );
  const many = projectsSurface(input({ projects: threeHundred }));
  assert.equal(many.kind, "many");
  if (many.kind !== "many") throw new Error("expected many");
  assert.equal(many.projects.length, 300);
  assert.equal(many.lines.length, 300);
  assert.equal(many.lines[0]?.key, "project:1");
  assert.equal(many.lines[299]?.key, "project:300");
  assert.equal(many.lines[299]?.title, "Project 300");
  assert.equal(many.lines[299]?.line, "299 items · last changed not known");
});

test("a name of 80 characters and one past the API limit are kept whole", () => {
  const longest = "n".repeat(80);
  const onePast = "n".repeat(81);
  const lines = projectLines([
    project({ id: 1, name: longest }),
    project({ id: 2, name: onePast }),
  ]);
  assert.equal(lines[0]?.title, longest);
  assert.equal(lines[0]?.title.length, 80);
  assert.equal(lines[1]?.title, onePast);
  assert.equal(lines[1]?.title.length, 81);
});

test("a project name of 200 characters and one past the record limit are kept whole", () => {
  const longest = "c".repeat(200);
  const onePast = "c".repeat(201);
  const state = projectsSurface(input({
    projects: [
      project({ id: 1, name: longest }),
      project({ id: 2, name: onePast }),
    ],
  }));
  assert.equal(state.kind, "many");
  if (state.kind !== "many") throw new Error("expected many");
  assert.equal(state.lines[0]?.title, longest);
  assert.equal(state.lines[0]?.title.length, 200);
  assert.equal(state.lines[1]?.title, onePast);
  assert.equal(state.lines[1]?.title.length, 201);
  assert.equal(state.projects[0]?.name.length, 200);
});

// Fault: a projects or items value that was not a list threw while its state was read; it now answers with a plain error reason.
test("wrong list shapes give plain error states instead of throwing", () => {
  for (const bad of [{}, "projects", 7, true]) {
    const list = projectsSurface(input({ projects: bad as unknown as ProjectSummary[] }));
    assert.equal(list.kind, "error", String(bad));
    if (list.kind !== "error") throw new Error("expected error");
    assert.equal(list.title, PROJECTS_ERROR_TITLE);
    assert.equal(list.reason, PROJECTS_BAD_DATA_REASON);
    assert.doesNotMatch(list.reason, /!/);

    const detail = projectDetailSurface(detailInput({
      items: bad as unknown as ProjectItem[],
    }));
    assert.equal(detail.kind, "error", String(bad));
    if (detail.kind !== "error") throw new Error("expected error");
    assert.equal(detail.title, PROJECT_DETAIL_ERROR_TITLE);
    assert.equal(detail.reason, PROJECT_DETAIL_BAD_DATA_REASON);
    assert.doesNotMatch(detail.reason, /!/);
  }

  for (const bad of ["not a project", [], 42, true]) {
    const detail = projectDetailSurface(detailInput({
      project: bad as unknown as ProjectSummary,
      items: [],
    }));
    assert.equal(detail.kind, "error", String(bad));
    if (detail.kind !== "error") throw new Error("expected error");
    assert.equal(detail.reason, PROJECT_DETAIL_BAD_DATA_REASON);
  }
});

// Fault: null or non-record entries inside the project and item lists threw; they are now skipped while valid entries stay.
test("malformed list entries are skipped while valid projects and items stay", () => {
  const projects = projectsSurface(input({
    projects: [
      null,
      42,
      "project",
      [],
      project({ id: 6, name: "Kept", total: 2 }),
      undefined,
    ] as unknown as ProjectSummary[],
  }));
  assert.equal(projects.kind, "one");
  if (projects.kind !== "one") throw new Error("expected one");
  assert.equal(projects.projects.length, 1);
  assert.equal(projects.projects[0]?.id, 6);
  assert.equal(projects.lines[0]?.line, "2 items · last changed not known");

  const detail = projectDetailSurface(detailInput({
    items: [
      null,
      42,
      "item",
      [],
      item({ id: 8, text: "Kept item" }),
      undefined,
    ] as unknown as ProjectItem[],
  }));
  assert.equal(detail.kind, "one");
  if (detail.kind !== "one") throw new Error("expected one");
  assert.equal(detail.items.length, 1);
  assert.equal(detail.items[0]?.id, 8);
  assert.equal(detail.items[0]?.text, "Kept item");

  const none = projectsSurface(input({
    projects: [null, 42, []] as unknown as ProjectSummary[],
  }));
  assert.equal(none.kind, "empty");

  const noItems = projectDetailSurface(detailInput({
    items: [null, 42] as unknown as ProjectItem[],
  }));
  assert.equal(noItems.kind, "empty");
});

// Fault: wrong project and item field types used to pass through, show undefined or become prototype words instead of plain values.
test("wrong field types in a project and an item become plain safe values", () => {
  const odd = {
    id: "7",
    name: 42,
    life: "toString",
    counts: { fact: "2", decision: -3, commitment: Number.NaN, note: Infinity },
    total: "9",
  } as unknown as ProjectSummary;
  const lines = projectLines([odd]);
  assert.equal(lines.length, 1);
  assert.equal(lines[0]?.id, 0);
  assert.equal(lines[0]?.key, "project:0");
  assert.equal(lines[0]?.title, "");
  assert.equal(lines[0]?.line, "0 items · last changed not known");
  assert.deepEqual(lines[0]?.project, {
    id: 0,
    name: "",
    life: "work",
    counts: { fact: 0, decision: 0, commitment: 0, note: 0 },
    total: 0,
  });

  for (const kind of ["toString", "__proto__", "constructor"]) {
    const view = projectItemView({
      id: "9",
      kind,
      text: 42,
      importedAt: {},
      source: { title: 5 },
    } as unknown as ProjectItem, NOW);
    assert.deepEqual(view, {
      id: 0,
      kind: "note",
      kindWords: "Note",
      text: "",
      sourceTitle: "",
      dateWords: "",
      dateLine: "",
      label: "Note",
    }, kind);
  }
});

test("missing surface fields load, stay empty or use the plain error fallback", () => {
  const missingError = {
    online: true,
    loading: false,
    projects: [],
  } as unknown as ProjectsSurfaceInput;
  assert.equal(projectsSurface(missingError).kind, "empty");

  const onlyOnline = { online: true } as unknown as ProjectsSurfaceInput;
  assert.deepEqual(projectsSurface(onlyOnline), {
    kind: "loading",
    label: PROJECTS_LOADING_LABEL,
  });

  const one = projectsSurface({
    online: true,
    loading: false,
    projects: [project()],
  } as unknown as ProjectsSurfaceInput);
  assert.equal(one.kind, "one");

  const detailEmpty = projectDetailSurface({
    online: true,
    loading: false,
    project: project(),
    items: [],
    now: NOW,
  } as unknown as ProjectDetailSurfaceInput);
  assert.equal(detailEmpty.kind, "empty");

  for (const missing of ["project", "items"] as const) {
    const rest = {
      online: true,
      loading: false,
      error: null,
      project: project(),
      items: [],
      now: NOW,
    };
    delete (rest as Record<string, unknown>)[missing];
    const state = projectDetailSurface(rest as unknown as ProjectDetailSurfaceInput);
    assert.equal(state.kind, "loading", missing);
  }
});

// Fault: a missing error field used undefined as an error and then threw while trimming it.
test("every error reason is plain and empty, wrong or non-string errors fall back", () => {
  for (const bad of ["", "   ", "\t\n", 42, {}, [], false]) {
    const state = projectsSurface(input({ error: bad as unknown as string }));
    assert.equal(state.kind, "error", String(bad));
    if (state.kind !== "error") throw new Error("expected error");
    assert.equal(state.title, PROJECTS_ERROR_TITLE);
    assert.equal(state.reason, PROJECTS_ERROR_REASON);
    assert.doesNotMatch(`${state.title}. ${state.reason}`, /!/);

    const detail = projectDetailSurface(detailInput({
      error: bad as unknown as string,
    }));
    assert.equal(detail.kind, "error", String(bad));
    if (detail.kind !== "error") throw new Error("expected error");
    assert.equal(detail.title, PROJECT_DETAIL_ERROR_TITLE);
    assert.equal(detail.reason, PROJECT_DETAIL_ERROR_REASON);
    assert.doesNotMatch(`${detail.title}. ${detail.reason}`, /!/);
  }

  const missing = {
    online: true,
    loading: true,
    projects: null,
  } as unknown as ProjectsSurfaceInput;
  assert.equal(projectsSurface({ ...missing, online: true }).kind, "loading");

  const reason = 'The Record machine said "not now" — 回答なし 🙂';
  const failed = projectsSurface(input({ error: reason }));
  assert.equal(failed.kind, "error");
  if (failed.kind !== "error") throw new Error("expected error");
  assert.equal(failed.reason, reason);
});

test("offline wins over errors, loading and wrong shapes in both surfaces", () => {
  const list = projectsSurface({
    online: false,
    loading: true,
    error: "Network is down.",
    projects: {},
  } as unknown as ProjectsSurfaceInput);
  assert.equal(list.kind, "offline");
  if (list.kind !== "offline") throw new Error("expected offline");
  assert.equal(list.title, PROJECTS_OFFLINE_TITLE);
  assert.equal(list.body, PROJECTS_OFFLINE_BODY);
  assert.equal(list.why, PROJECTS_OFFLINE_WHY);
  assert.equal(projectsAnnouncement(list), "You're offline.");

  const detail = projectDetailSurface({
    online: false,
    loading: true,
    error: "Network is down.",
    project: "not a project",
    items: {},
    now: NOW,
  } as unknown as ProjectDetailSurfaceInput);
  assert.equal(detail.kind, "offline");
  if (detail.kind !== "offline") throw new Error("expected offline");
  assert.equal(detail.title, PROJECT_DETAIL_OFFLINE_TITLE);
  assert.equal(detail.body, PROJECT_DETAIL_OFFLINE_BODY);
  assert.equal(detail.why, PROJECT_DETAIL_OFFLINE_WHY);
  assert.equal(projectDetailAnnouncement(detail), "You're offline.");
});

test("quotes, emoji and non-English letters are kept in names, items and reasons", () => {
  const name = 'Café "Garden" — 日本語 🚀';
  const text = 'He said "the roof" — こんにちは 👋🏽';
  const sourceTitle = 'Réunion 🌍 "notes"';
  const state = projectsSurface(input({ projects: [project({ id: 5, name })] }));
  assert.equal(state.kind, "one");
  if (state.kind !== "one") throw new Error("expected one");
  assert.equal(state.projects[0]?.name, name);
  assert.equal(state.lines[0]?.title, name);

  const view = projectItemView(item({ text, source: { title: sourceTitle } }), NOW);
  assert.equal(view.text, text);
  assert.equal(view.sourceTitle, sourceTitle);
  assert.ok(view.label.includes(text));
  assert.ok(view.label.includes(sourceTitle));

  const reason = `  «Le serveur» n'a pas répondu — 回答なし 🙂`;
  const failed = projectDetailSurface(detailInput({ error: reason }));
  assert.equal(failed.kind, "error");
  if (failed.kind !== "error") throw new Error("expected error");
  assert.equal(failed.reason, reason);
});

// Fault: project names and item kinds such as toString and __proto__ were looked up or could leak prototype values.
test("names such as toString and __proto__ are plain text and never become keys or words", () => {
  const names = ["toString", "__proto__", "constructor"];
  const state = projectsSurface(input({
    projects: names.map((name, index) => project({ id: index + 1, name })),
  }));
  assert.equal(state.kind, "many");
  if (state.kind !== "many") throw new Error("expected many");
  assert.deepEqual(state.lines.map((line) => line.title), names);
  assert.deepEqual(state.lines.map((line) => line.key), ["project:1", "project:2", "project:3"]);
  assert.ok(state.lines.every((line) => typeof line.title === "string"));
  assert.equal(lifeWords("toString" as unknown as ProjectSummary["life"]), "Work");
  assert.equal(lifeWords("__proto__" as unknown as ProjectSummary["life"]), "Work");

  for (const kind of names) {
    const view = projectItemView(item({ kind: kind as ProjectItem["kind"] }), NOW);
    assert.equal(view.kind, "note");
    assert.equal(view.kindWords, "Note");
    assert.doesNotMatch(view.label, /function|\[object|toString|__proto__/);
  }

  const counts = JSON.parse(
    '{"__proto__":{"fact":99},"fact":2,"decision":0,"commitment":0,"note":0}',
  ) as ProjectSummary["counts"];
  assert.equal(
    projectCountsLine({ counts, total: 2 }),
    "2 items: 2 facts",
  );
});

test("repeated calls give equal answers and leave their inputs untouched", () => {
  const projects = [
    project({ id: 2, name: "Garden", life: "personal", counts: { fact: 1, decision: 0, commitment: 0, note: 1 } }),
    project({ id: 1, name: "Shelf" }),
  ];
  const projectsSnapshot = structuredClone(projects);
  const listInput = input({ projects });
  const listSnapshot = structuredClone(listInput);
  assert.deepEqual(projectsSurface(listInput), projectsSurface(listInput));
  assert.deepEqual(projectsSurface(listInput), projectsSurface(listInput));
  assert.deepEqual(projects, projectsSnapshot);
  assert.deepEqual(listInput, listSnapshot);

  const items = [
    item({ id: 2, kind: "decision", text: "Use cedar." }),
    item({ id: 1 }),
  ];
  const itemsSnapshot = structuredClone(items);
  const detail = detailInput({ project: projects[0], items });
  const detailSnapshot = structuredClone(detail);
  assert.deepEqual(projectDetailSurface(detail), projectDetailSurface(detail));
  assert.deepEqual(items, itemsSnapshot);
  assert.deepEqual(detail, detailSnapshot);

  assert.deepEqual(projectLines(projects), projectLines(projects));
  assert.equal(
    projectCountsLine(projects[0] as ProjectSummary),
    projectCountsLine(projects[0] as ProjectSummary),
  );
  assert.deepEqual(
    projectItemView(items[0] as ProjectItem, NOW),
    projectItemView(items[0] as ProjectItem, NOW),
  );
});

test("two projects whose names differ only by case stay separate in server order", () => {
  const upper = project({ id: 2, name: "Alpha" });
  const lower = project({ id: 1, name: "alpha" });
  const state = projectsSurface(input({ projects: [upper, lower] }));
  assert.equal(state.kind, "many");
  if (state.kind !== "many") throw new Error("expected many");
  assert.equal(state.projects.length, 2);
  assert.equal(state.lines.length, 2);
  assert.deepEqual(state.lines.map((line) => line.title), ["Alpha", "alpha"]);
  assert.deepEqual(state.lines.map((line) => line.key), ["project:2", "project:1"]);
  assert.notEqual(state.lines[0]?.key, state.lines[1]?.key);
});

// Fault: a project with a missing name used to show undefined as its title and label.
test("a project with no name keeps an empty title and a plain row", () => {
  const nameless = {
    id: 7,
    life: "work",
    counts: { fact: 1, decision: 0, commitment: 0, note: 0 },
    total: 1,
  } as unknown as ProjectSummary;
  const lines = projectLines([nameless]);
  assert.equal(lines.length, 1);
  assert.equal(lines[0]?.title, "");
  assert.equal(lines[0]?.key, "project:7");
  assert.equal(lines[0]?.line, "1 item · last changed not known");
  assert.doesNotMatch(lines[0]?.line ?? "", /undefined|NaN/);

  const detail = projectDetailSurface(detailInput({ project: nameless, items: [] }));
  assert.equal(detail.kind, "empty");
  if (detail.kind !== "empty") throw new Error("expected empty");
  assert.equal(detail.project.name, "");
  assert.equal(projectCountsLine(nameless), "1 item: 1 fact");
});

test("counts that are missing, negative or not numbers become plain zeros or are left out", () => {
  type CountsInput = Pick<ProjectSummary, "counts" | "total">;
  assert.equal(projectCountsLine({ total: 4 } as unknown as CountsInput), "4 items");
  assert.equal(
    projectCountsLine({
      counts: { fact: -2, decision: -1, commitment: 0, note: 0 },
      total: 4,
    }),
    "4 items",
  );
  assert.equal(
    projectCountsLine({
      counts: { fact: "2", decision: null, commitment: Number.NaN, note: {} },
      total: 5,
    } as unknown as CountsInput),
    "5 items",
  );
  assert.equal(
    projectCountsLine({
      counts: { fact: 2, decision: -1, commitment: "3", note: Number.NaN },
      total: 5,
    } as unknown as CountsInput),
    "5 items: 2 facts",
  );
  assert.equal(
    projectCountsLine({
      counts: { fact: 2, decision: 1 },
      total: undefined,
    } as unknown as CountsInput),
    "3 items: 2 facts, 1 decision",
  );
  assert.equal(
    projectCountsLine({ counts: { fact: 2 }, total: -4 } as unknown as CountsInput),
    "No items yet.",
  );
  assert.equal(
    projectCountsLine({ counts: { fact: 2 }, total: Number.NaN } as unknown as CountsInput),
    "2 items: 2 facts",
  );
});

test("a project with no counts uses zero counts and the old plain list shape still renders", () => {
  const legacy = [
    { id: 1, name: "Legacy", life: "work" },
    { id: 2, name: "Café", life: "personal" },
  ] as unknown as ProjectSummary[];
  const state = projectsSurface(input({ projects: legacy }));
  assert.equal(state.kind, "many");
  if (state.kind !== "many") throw new Error("expected many");
  assert.equal(state.projects.length, 2);
  assert.deepEqual(state.projects[0]?.counts, { fact: 0, decision: 0, commitment: 0, note: 0 });
  assert.equal(state.projects[0]?.total, 0);
  assert.deepEqual(state.lines.map((line) => line.line), [
    "0 items · last changed not known",
    "0 items · last changed not known",
  ]);
  assert.equal(projectCountsLine(legacy[0] as ProjectSummary), "No items yet.");

  const detail = projectDetailSurface(detailInput({
    project: legacy[0],
    items: [item({ id: 3 })],
  }));
  assert.equal(detail.kind, "one");
  if (detail.kind !== "one") throw new Error("expected one");
  assert.equal(detail.countsLine, "No items yet.");
  assert.deepEqual(detail.project.counts, {
    fact: 0,
    decision: 0,
    commitment: 0,
    note: 0,
  });
});

test("very large finite counts and one past the safe integer are shown as plain numbers", () => {
  const largest = Number.MAX_SAFE_INTEGER;
  const onePast = largest + 1;
  const counts = { fact: largest, decision: 0, commitment: 0, note: 0 };
  assert.equal(
    projectCountsLine({ counts, total: largest }),
    `${largest} items: ${largest} facts`,
  );
  const over = projectCountsLine({
    counts: { ...counts, fact: onePast },
    total: onePast,
  });
  assert.equal(over, `${onePast} items: ${onePast} facts`);
  assert.doesNotMatch(over, /NaN|Infinity|undefined/);
  assert.equal(
    projectCountsLine({
      counts: { fact: Infinity, decision: -Infinity, commitment: Number.NaN, note: 0 },
      total: Infinity,
    }),
    "No items yet.",
  );
});

test("item dates and sources with wrong types give empty plain values without throwing", () => {
  for (const importedAt of [42, null, undefined, {}, [], true, Symbol("date")]) {
    const view = projectItemView(
      item({ importedAt: importedAt as unknown as string, source: null as never }),
      NOW,
    );
    assert.equal(view.dateWords, "", String(importedAt));
    assert.equal(view.sourceTitle, "", String(importedAt));
    assert.equal(view.text, "The floor is oak.");
  }

  for (const badNow of [null, undefined, 123, new Date("not a date")]) {
    const view = projectItemView(item(), badNow as unknown as Date);
    assert.equal(view.dateWords, "");
  }

  const good = projectItemView(
    item({ importedAt: EARLIER, source: { title: 'Source "one"' } }),
    NOW,
  );
  assert.equal(good.dateWords, "the 15th");
  assert.equal(good.dateLine, "Added the 15th");
  assert.equal(good.sourceTitle, 'Source "one"');
});

// Fault: an item with missing fields threw when its date was parsed or its text and source were joined.
test("a project item with missing fields is shown with plain empty words", () => {
  const state = projectDetailSurface(detailInput({
    project: project({ counts: { fact: 0, decision: 0, commitment: 1, note: 0 }, total: 1 }),
    items: [{} as unknown as ProjectItem],
  }));
  assert.equal(state.kind, "one");
  if (state.kind !== "one") throw new Error("expected one");
  assert.deepEqual(state.items[0], {
    id: 0,
    kind: "note",
    kindWords: "Note",
    text: "",
    sourceTitle: "",
    dateWords: "",
    dateLine: "",
    label: "Note",
  });
  assert.equal(state.countsLine, "1 item: 1 promise");
});

test("announcements cover every state and unknown or malformed states are empty", () => {
  const loading = projectsSurface(input({ loading: true }));
  const empty = projectsSurface(input({ projects: [] }));
  const one = projectsSurface(input({ projects: [project()] }));
  const many = projectsSurface(input({
    projects: [project({ id: 1 }), project({ id: 2, name: "Two" })],
  }));
  const failed = projectsSurface(input({ error: "No answer." }));
  assert.equal(projectsAnnouncement(loading), PROJECTS_LOADING_LABEL);
  assert.equal(projectsAnnouncement(empty), `${PROJECTS_EMPTY_TITLE}.`);
  assert.equal(projectsAnnouncement(one), "Projects loaded.");
  assert.equal(projectsAnnouncement(many), "Projects loaded.");
  assert.equal(projectsAnnouncement(failed), "");
  assert.equal(projectsAnnouncement({ kind: "other" } as never), "");
  assert.equal(projectsAnnouncement(null as never), "");
  assert.equal(projectsAnnouncement({ kind: "loading" } as never), PROJECTS_LOADING_LABEL);
  assert.equal(projectsAnnouncement({ kind: "empty" } as never), "");

  const detailLoading = projectDetailSurface(detailInput());
  const detailError = projectDetailSurface(detailInput({ error: "No answer." }));
  const detailEmpty = projectDetailSurface(detailInput({ items: [] }));
  const detailOne = projectDetailSurface(detailInput({ items: [item()] }));
  const detailMany = projectDetailSurface(detailInput({
    items: [item({ id: 1 }), item({ id: 2 })],
  }));
  const detailOffline = projectDetailSurface(detailInput({ online: false }));
  assert.equal(projectDetailAnnouncement(detailLoading), PROJECT_DETAIL_LOADING_LABEL);
  assert.equal(projectDetailAnnouncement(detailError), "");
  assert.equal(projectDetailAnnouncement(detailEmpty), `${PROJECT_DETAIL_EMPTY_TITLE}.`);
  assert.equal(projectDetailAnnouncement(detailOne), "Project loaded.");
  assert.equal(projectDetailAnnouncement(detailMany), "Project loaded.");
  assert.equal(projectDetailAnnouncement(detailOffline), "You're offline.");
  assert.equal(projectDetailAnnouncement({ kind: "other" } as never), "");
  assert.equal(projectDetailAnnouncement(null as never), "");
  assert.equal(
    projectDetailAnnouncement({ kind: "loading" } as never),
    PROJECT_DETAIL_LOADING_LABEL,
  );
  assert.equal(projectDetailAnnouncement({ kind: "empty" } as never), "");
});

test("a null or non-object model input is refused with a plain TypeError", () => {
  const badValues = [null, undefined, [], 0, "projects", true];
  for (const bad of badValues) {
    assert.throws(() => projectsSurface(bad as unknown as ProjectsSurfaceInput), TypeError);
    assert.throws(() => projectDetailSurface(bad as unknown as ProjectDetailSurfaceInput), TypeError);
    if (Array.isArray(bad)) {
      assert.deepEqual(projectLines(bad as unknown as ProjectSummary[]), []);
    } else {
      assert.throws(() => projectLines(bad as unknown as ProjectSummary[]), TypeError);
    }
    assert.throws(
      () => projectCountsLine(bad as unknown as Pick<ProjectSummary, "counts" | "total">),
      TypeError,
    );
    assert.throws(() => projectItemView(bad as unknown as ProjectItem, NOW), TypeError);
  }
});
