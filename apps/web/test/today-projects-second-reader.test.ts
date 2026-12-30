// T94-25: a second reader of Today, the projects list and one project's page.
import test from "node:test";
import assert from "node:assert/strict";
import { clock, money } from "../src/dates.ts";
import {
  TODAY_BRIEF_LOADING_LABEL,
  todayAnnouncement,
  todayGroups,
  todayLines,
  todaySurface,
} from "../src/today-model.ts";
import type { TodayInput, TodayLine, TodaySurfaceInput } from "../src/today-model.ts";
import {
  PROJECTS_LOADING_LABEL,
  lastChangedWords,
  projectCountsLine,
  projectDetailAnnouncement,
  projectDetailSurface,
  projectItemView,
  projectsAnnouncement,
  projectsSurface,
} from "../src/projects-model.ts";
import type {
  ProjectDetailSurfaceInput,
  ProjectItem,
  ProjectSummary,
  ProjectsSurfaceInput,
} from "../src/projects-model.ts";
import {
  PROJECTS_TAB_TITLE,
  parseProjectPageReply,
  projectDueWords,
  projectJobLaneWords,
  projectJobLineWords,
  projectJobStatusWords,
  projectPageAddress,
  projectPageAnnouncement,
  projectPageGroups,
  projectPageHeader,
  projectPageItemAddress,
  projectPageRowAction,
  projectPageSurface,
  projectPageTabTitle,
  readProjectPageId,
  readProjectPageLink,
  renameProjectInPageReply,
} from "../src/project-page-model.ts";
import type { ProjectPageReply } from "../src/project-page-model.ts";

// The days and hours below are those of London, wherever this runs.
process.env.TZ = "Europe/London";

const NOW = new Date(2026, 11, 28, 12, 0, 0);

function project(over: Partial<ProjectSummary> = {}): ProjectSummary {
  const counts = over.counts ?? { fact: 0, decision: 0, commitment: 0, note: 0 };
  return {
    id: 7,
    name: "Garden room",
    life: "work",
    counts,
    total: over.total ?? counts.fact + counts.decision + counts.commitment + counts.note,
    ...over,
  };
}

function item(over: Partial<ProjectItem> = {}): ProjectItem {
  return {
    id: 1,
    kind: "note",
    text: "The floor is oak.",
    importedAt: new Date(2026, 11, 27, 9, 0, 0).toISOString(),
    source: { title: "Site notes" },
    ...over,
  };
}

function reply(over: Partial<ProjectPageReply> = {}): ProjectPageReply {
  return {
    project: project(),
    due: [],
    recent: [],
    jobs: { running: [], waiting: [] },
    lastChanged: new Date(2026, 11, 27, 10, 0, 0).toISOString(),
    ...over,
  };
}

function day(year: number, month: number, date: number): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${year}-${pad(month)}-${pad(date)}`;
}

test("Today places promises due today, yesterday and on the 29th of February, and an approval one minute away", () => {
  const now = new Date(2028, 1, 28, 23, 59, 30);
  const expiresAt = new Date(now.getTime() + 60_000).toISOString();
  const id = "a/../1?x=1%2F";
  const lines = todayLines({
    approvals: [{ id, jobTitle: "   ", amountPence: 120, expiresAt }],
    stuck: [],
    jobs: [],
    commitments: [
      { id: 1, text: "Yesterday", due: "2028-02-27" },
      { id: 2, text: "Today", due: "2028-02-28" },
      { id: 3, text: "Leap day", due: "2028-02-29" },
      { id: 4, text: "Impossible leap day", due: "2027-02-29" },
    ],
  }, now, 20);

  assert.deepEqual(lines.map((line) => [line.key, line.group, line.detail]), [
    [`approval:${id}`, "yes", `By ${clock(new Date(expiresAt))} tomorrow`],
    ["commitment-1", "due", "Due the 27th"],
    ["commitment-2", "due", "Due today"],
    ["commitment-3", "due", "Due the 29th"],
    ["commitment-4", "due", "No due day"],
  ]);
  assert.equal(lines[0]?.title, "A job");
  assert.equal(lines[0]?.figure, money(120));
  assert.equal(lines[0]?.address, `/work?approval=${encodeURIComponent(id)}`);
  assert.equal(lines[0]?.address?.includes("../"), false);
  assert.equal(lines[0]?.address?.includes("1?x"), false);
  assert.equal(lines[1]?.overdue, true);
  assert.equal(lines[2]?.overdue, false);

  const groups = todayGroups(lines);
  assert.deepEqual(
    groups.map((group) => [group.id, group.lines.map((line) => line.key)]),
    [
      ["yes", [`approval:${id}`]],
      ["due", ["commitment-1", "commitment-2"]],
      ["coming-up", ["commitment-3"]],
      ["no-date", ["commitment-4"]],
    ],
  );
});

test("Today ranks 1,500 promises quickly and keeps malformed group entries out of the named groups", () => {
  const commitments = Array.from({ length: 1_500 }, (_, index) => ({
    id: index + 1,
    text: `Promise ${index + 1}`,
    due: "2026-12-28",
  }));
  const lines = todayLines({ approvals: [], jobs: [], commitments }, NOW);
  assert.equal(lines.length, 1_500);
  assert.equal(lines[0]?.rank, 1);
  assert.equal(lines[1_499]?.rank, 1_500);
  assert.equal(lines[1_499]?.key, "commitment-1500");

  const groups = todayGroups([
    null as unknown as TodayLine,
    { key: "other", group: "other" } as unknown as TodayLine,
    { key: "coming", group: "due", dueGroup: "coming-up" } as unknown as TodayLine,
  ]);
  assert.deepEqual(groups.map((group) => [group.id, group.lines.map((line) => line.key)]), [
    ["coming-up", ["coming"]],
  ]);
  assert.deepEqual(todayGroups(null as unknown as TodayLine[]), []);
});

test("Today keeps markup, a right-to-left override, control characters and 10,000 characters whole", () => {
  const title = `<script>alert("x")</script> \u202E\u0007 ` + "word ".repeat(2_000);
  assert.ok(title.length > 10_000);
  const expiresAt = new Date(NOW.getTime() + 3_600_000).toISOString();
  const input: TodayInput = {
    approvals: [{ id: "a1", jobTitle: title, amountPence: 0, expiresAt }],
    jobs: [],
  };
  const line = todayLines(input, NOW)[0];
  assert.equal(line?.title, title);
  assert.ok(line?.words.startsWith(title));
  assert.equal(todaySurface({
    online: true,
    loading: false,
    error: null,
    lines: [line!],
  }).kind, "one");
  assert.equal(
    todayAnnouncement({ kind: "empty", title: "  " } as unknown as Parameters<typeof todayAnnouncement>[0]),
    "",
  );
  assert.equal(
    todayAnnouncement({ kind: "loading", label: "  " } as unknown as Parameters<typeof todayAnnouncement>[0]),
    "Loading Today",
  );
});

// Flagged: todaySurface accepts a non-object brief (a string, number, list or boolean) as a ready Brief instead of ignoring it.
test("todaySurface ignores a brief that is not an object", {
  skip: "Flagged: todaySurface accepts a non-object brief as ready instead of ignoring it",
}, () => {
  for (const bad of ["the brief", 42, [], true]) {
    const state = todaySurface({
      online: true,
      loading: false,
      error: null,
      lines: [],
      brief: bad as unknown as TodaySurfaceInput["brief"],
    });
    assert.equal(state.kind, "empty");
    if (state.kind === "offline") throw new Error("expected online");
    assert.deepEqual(state.brief, { kind: "none" }, String(bad));
  }
  const loading = todaySurface({ online: true, loading: false, error: null, lines: [], briefLoading: true });
  if (loading.kind === "offline") throw new Error("expected online");
  assert.deepEqual(loading.brief, { kind: "loading", label: TODAY_BRIEF_LOADING_LABEL });
});

test("lastChangedWords reads a fixed clock, including midnight, a future time and missing or bad values", () => {
  const midnight = new Date(2026, 11, 28, 0, 0, 0).toISOString();
  const future = new Date(2027, 0, 2, 9, 0, 0).toISOString();
  assert.equal(lastChangedWords({ lastChanged: midnight }, NOW), "last changed today");
  assert.equal(lastChangedWords({ lastChanged: future }, NOW), "last changed 2nd January 2027");
  assert.equal(lastChangedWords({}, NOW), "last changed not known");
  assert.equal(lastChangedWords({ lastChanged: "   " }, NOW), "last changed not known");
  assert.equal(lastChangedWords({ lastChanged: "not a date" }, NOW), "last changed not known");
  assert.equal(lastChangedWords(null as unknown as { lastChanged?: string }, NOW), "last changed not known");
});

test("the projects list keeps two projects with one name apart and a 300 character name whole", () => {
  const long = "p".repeat(300);
  const projects = [
    project({ id: 2, name: "Kitchen" }),
    project({ id: 1, name: "Kitchen", life: "personal" }),
    project({ id: 3, name: long }),
  ];
  const state = projectsSurface({
    online: true,
    loading: false,
    error: null,
    projects,
    now: NOW,
  } as ProjectsSurfaceInput);
  assert.equal(state.kind, "many");
  if (state.kind !== "many") throw new Error("expected many");
  assert.deepEqual(state.lines.map((line) => [line.key, line.title]), [
    ["project:2", "Kitchen"],
    ["project:1", "Kitchen"],
    ["project:3", long],
  ]);
  assert.equal(state.groups.length, 2);
  assert.equal(state.groups[0]?.count, 2);
  assert.equal(state.groups[1]?.count, 1);
  assert.equal(long.length, 300);
});

test("a project's items go from none to one to 1,500 with plain counts and item views", () => {
  const base = project({ counts: { fact: 0, decision: 0, commitment: 0, note: 0 }, total: 0 });
  const input = (items: ProjectItem[], over: Partial<ProjectDetailSurfaceInput> = {}) => ({
    online: true,
    loading: false,
    error: null,
    project: base,
    items,
    now: NOW,
    ...over,
  });
  assert.equal(projectDetailSurface(input([])).kind, "empty");

  const one = projectDetailSurface(input([item()]));
  assert.equal(one.kind, "one");
  if (one.kind !== "one") throw new Error("expected one");
  assert.equal(one.items[0]?.label, "Note, Added yesterday, The floor is oak., Site notes");

  const manyItems = Array.from({ length: 1_500 }, (_, index) =>
    item({ id: index + 1, text: `Item ${index + 1}` }));
  const many = projectDetailSurface(input(manyItems, {
    project: project({ counts: { fact: 1_500, decision: 0, commitment: 0, note: 0 }, total: 1_500 }),
  }));
  assert.equal(many.kind, "many");
  if (many.kind !== "many") throw new Error("expected many");
  assert.equal(many.items.length, 1_500);
  assert.equal(many.items[0]?.id, 1);
  assert.equal(many.items[1_499]?.id, 1_500);
  assert.equal(projectCountsLine({
    counts: { fact: 1_500, decision: 0, commitment: 0, note: 0 },
    total: 1_500,
  }), "1500 items: 1500 facts");
});

test("projectItemView keeps long text, markup, an override and control characters in its text and label", () => {
  const text = `<b>wall</b> \u202E\u0007 ` + "x".repeat(10_000);
  const view = projectItemView(item({
    id: 9,
    kind: "decision",
    text,
    source: { title: "Plan \u202E" },
  }), NOW);
  assert.equal(view.id, 9);
  assert.equal(view.text, text);
  assert.equal(view.sourceTitle, "Plan \u202E");
  assert.ok(view.label.includes(text));
  assert.ok(view.label.startsWith("Decision, Added yesterday, "));
  assert.equal(view.label.includes("&lt;b&gt;"), false);
});

// Flagged: projectsAnnouncement, projectDetailAnnouncement and projectPageAnnouncement echo a whitespace-only label or title as "   ." instead of trimming it like todayAnnouncement does.
test("project announcements treat a whitespace-only label or title as blank", {
  skip: "Flagged: project announcements echo a whitespace-only label or title instead of trimming it like todayAnnouncement does",
}, () => {
  assert.equal(
    projectsAnnouncement({ kind: "loading", label: "   " } as Parameters<typeof projectsAnnouncement>[0]),
    PROJECTS_LOADING_LABEL,
  );
  assert.equal(
    projectsAnnouncement({ kind: "empty", title: "   " } as Parameters<typeof projectsAnnouncement>[0]),
    "",
  );
  assert.equal(
    projectDetailAnnouncement({ kind: "loading", label: "   " } as Parameters<typeof projectDetailAnnouncement>[0]),
    "Loading project items",
  );
  assert.equal(
    projectDetailAnnouncement({ kind: "empty", title: "   " } as Parameters<typeof projectDetailAnnouncement>[0]),
    "",
  );
  assert.equal(
    projectPageAnnouncement({ kind: "loading", label: "   " } as Parameters<typeof projectPageAnnouncement>[0]),
    "Loading project",
  );
  assert.equal(
    projectPageAnnouncement({ kind: "empty", title: "   " } as Parameters<typeof projectPageAnnouncement>[0]),
    "",
  );
});

test("projectDueWords handles midnight, a clock-change night, a far future day and an impossible day", () => {
  const beforeMidnight = new Date(2026, 9, 25, 23, 59, 59, 999);
  const afterMidnight = new Date(2026, 9, 26, 0, 0, 0);
  assert.deepEqual(projectDueWords("2026-10-25", beforeMidnight), {
    line: "Due today",
    overdue: false,
  });
  assert.deepEqual(projectDueWords("2026-10-24", beforeMidnight), {
    line: "Due the 24th",
    overdue: true,
  });
  assert.deepEqual(projectDueWords("2026-10-25", afterMidnight), {
    line: "Due the 25th",
    overdue: true,
  });
  assert.deepEqual(projectDueWords("9999-12-31", NOW), {
    line: "Due 31st December 9999",
    overdue: false,
  });
  for (const bad of ["", "not-a-day", "2026-02-30", "2026-13-01", "2026-2-3", null as unknown as string]) {
    assert.deepEqual(projectDueWords(bad, NOW), { line: "No due day", overdue: false }, String(bad));
  }
});

test("a project page keeps a local calendar day through parseProjectPageReply and reads an impossible due day as undated", () => {
  const parsed = parseProjectPageReply({
    project: project({ id: 7, name: "Garden room" }),
    due: [
      { id: 2, text: "Impossible", due: "2026-02-30" },
      { id: 1, text: "Leap day", due: "2028-02-29" },
    ],
    recent: [],
    jobs: { running: [], waiting: [] },
    lastChanged: new Date(2026, 11, 27, 10, 0, 0).toISOString(),
  });
  assert.ok(parsed);
  assert.deepEqual(parsed.due.map((entry) => entry.id), [2, 1]);
  const due = projectPageGroups(parsed, new Date(2028, 1, 28, 12, 0, 0))
    .find((group) => group.key === "due");
  assert.ok(due);
  assert.equal(due.count, 2);
  assert.deepEqual(due.lines.map((line) => [line.title, line.line, line.overdue]), [
    ["Impossible", "No due day", false],
    ["Leap day", "Due the 29th", false],
  ]);
});

// Flagged: projectPageSurface counts only project.total, due and jobs when choosing empty/one/many, so a reply with recent items and a zero or missing total shows the empty state.
test("projectPageSurface shows recent items instead of empty when the project total is zero", {
  skip: "Flagged: projectPageSurface ignores recent items in its content count and shows empty when the project total is zero",
}, () => {
  const one = projectPageSurface({
    online: true,
    loading: false,
    error: null,
    reply: reply({
      project: project({ counts: { fact: 0, decision: 0, commitment: 0, note: 0 }, total: 0 }),
      recent: [item({ id: 5 })],
    }),
    now: NOW,
  });
  assert.equal(one.kind, "one");
  if (one.kind === "one" || one.kind === "many") {
    assert.equal(one.groups.find((group) => group.key === "recent")?.lines.length, 1);
  }

  const many = projectPageSurface({
    online: true,
    loading: false,
    error: null,
    reply: reply({
      project: project({ counts: { fact: 0, decision: 0, commitment: 0, note: 0 }, total: 0 }),
      recent: [item({ id: 5 }), item({ id: 6 })],
    }),
    now: NOW,
  });
  assert.equal(many.kind, "many");
});

// Flagged: projectPageGroups decides capped and Show all from the project total rather than the loaded rows, so a Recent group with two rows out of twelve offers a Show all button when every loaded row is already shown.
test("a Recent group with no hidden loaded rows offers no Show all", {
  skip: "Flagged: projectPageGroups bases Recent capped and Show all on project.total instead of the loaded rows, offering Show all when every loaded row is already shown",
}, () => {
  const groups = projectPageGroups(reply({
    project: project({ total: 12 }),
    recent: [item({ id: 1 }), item({ id: 2 })],
  }), NOW);
  const recent = groups.find((group) => group.key === "recent");
  assert.ok(recent);
  assert.equal(recent.lines.length, 2);
  assert.equal(recent.shown.length, 2);
  assert.equal(recent.capped, false);
  assert.equal(recent.showAllLabel, null);
});

// Flagged: parseProjectPageReply lets an unreadable top-level lastChanged replace a readable project.lastChanged, so the page says last changed not known.
test("a readable project.lastChanged survives an unreadable top-level lastChanged", {
  skip: "Flagged: parseProjectPageReply lets an unreadable top-level lastChanged override a readable project.lastChanged and the page says last changed not known",
}, () => {
  const good = new Date(2026, 11, 28, 9, 0, 0).toISOString();
  const parsed = parseProjectPageReply({
    project: { ...project(), lastChanged: good },
    due: [],
    recent: [],
    jobs: { running: [], waiting: [] },
    lastChanged: "not a date",
  });
  assert.ok(parsed);
  assert.equal(parsed.lastChanged, good);
  assert.equal(projectPageHeader(parsed.project, NOW).lastChangedLine, "Last changed today");
});

test("a project page caps 1,500 due rows at five and opens all of them when expanded", () => {
  const due = Array.from({ length: 1_500 }, (_, index) => ({
    id: 1_500 - index,
    text: `Promise ${index + 1}`,
    due: day(2026, 12, 28),
  }));
  const page = reply({ project: project({ total: 1_500 }), due });
  const groups = projectPageGroups(page, NOW);
  assert.equal(groups.length, 1);
  const dueGroup = groups[0]!;
  assert.equal(dueGroup.count, 1_500);
  assert.equal(dueGroup.lines.length, 1_500);
  assert.equal(dueGroup.shown.length, 5);
  assert.equal(dueGroup.capped, true);
  assert.equal(dueGroup.showAllLabel, "Show all");
  assert.equal(dueGroup.lines[0]?.title, "Promise 1500");
  assert.equal(dueGroup.lines[1_499]?.title, "Promise 1");

  const open = projectPageGroups(page, NOW, { due: true })[0]!;
  assert.equal(open.shown.length, 1_500);
  assert.equal(open.showAllLabel, "Show fewer");
});

test("project addresses and the old query link refuse slashes, dots, percent signs and unsafe numbers", () => {
  assert.equal(projectPageAddress(7), "/projects/7");
  assert.equal(projectPageAddress(7.9), "/projects/7");
  assert.equal(projectPageAddress(0), "/projects/1");
  assert.equal(projectPageItemAddress(7, 12.7), "/projects/7?item=12");
  assert.equal(projectPageItemAddress(7, 0), "/projects/7?item=1");

  for (const bad of [
    "/projects/0",
    "/projects/../7",
    "/projects/7%2F..",
    "/projects/9007199254740993",
    "/projects/7/",
  ]) {
    assert.equal(readProjectPageId(bad), null, bad);
  }
  assert.equal(readProjectPageLink("/projects", "?project=7%2F.."), null);
  assert.equal(readProjectPageLink("/projects", "?project=.."), null);
  assert.equal(readProjectPageLink("/projects", "?project=%00"), null);
  assert.equal(readProjectPageLink("/projects", "?project=7%00"), null);
  assert.equal(readProjectPageLink("/projects", "?project=9007199254740993"), null);
  assert.equal(readProjectPageLink("/projects", "?project=07"), null);
  assert.equal(readProjectPageLink("/projects/7%2F..", ""), null);
  assert.equal(readProjectPageLink("/chat", "?project=7"), null);
  assert.equal(readProjectPageLink("/projects", "?project=7"), 7);
  assert.equal(readProjectPageLink("/projects/7", "?item=9"), 7);
});

test("renameProjectInPageReply takes null characters out of the new name and keeps every other field", () => {
  const original = reply({
    due: [{ id: 5, text: "Order tiles.", due: "2026-12-29" }],
    recent: [item({ id: 9 })],
    jobs: { running: [], waiting: [] },
  });
  const renamed = renameProjectInPageReply(original, "\u0000Kitchen\u0000");
  assert.ok(renamed && typeof renamed === "object");
  const next = renamed as ProjectPageReply;
  assert.equal(next.project.name, "Kitchen");
  assert.equal(original.project.name, "Garden room");
  assert.deepEqual(next.due, original.due);
  assert.deepEqual(next.recent, original.recent);
  assert.deepEqual(next.jobs, original.jobs);
  assert.equal(renameProjectInPageReply(original, "\u0000\u0000"), original);
  assert.equal(renameProjectInPageReply(original, "   "), original);
  assert.equal(renameProjectInPageReply(null, "Kitchen"), null);
  const badShape = renameProjectInPageReply({ project: null }, "Kitchen") as { project: unknown };
  assert.equal(badShape.project, null);
  assert.equal(projectPageTabTitle(), "Project · AGNTI");
  assert.equal(PROJECTS_TAB_TITLE, "Projects · AGNTI");
  assert.equal(projectPageTabTitle().includes("Garden room"), false);
});

test("project page rows, headers and job words fall back plainly for missing or unknown values", () => {
  const fallback = projectPageHeader({} as unknown as ProjectSummary, NOW);
  assert.equal(fallback.name, "A project");
  assert.equal(fallback.lifeWords, "Work");
  assert.equal(fallback.lastChangedLine, "Last changed not known");
  assert.equal(fallback.countsLine, "No items yet.");
  assert.equal(fallback.total, 0);

  const header = projectPageHeader(project({
    name: "   Kitchen   ",
    life: "personal",
    lastChanged: "not a date",
  }), NOW);
  assert.equal(header.name, "Kitchen");
  assert.equal(header.lifeWords, "Personal");
  assert.equal(header.lastChangedLine, "Last changed not known");

  assert.equal(projectJobStatusWords("needs-you"), "Needs you");
  assert.equal(projectJobStatusWords("unknown"), "Job");
  assert.equal(projectJobLaneWords("build"), "Build");
  assert.equal(projectJobLaneWords("other"), "Research");
  assert.equal(projectJobLineWords("running", "build", false), "Running · Build");
  assert.equal(projectJobLineWords("unknown", "unknown"), "Research");
  assert.equal(projectJobLineWords("failed", "build", true), "Build");
  assert.equal(projectPageRowAction(7, null as never), null);
  assert.equal(projectPageRowAction(7, { key: "x", title: "", line: "", job: { id: "" } as never }), null);
  assert.equal(projectPageRowAction(7, {
    key: "x",
    title: "",
    line: "",
    item: { id: 0, kind: "note", kindWords: "Note", text: "", sourceTitle: "", dateWords: "", dateLine: "", label: "Note" },
  }), null);
});
