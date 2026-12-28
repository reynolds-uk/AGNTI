// Design pass for the Projects screen: one line for each of the twelve rules.
// 1. Spacing comes only from the 4 px scale through existing spacing classes; no arbitrary bracket values and no inline style: met already, and the new detail panel uses the existing gap, padding and safe-area classes.
// 2. Type comes only from existing type classes; body text is never under 16 px on a phone: met already; item words and sources use text-md and kind/date metadata keeps the existing small classes.
// 3. Radius and border come from tokens; colour comes from tokens only in Light and Dark, with no hex or named colour: met already through the design-system components and item cards using border-border and bg-surface.
// 4. Every control has rest, hover, pressed, keyboard focus, disabled with a screen-reader reason, and waiting where it can wait: changed the Add project button's disabled reason to cover an empty name as well as offline, added the offline disabled reason to the project detail Try again, and kept saving's waiting ring, the sheet close, Segmented and ListRow states.
// 5. Every surface state is designed and none is blank: loading skeleton, empty with a next step, one item, many items, error with Try again, and offline: changed by adding projectsSurface and projectDetailSurface and drawing every state from them, including the offline project list and the selected project's items.
// 6. Touch targets are at least 44 px and nothing is closer than 8 px to another target: met already through ListRow, Button, Segmented, Sheet and Dialog; the new item cards hold no controls.
// 7. Real controls only, reachable in reading order; Enter and Space act; Esc closes a sheet and focus returns; the sheet traps focus: met already through Sheet, Dialog, Button, Field, Segmented and ListRow, and the new selected project uses the same Sheet.
// 8. Every control has a name, status changes are announced through a live region, and lists are lists: changed by adding the projectsAnnouncement and projectDetailAnnouncement live regions, the saved notice and save error alert, and the items list as a list.
// 9. On a desk the surface keeps the reading width as the other single lists do; on a phone it respects the safe areas: changed by adding the selected project's side panel on a desk through Sheet and the bottom safe-area spacer on phones; Page keeps the reading width and phone padding stays from the page.
// 10. Feedback within 100 ms of a tap shows pressed or waiting before the network answers: changed loading to draw the skeleton at once instead of through useShowSkeleton's delay, and retry and opening a project enter loading at once; saving already shows its waiting ring at once.
// 11. Motion only through the existing motion classes, and none when reduced motion is asked for: met already; the screen keeps the existing transition classes and adds no animation.
// 12. Plain sentence-case words, no jargon or exclamation marks, the same word for the same thing, dates through dates.ts: changed by adding plain loading, offline, empty, count and item words; item dates come through dates.ts and kinds use the same words as Search.

import test from "node:test";
import assert from "node:assert/strict";
import {
  PROJECTS_ADD_NAME_WHY,
  PROJECTS_ADDED,
  PROJECTS_EMPTY_ACTION,
  PROJECTS_EMPTY_BODY,
  PROJECTS_EMPTY_TITLE,
  PROJECTS_ERROR_REASON,
  PROJECTS_ERROR_TITLE,
  PROJECTS_LOADING_LABEL,
  PROJECTS_OFFLINE_BODY,
  PROJECTS_OFFLINE_TITLE,
  PROJECTS_OFFLINE_WHY,
  PROJECTS_RETRY_LABEL,
  PROJECT_DETAIL_EMPTY_ACTION,
  PROJECT_DETAIL_EMPTY_BODY,
  PROJECT_DETAIL_EMPTY_TITLE,
  PROJECT_DETAIL_ERROR_REASON,
  PROJECT_DETAIL_ERROR_TITLE,
  PROJECT_DETAIL_LOADING_LABEL,
  PROJECT_DETAIL_OFFLINE_BODY,
  PROJECT_DETAIL_OFFLINE_TITLE,
  PROJECT_DETAIL_OFFLINE_WHY,
  PROJECT_DETAIL_RETRY_LABEL,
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
const TODAY = new Date(2026, 11, 23, 9, 0, 0).toISOString();
const EARLIER = new Date(2026, 11, 15, 9, 0, 0).toISOString();
const LAST_MONTH = new Date(2026, 10, 15, 9, 0, 0).toISOString();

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
    importedAt: TODAY,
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

test("no projects yet while online is loading, even before the loading flag is set", () => {
  const beforeStart = projectsSurface(input());
  assert.deepEqual(beforeStart, { kind: "loading", label: PROJECTS_LOADING_LABEL });
  assert.equal(PROJECTS_LOADING_LABEL, "Loading projects");

  const loading = projectsSurface(input({ loading: true }));
  assert.deepEqual(loading, { kind: "loading", label: PROJECTS_LOADING_LABEL });
});

test("a failed load is the error state with the plain reason or its fallback", () => {
  const reason = "The projects could not be loaded.";
  const state = projectsSurface(input({ error: reason, loading: true }));
  assert.deepEqual(state, { kind: "error", title: PROJECTS_ERROR_TITLE, reason });
  assert.equal(PROJECTS_ERROR_TITLE, "Couldn't load your projects");
  assert.doesNotMatch(`${PROJECTS_ERROR_TITLE}. ${reason}`, /!/);

  const fallback = projectsSurface(input({ error: "" }));
  assert.equal(fallback.kind, "error");
  if (fallback.kind !== "error") throw new Error("expected error");
  assert.equal(fallback.reason, PROJECTS_ERROR_REASON);
  assert.match(fallback.reason, /^[A-Z][^.!?]*\.$/);
});

test("no projects is the empty state with one sentence and Add a project as its next step", () => {
  const state = projectsSurface(input({ projects: [] }));

  assert.equal(state.kind, "empty");
  if (state.kind !== "empty") throw new Error("expected empty");
  assert.equal(state.title, PROJECTS_EMPTY_TITLE);
  assert.equal(state.body, PROJECTS_EMPTY_BODY);
  assert.equal(state.action, PROJECTS_EMPTY_ACTION);
  assert.equal(PROJECTS_EMPTY_TITLE, "No projects yet");
  assert.equal(PROJECTS_EMPTY_ACTION, "Add a project");
  assert.match(state.body, /^[A-Z][^.!?]*\.$/);
  assert.doesNotMatch(`${state.title}. ${state.body}`, /!/);
});

test("one project is the one-item state with its name, part of life and item count", () => {
  const only = project({
    id: 3,
    name: "Garden room",
    life: "personal",
    counts: { fact: 1, decision: 1, commitment: 1, note: 1 },
  });
  const state = projectsSurface(input({ projects: [only] }));

  assert.equal(state.kind, "one");
  if (state.kind !== "one") throw new Error("expected one");
  assert.deepEqual(state.projects, [only]);
  assert.equal(state.lines.length, 1);
  assert.equal(state.lines[0]?.key, "project:3");
  assert.equal(state.lines[0]?.id, 3);
  assert.equal(state.lines[0]?.title, "Garden room");
  assert.equal(state.lines[0]?.line, "4 items · last changed not known");
  assert.equal(state.groups.length, 1);
  assert.equal(state.groups[0]?.title, "Personal");
  assert.equal(state.groups[0]?.count, 1);
});

test("project rows use zero, one and many item words and both parts of life", () => {
  const lines = projectLines([
    project({ id: 1, name: "Empty shelf", life: "work", total: 0 }),
    project({
      id: 2,
      name: "Website",
      life: "work",
      counts: { fact: 1, decision: 0, commitment: 0, note: 0 },
    }),
    project({
      id: 3,
      name: "Garden room",
      life: "personal",
      counts: { fact: 1, decision: 2, commitment: 1, note: 1 },
    }),
  ]);

  assert.deepEqual(lines.map((line) => line.line), [
    "0 items · last changed not known",
    "1 item · last changed not known",
    "5 items · last changed not known",
  ]);
  const state = projectsSurface(input({ projects: [
    project({ id: 1, name: "Empty shelf", total: 0 }),
    project({ id: 2, name: "Website", total: 1 }),
    project({
      id: 3,
      name: "Garden room",
      life: "personal",
      counts: { fact: 1, decision: 2, commitment: 1, note: 1 },
    }),
  ] }));
  assert.equal(state.kind, "many");
  if (state.kind !== "many") throw new Error("expected many");
  assert.deepEqual(state.groups.map((group) => [group.title, group.count]), [
    ["Work", 2],
    ["Personal", 1],
  ]);
});

test("a project row says when it last changed through dates.ts and falls back plainly", () => {
  const lines = projectLines([
    project({ id: 1, name: "Today", lastChanged: TODAY }),
    project({ id: 2, name: "Earlier", lastChanged: EARLIER }),
    project({ id: 3, name: "Bad", lastChanged: "not a date" }),
  ], NOW);
  assert.match(lines[0]?.line ?? "", /^0 items · last changed (today|yesterday|the \d+)/);
  assert.match(lines[1]?.line ?? "", /^0 items · last changed (the 15th|15th November)/);
  assert.equal(lines[2]?.line, "0 items · last changed not known");
  const aliases = projectLines([
    project({ id: 4, name: "Changed", changedAt: TODAY }),
    project({ id: 5, name: "Updated", updatedAt: TODAY }),
  ] as ProjectSummary[], NOW);
  assert.equal(aliases.every((line) => !line.line.includes("not known")), true);
});

test("many projects are the many-items state and keep server order", () => {
  const projects = [
    project({ id: 3, name: "Website", total: 2 }),
    project({ id: 1, name: "Empty shelf", total: 0 }),
    project({ id: 2, name: "Garden room", life: "personal", total: 4 }),
  ];
  const state = projectsSurface(input({ projects }));

  assert.equal(state.kind, "many");
  if (state.kind !== "many") throw new Error("expected many");
  assert.deepEqual(state.projects.map((entry) => entry.id), [3, 1, 2]);
  assert.deepEqual(state.lines.map((line) => line.title), ["Website", "Empty shelf", "Garden room"]);
  assert.equal(state.lines.length, 3);
});

test("counts by kind are written in plain words with promises named as the app names them", () => {
  assert.equal(projectCountsLine(project({ total: 0 })), "No items yet.");
  assert.equal(
    projectCountsLine(project({
      counts: { fact: 1, decision: 1, commitment: 1, note: 1 },
      total: 4,
    })),
    "4 items: 1 fact, 1 decision, 1 promise, 1 note",
  );
  assert.equal(
    projectCountsLine(project({ counts: { fact: 2, decision: 0, commitment: 0, note: 0 }, total: 2 })),
    "2 items: 2 facts",
  );
  assert.doesNotMatch(projectCountsLine(project({ total: 0 })), /!/);
});

test("offline wins over every other project-list state and says so with the button's disabled reason", () => {
  const cases: Partial<ProjectsSurfaceInput>[] = [
    { projects: null, loading: true },
    { error: "Network is down." },
    { projects: [] },
    { projects: [project()] },
    { projects: [project({ id: 1, name: "One" }), project({ id: 2, name: "Two" })] },
  ];

  for (const change of cases) {
    const state = projectsSurface(input({ ...change, online: false }));
    assert.equal(state.kind, "offline");
    if (state.kind !== "offline") throw new Error("expected offline");
    assert.equal(state.title, PROJECTS_OFFLINE_TITLE);
    assert.equal(state.body, PROJECTS_OFFLINE_BODY);
    assert.equal(state.why, PROJECTS_OFFLINE_WHY);
    assert.equal(state.title, "You're offline");
    assert.equal(state.why, "You're offline");
    assert.equal(PROJECTS_RETRY_LABEL, "Try again");
    assert.match(state.body, /online/);
    assert.doesNotMatch(`${state.title}. ${state.body}`, /!/);
  }
});

test("loading moves to each other project-list state and back", () => {
  const loading = projectsSurface(input({ loading: true }));
  assert.equal(loading.kind, "loading");

  const cases: Array<[string, Partial<ProjectsSurfaceInput>, string]> = [
    ["error", { loading: false, error: "Network is down." }, "error"],
    ["empty", { loading: false, projects: [] }, "empty"],
    ["one", { loading: false, projects: [project()] }, "one"],
    ["many", {
      loading: false,
      projects: [project({ id: 1, name: "One" }), project({ id: 2, name: "Two" })],
    }, "many"],
    ["offline", { loading: false, online: false }, "offline"],
  ];

  for (const [name, change, kind] of cases) {
    const state = projectsSurface(input(change));
    assert.equal(state.kind, kind, `${loading.kind} to ${name}`);
  }

  const backToLoading = projectsSurface(input({ loading: true, projects: [project()] }));
  assert.equal(backToLoading.kind, "loading");
});

test("the project-list live region announces loading, loaded, empty and offline, leaving errors to alerts", () => {
  assert.equal(
    projectsAnnouncement(projectsSurface(input({ loading: true }))),
    PROJECTS_LOADING_LABEL,
  );
  assert.equal(projectsAnnouncement(projectsSurface(input({ projects: [] }))), "No projects yet.");
  assert.equal(projectsAnnouncement(projectsSurface(input({ projects: [project()] }))), "Projects loaded.");
  assert.equal(
    projectsAnnouncement(projectsSurface(input({
      projects: [project({ id: 1, name: "One" }), project({ id: 2, name: "Two" })],
    }))),
    "Projects loaded.",
  );
  assert.equal(projectsAnnouncement(projectsSurface(input({ online: false }))), "You're offline.");
  assert.equal(projectsAnnouncement(projectsSurface(input({ error: "No answer." }))), "");
});

test("a project's panel loads, fails with a plain reason, is empty with a next step, or shows one and many items", () => {
  const loading = projectDetailSurface(detailInput());
  assert.deepEqual(loading, { kind: "loading", label: PROJECT_DETAIL_LOADING_LABEL });
  assert.equal(PROJECT_DETAIL_LOADING_LABEL, "Loading project items");

  const failed = projectDetailSurface(detailInput({ error: "Network is down." }));
  assert.deepEqual(failed, {
    kind: "error",
    title: PROJECT_DETAIL_ERROR_TITLE,
    reason: "Network is down.",
  });
  assert.equal(PROJECT_DETAIL_ERROR_TITLE, "Couldn't load the project");
  const fallback = projectDetailSurface(detailInput({ error: "  " }));
  assert.equal(fallback.kind, "error");
  if (fallback.kind !== "error") throw new Error("expected error");
  assert.equal(fallback.reason, PROJECT_DETAIL_ERROR_REASON);

  const empty = projectDetailSurface(detailInput({ items: [] }));
  assert.equal(empty.kind, "empty");
  if (empty.kind !== "empty") throw new Error("expected empty");
  assert.equal(empty.title, PROJECT_DETAIL_EMPTY_TITLE);
  assert.equal(empty.body, PROJECT_DETAIL_EMPTY_BODY);
  assert.equal(empty.action, PROJECT_DETAIL_EMPTY_ACTION);
  assert.equal(PROJECT_DETAIL_EMPTY_TITLE, "No items yet");
  assert.equal(PROJECT_DETAIL_EMPTY_ACTION, "Close");
  assert.doesNotMatch(`${empty.title}. ${empty.body}`, /!/);

  const one = item({ id: 9, kind: "commitment", text: "Order the glazing.", importedAt: EARLIER });
  const oneState = projectDetailSurface(detailInput({
    project: project({
      id: 3,
      name: "Garden room",
      life: "personal",
      counts: { fact: 0, decision: 0, commitment: 1, note: 0 },
    }),
    items: [one],
  }));
  assert.equal(oneState.kind, "one");
  if (oneState.kind !== "one") throw new Error("expected one");
  assert.equal(oneState.countsLine, "1 item: 1 promise");
  assert.equal(oneState.items.length, 1);
  assert.equal(oneState.items[0]?.kindWords, "Promise");
  assert.equal(oneState.items[0]?.text, "Order the glazing.");
  assert.equal(oneState.items[0]?.sourceTitle, "Said in AGNTI");
  assert.equal(oneState.items[0]?.dateWords, "the 15th");
  assert.equal(oneState.items[0]?.dateLine, "Added the 15th");
  assert.match(oneState.items[0]?.label ?? "", /Promise, Added the 15th, Order the glazing\., Said in AGNTI/);

  const old = item({ id: 2, kind: "fact", text: "The floor is oak.", importedAt: LAST_MONTH });
  const two = projectDetailSurface(detailInput({
    project: project({
      counts: { fact: 1, decision: 0, commitment: 1, note: 0 },
      total: 2,
    }),
    items: [one, old],
  }));
  assert.equal(two.kind, "many");
  if (two.kind !== "many") throw new Error("expected many");
  assert.deepEqual(two.items.map((entry) => entry.id), [9, 2]);
  assert.equal(two.countsLine, "2 items: 1 fact, 1 promise");
  assert.equal(two.items[1]?.dateWords, "15th November");
  assert.doesNotMatch(`${two.countsLine}. ${two.items.map((entry) => entry.text).join(" ")}`, /!/);
});

test("the project's panel lets offline win and says so with the retry's disabled reason", () => {
  const states = [
    projectDetailSurface(detailInput({ online: false })),
    projectDetailSurface(detailInput({ online: false, loading: true, items: [item()] })),
    projectDetailSurface(detailInput({ online: false, error: "Network is down." })),
    projectDetailSurface(detailInput({ online: false, items: [] })),
    projectDetailSurface(detailInput({ online: false, items: [item()] })),
    projectDetailSurface(detailInput({ online: false, items: [item({ id: 1 }), item({ id: 2 })] })),
  ];
  for (const state of states) {
    assert.equal(state.kind, "offline");
    if (state.kind !== "offline") throw new Error("expected offline");
    assert.equal(state.title, PROJECT_DETAIL_OFFLINE_TITLE);
    assert.equal(state.body, PROJECT_DETAIL_OFFLINE_BODY);
    assert.equal(state.why, PROJECT_DETAIL_OFFLINE_WHY);
    assert.equal(PROJECT_DETAIL_OFFLINE_TITLE, "You're offline");
    assert.equal(PROJECT_DETAIL_OFFLINE_WHY, "You're offline");
    assert.equal(PROJECT_DETAIL_RETRY_LABEL, "Try again");
    assert.match(state.body, /online/);
    assert.doesNotMatch(`${state.title}. ${state.body}`, /!/);
  }
});

test("the project's panel loading moves to each other state and back", () => {
  const loading = projectDetailSurface(detailInput({ loading: true }));
  assert.equal(loading.kind, "loading");

  const cases: Array<[string, Partial<ProjectDetailSurfaceInput>, string]> = [
    ["error", { loading: false, error: "Network is down." }, "error"],
    ["empty", { loading: false, items: [] }, "empty"],
    ["one", { loading: false, items: [item()] }, "one"],
    ["many", { loading: false, items: [item({ id: 1 }), item({ id: 2 })] }, "many"],
    ["offline", { loading: false, online: false }, "offline"],
  ];
  for (const [name, change, kind] of cases) {
    assert.equal(projectDetailSurface(detailInput(change)).kind, kind, `${loading.kind} to ${name}`);
  }

  const backToLoading = projectDetailSurface(detailInput({ loading: true, items: [item()] }));
  assert.equal(backToLoading.kind, "loading");

  const announcements = [
    projectDetailAnnouncement(projectDetailSurface(detailInput({ loading: true }))),
    projectDetailAnnouncement(projectDetailSurface(detailInput({ online: false }))),
    projectDetailAnnouncement(projectDetailSurface(detailInput({ items: [] }))),
    projectDetailAnnouncement(projectDetailSurface(detailInput({ items: [item()] }))),
    projectDetailAnnouncement(projectDetailSurface(detailInput({
      items: [item({ id: 1 }), item({ id: 2 })],
    }))),
    projectDetailAnnouncement(projectDetailSurface(detailInput({ error: "No answer." }))),
  ];
  assert.deepEqual(announcements, [
    PROJECT_DETAIL_LOADING_LABEL,
    "You're offline.",
    "No items yet.",
    "Project loaded.",
    "Project loaded.",
    "",
  ]);
});

test("item dates come through dates.ts and a bad date gives no date words", () => {
  const today = projectItemView(item({ importedAt: TODAY }), NOW);
  assert.equal(today.dateWords, "today");
  assert.equal(today.dateLine, "Added today");
  const yesterday = projectItemView(item({ importedAt: EARLIER }), NOW);
  assert.equal(yesterday.dateWords, "the 15th");
  assert.equal(yesterday.dateLine, "Added the 15th");
  const bad = projectItemView(item({ importedAt: "not a date" }), NOW);
  assert.equal(bad.dateWords, "");
  assert.equal(bad.dateLine, "");
  assert.equal(bad.label.includes("not a date"), false);
});

test("the add form's plain words and states carry no exclamation marks", () => {
  assert.equal(PROJECTS_ADD_NAME_WHY, "Enter a name first");
  assert.equal(PROJECTS_ADDED, "Project added.");
  for (const words of [
    PROJECTS_ADD_NAME_WHY,
    PROJECTS_ADDED,
    PROJECTS_EMPTY_BODY,
    PROJECTS_OFFLINE_BODY,
    PROJECT_DETAIL_EMPTY_BODY,
    PROJECT_DETAIL_OFFLINE_BODY,
  ]) {
    assert.doesNotMatch(words, /!/);
  }
});

test("a state never changes its input and carries no empty words", () => {
  const projects = [
    project({ id: 2, name: "Garden room", life: "personal", counts: { fact: 1, decision: 0, commitment: 0, note: 1 } }),
    project({ id: 1, name: "Empty shelf" }),
  ];
  const items = [
    item({ id: 2, kind: "decision", text: "Use cedar cladding.", importedAt: EARLIER }),
    item({ id: 1 }),
  ];
  const projectsSnapshot = structuredClone(projects);
  const itemsSnapshot = structuredClone(items);

  const list = projectsSurface(input({ projects }));
  assert.equal(list.kind, "many");
  if (list.kind !== "many") throw new Error("expected many");
  assert.ok(list.lines.every((line) => line.title.length > 0 && line.line.length > 0));

  const detail = projectDetailSurface(detailInput({ project: projects[0], items }));
  assert.equal(detail.kind, "many");
  if (detail.kind !== "many") throw new Error("expected many");
  assert.ok(detail.items.every((entry) => entry.text.length > 0 && entry.label.length > 0));

  assert.deepEqual(projects, projectsSnapshot);
  assert.deepEqual(items, itemsSnapshot);
});
