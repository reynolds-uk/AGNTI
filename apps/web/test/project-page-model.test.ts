import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  PROJECT_PAGE_ADD_NOTE_ARIA_LABEL,
  PROJECT_PAGE_ADD_NOTE_LABEL,
  PROJECT_PAGE_ASK_ARIA_LABEL,
  PROJECT_PAGE_ASK_LABEL,
  PROJECT_PAGE_BACK_ARIA_LABEL,
  PROJECT_PAGE_BACK_LABEL,
  PROJECT_PAGE_BAD_DATA_REASON,
  PROJECT_PAGE_DUE_TITLE,
  PROJECT_PAGE_EMPTY_BODY,
  PROJECT_PAGE_EMPTY_TITLE,
  PROJECT_PAGE_ERROR_REASON,
  PROJECT_PAGE_ERROR_TITLE,
  PROJECT_PAGE_FIND_ARIA_LABEL,
  PROJECT_PAGE_FIND_LABEL,
  PROJECT_PAGE_JOBS_TITLE,
  PROJECT_PAGE_LOADING_LABEL,
  PROJECT_PAGE_NEW_JOB_ARIA_LABEL,
  PROJECT_PAGE_NEW_JOB_LABEL,
  PROJECT_PAGE_OFFLINE_BODY,
  PROJECT_PAGE_OFFLINE_WHY,
  PROJECT_PAGE_OPEN_ITEM_LABEL,
  PROJECT_PAGE_OPEN_JOB_LABEL,
  PROJECT_PAGE_RECENT_TITLE,
  PROJECT_PAGE_SHOW_ALL_LABEL,
  PROJECT_PAGE_SHOW_FEWER_LABEL,
  parseProjectPageReply,
  projectDueWords,
  projectPageAddress,
  projectJobLineWords,
  projectPageAnnouncement,
  projectPageGroups,
  projectPageHeader,
  projectPageItemAddress,
  projectPageRowAction,
  projectPageSurface,
  readProjectPageId,
  readProjectPageLink,
} from "../src/project-page-model.ts";
import type { ProjectPageReply } from "../src/project-page-model.ts";
import type { ProjectItem, ProjectSummary } from "../src/projects-model.ts";
import type { JobRow } from "../src/work-model.ts";

const NOW = new Date(2026, 11, 25, 12, 0, 0);

function day(offset: number): string {
  const date = new Date(2026, 11, 25 + offset);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function project(over: Partial<ProjectSummary> = {}): ProjectSummary {
  return {
    id: 7,
    name: "Garden room",
    life: "work",
    counts: { fact: 1, decision: 1, commitment: 1, note: 1 },
    total: 4,
    lastChanged: new Date(2026, 11, 25, 10, 0, 0).toISOString(),
    ...over,
  };
}

function item(id: number, kind: ProjectItem["kind"], text: string, hours: number, source: string): ProjectItem {
  return {
    id,
    kind,
    text,
    importedAt: new Date(NOW.getTime() - hours * 3_600_000).toISOString(),
    source: { title: source },
  };
}

function job(id: string, status: JobRow["status"], title: string, lane: JobRow["lane"] = "research"): JobRow {
  return {
    id,
    title,
    lane,
    status,
    spentPence: 0,
    budgetPence: 0,
    model: null,
    lastStep: null,
    verdict: null,
    createdAt: NOW.toISOString(),
    startedAt: null,
    endedAt: null,
  };
}

function reply(over: Partial<ProjectPageReply> = {}): ProjectPageReply {
  const base: ProjectPageReply = {
    project: project(),
    due: [],
    recent: [],
    jobs: { running: [], waiting: [] },
    lastChanged: "2026-12-25T10:00:00.000Z",
  };
  return { ...base, ...over };
}

test("the header says the name, part of life, counts by kind and when it last changed", () => {
  const header = projectPageHeader(project({ life: "personal" }), NOW);
  assert.equal(header.name, "Garden room");
  assert.equal(header.life, "personal");
  assert.equal(header.lifeWords, "Personal");
  assert.equal(header.lastChangedLine, "Last changed today");
  assert.equal(header.countsLine, "4 items: 1 fact, 1 decision, 1 promise, 1 note");

  const unknown = projectPageHeader(project({ lastChanged: "not a date" }), NOW);
  assert.equal(unknown.lastChangedLine, "Last changed not known");
});

test("promises due are earliest first so overdue come first, and undated promises are left out", () => {
  const page = reply({
    due: [
      { id: 3, text: "Later promise", due: day(3) },
      { id: 1, text: "Overdue promise", due: day(-2) },
      { id: 2, text: "Today promise", due: day(0) },
    ],
  });
  const groups = projectPageGroups(page, NOW);
  const due = groups.find((group) => group.key === "due");
  assert.ok(due);
  assert.equal(due.title, PROJECT_PAGE_DUE_TITLE);
  assert.equal(due.count, 3);
  assert.deepEqual(due.lines.map((line) => line.title), [
    "Overdue promise",
    "Today promise",
    "Later promise",
  ]);
  assert.deepEqual(due.lines.map((line) => line.overdue), [true, false, false]);
  assert.equal(due.lines[0]?.line, "Due the 23rd");
  assert.equal(due.lines[1]?.line, "Due today");
  assert.match(due.lines[2]?.line ?? "", /^Due the 28th$/);
  assert.equal(due.capped, false);
  assert.equal(due.showAllLabel, null);
  assert.equal(projectDueWords("not-a-day", NOW).line, "No due day");
});

test("a late promise keeps its Overdue tag and its line gives only the day", () => {
  const page = reply({
    due: [{ id: 1, text: "Order tiles.", due: day(-2) }],
  });
  const due = projectPageGroups(page, NOW).find((group) => group.key === "due")!;
  const row = due.lines[0]!;
  assert.equal(row.overdue, true);
  assert.equal(row.line, "Due the 23rd");
  const heard = `Overdue ${row.title} ${row.line}`;
  assert.equal((heard.match(/overdue/gi) ?? []).length, 1);
  assert.equal((heard.match(/23rd/g) ?? []).length, 1);
  assert.equal(projectDueWords(day(-2), NOW).overdue, true);
  assert.equal(projectDueWords(day(0), NOW).line, "Due today");
  assert.equal(projectDueWords("", NOW).line, "No due day");
});

test("a job keeps its state tag and its line gives only the kind of job", () => {
  const page = reply({
    jobs: {
      running: [
        job("run-1", "running", "Read notes", "research"),
        job("run-2", "queued", "Build quote", "build"),
      ],
      waiting: [job("wait-1", "needs-you", "Approve order", "build")],
    },
  });
  const jobs = projectPageGroups(page, NOW).find((group) => group.key === "jobs")!;
  assert.deepEqual(jobs.lines.map((row) => row.line), ["Build", "Research", "Build"]);
  assert.deepEqual(jobs.lines.map((row) => row.status), ["needs-you", "running", "queued"]);
  const heard = `Needs you ${jobs.lines[0]!.title} ${jobs.lines[0]!.line}`;
  assert.equal((heard.match(/needs you/gi) ?? []).length, 1);
  assert.equal(projectJobLineWords("needs-you", "build", false), "Needs you · Build");
});

test("Due, Recent and Jobs show true counts, cap at five and offer Show all then Show fewer", () => {
  const promises = Array.from({ length: 7 }, (_, index) => ({
    id: index + 1,
    text: `Promise ${index + 1}`,
    due: day(index - 3),
  }));
  const recent = Array.from({ length: 6 }, (_, index) =>
    item(index + 10, "note", `Recent note ${index + 1}`, index + 1, "Site notes"));
  const running = Array.from({ length: 4 }, (_, index) =>
    job(`run-${index}`, "running", `Running job ${index + 1}`, index % 2 ? "build" : "research"));
  const waiting = [job("wait-1", "needs-you", "Waiting job 1"), job("wait-2", "needs-you", "Waiting job 2")];
  const page = reply({
    project: project({ total: 12 }),
    due: promises,
    recent,
    jobs: { running, waiting },
  });

  const groups = projectPageGroups(page, NOW);
  assert.deepEqual(groups.map((group) => group.title), [
    PROJECT_PAGE_DUE_TITLE,
    PROJECT_PAGE_RECENT_TITLE,
    PROJECT_PAGE_JOBS_TITLE,
  ]);
  const due = groups.find((group) => group.key === "due")!;
  assert.equal(due.count, 7);
  assert.equal(due.shown.length, 5);
  assert.equal(due.capped, true);
  assert.equal(due.showAllLabel, PROJECT_PAGE_SHOW_ALL_LABEL);

  const recentGroup = groups.find((group) => group.key === "recent")!;
  assert.equal(recentGroup.count, 12, "the Recent heading counts every item in the project");
  assert.equal(recentGroup.shown.length, 5);
  assert.equal(recentGroup.capped, true);
  assert.match(recentGroup.lines[0]?.line ?? "", /^Note · Added today · Site notes$/);

  const jobs = groups.find((group) => group.key === "jobs")!;
  assert.equal(jobs.count, 6);
  assert.equal(jobs.shown.length, 5);
  assert.equal(jobs.capped, true);
  assert.equal(jobs.lines[0]?.line, "Research");
  assert.equal(jobs.lines[2]?.line, "Research");
  assert.equal(jobs.lines[3]?.line, "Build");

  const open = projectPageGroups(page, NOW, { due: true, recent: true, jobs: true });
  for (const group of open) {
    assert.equal(group.expanded, true, group.key);
    assert.equal(group.lines.length, group.shown.length, group.key);
    assert.equal(group.showAllLabel, PROJECT_PAGE_SHOW_FEWER_LABEL, group.key);
  }
  assert.equal(open.find((group) => group.key === "due")!.shown.length, 7);
  assert.equal(open.find((group) => group.key === "jobs")!.shown.length, 6);
});

test("the surface reaches loading, offline, error, empty, one and many with plain words", () => {
  const offline = projectPageSurface({
    online: false,
    loading: true,
    error: "Ignored",
    reply: null,
    now: NOW,
  });
  assert.equal(offline.kind, "offline");
  if (offline.kind === "offline") {
    assert.equal(offline.title, "You're offline");
    assert.equal(offline.body, PROJECT_PAGE_OFFLINE_BODY);
    assert.equal(offline.why, PROJECT_PAGE_OFFLINE_WHY);
  }

  const loading = projectPageSurface({ online: true, loading: true, error: null, reply: null, now: NOW });
  assert.equal(loading.kind, "loading");
  if (loading.kind === "loading") assert.equal(loading.label, PROJECT_PAGE_LOADING_LABEL);
  assert.equal(projectPageAnnouncement(loading), PROJECT_PAGE_LOADING_LABEL);

  const error = projectPageSurface({ online: true, loading: false, error: "No record", reply: null, now: NOW });
  assert.equal(error.kind, "error");
  if (error.kind === "error") {
    assert.equal(error.title, PROJECT_PAGE_ERROR_TITLE);
    assert.equal(error.reason, "No record");
  }
  const noReason = projectPageSurface({ online: true, loading: false, error: "  ", reply: null, now: NOW });
  assert.equal(noReason.kind, "error");
  if (noReason.kind === "error") assert.equal(noReason.reason, PROJECT_PAGE_ERROR_REASON);

  const bad = projectPageSurface({ online: true, loading: false, error: null, reply: { project: {} }, now: NOW });
  assert.equal(bad.kind, "error");
  if (bad.kind === "error") assert.equal(bad.reason, PROJECT_PAGE_BAD_DATA_REASON);

  const empty = projectPageSurface({
    online: true,
    loading: false,
    error: null,
    reply: reply({ project: project({ counts: { fact: 0, decision: 0, commitment: 0, note: 0 }, total: 0 }) }),
    now: NOW,
  });
  assert.equal(empty.kind, "empty");
  if (empty.kind === "empty") {
    assert.equal(empty.title, PROJECT_PAGE_EMPTY_TITLE);
    assert.equal(empty.body, PROJECT_PAGE_EMPTY_BODY);
    assert.equal(empty.header.name, "Garden room");
  }
  assert.equal(projectPageAnnouncement(empty), `${PROJECT_PAGE_EMPTY_TITLE}.`);

  const one = projectPageSurface({
    online: true,
    loading: false,
    error: null,
    reply: reply({
      project: project({ counts: { fact: 0, decision: 1, commitment: 0, note: 0 }, total: 1 }),
      recent: [item(1, "decision", "Use cedar cladding.", 1, "Plan")],
    }),
    now: NOW,
  });
  assert.equal(one.kind, "one");
  if (one.kind === "one") {
    assert.equal(one.groups.length, 1);
    assert.equal(one.countsLine, "1 item: 1 decision");
  }

  const many = projectPageSurface({
    online: true,
    loading: false,
    error: null,
    reply: reply({
      due: [{ id: 1, text: "Order tiles by Friday.", due: day(-1) }],
      recent: [item(1, "commitment", "Order tiles by Friday.", 1, "Quote")],
      jobs: { running: [job("j1", "running", "Check quotes")], waiting: [] },
    }),
    now: NOW,
  });
  assert.equal(many.kind, "many");
  if (many.kind === "many") {
    assert.equal(many.groups.map((group) => group.key).join(","), "due,recent,jobs");
  }
  assert.equal(projectPageAnnouncement(many), "Project loaded.");
  assert.equal(projectPageAnnouncement(offline), "You're offline.");
});

test("each project page row names the item address or job it opens", () => {
  const page = reply({
    due: [{ id: 5, text: "Order tiles by Friday.", due: day(1) }],
    recent: [item(9, "decision", "Use cedar cladding.", 1, "Plan")],
    jobs: { running: [job("job-2", "running", "Check quotes")], waiting: [] },
  });
  const groups = projectPageGroups(page, NOW);
  const due = groups.find((group) => group.key === "due")!.lines[0]!;
  const recent = groups.find((group) => group.key === "recent")!.lines[0]!;
  const jobs = groups.find((group) => group.key === "jobs")!.lines[0]!;

  assert.equal(PROJECT_PAGE_OPEN_ITEM_LABEL, "Open item");
  assert.equal(PROJECT_PAGE_OPEN_JOB_LABEL, "Open job detail");
  assert.equal(projectPageItemAddress(7, 9), "/projects/7?item=9");
  assert.deepEqual(projectPageRowAction(7, due), {
    kind: "item",
    id: 5,
    address: "/projects/7?item=5",
  });
  assert.deepEqual(projectPageRowAction(7, recent), {
    kind: "item",
    id: 9,
    address: "/projects/7?item=9",
  });
  assert.deepEqual(projectPageRowAction(7, jobs), { kind: "job", id: "job-2" });
  assert.equal(projectPageRowAction(7, { key: "empty", title: "", line: "" }), null);
});

test("a good reply parses, a broken one is refused, and the address is exact", () => {
  const parsed = parseProjectPageReply({
    project: project(),
    due: [{ id: 1, text: "Order tiles.", due: day(1) }],
    recent: [item(2, "fact", "The wall is stone.", 2, "Notes")],
    jobs: { running: [job("j1", "running", "Check")], waiting: [] },
    lastChanged: "2026-12-25T10:00:00.000Z",
  });
  assert.ok(parsed);
  assert.equal(parsed.project.name, "Garden room");
  assert.equal(parsed.due.length, 1);
  assert.equal(parsed.recent.length, 1);
  assert.equal(parsed.jobs.running.length, 1);
  assert.equal(parsed.lastChanged, "2026-12-25T10:00:00.000Z");
  assert.equal(parseProjectPageReply(null), null);
  assert.equal(parseProjectPageReply({ project: { id: 0, name: "" } }), null);

  assert.equal(PROJECT_PAGE_ASK_LABEL, "Ask");
  assert.equal(PROJECT_PAGE_NEW_JOB_LABEL, "Job");
  assert.equal(PROJECT_PAGE_ADD_NOTE_LABEL, "Note");
  assert.equal(PROJECT_PAGE_FIND_LABEL, "Find");
  assert.equal(PROJECT_PAGE_BACK_LABEL, "Projects");
  assert.equal(PROJECT_PAGE_BACK_ARIA_LABEL, "Back to Projects");
  assert.equal(projectPageAddress(7), "/projects/7");
  assert.equal(readProjectPageId("/projects/7"), 7);
  assert.equal(readProjectPageId("/projects/0"), null);
  assert.equal(readProjectPageId("/projects/7/items"), null);
  assert.equal(readProjectPageId("/projects"), null);
  assert.equal(readProjectPageId("/projects/not-a-number"), null);
  assert.equal(readProjectPageLink("/projects", "?project=7"), 7);
  assert.equal(readProjectPageLink("/projects/7", "?project=9"), 7);
  assert.equal(readProjectPageLink("/projects", "?project=0"), null);
  assert.equal(readProjectPageLink("/projects", "?project=abc"), null);
  assert.equal(readProjectPageLink("/chat", "?project=7"), null);
});

test("the project page actions show short words with full accessible names in one row that does not wrap", () => {
  assert.equal(PROJECT_PAGE_ASK_LABEL, "Ask");
  assert.equal(PROJECT_PAGE_NEW_JOB_LABEL, "Job");
  assert.equal(PROJECT_PAGE_ADD_NOTE_LABEL, "Note");
  assert.equal(PROJECT_PAGE_FIND_LABEL, "Find");
  assert.equal(PROJECT_PAGE_ASK_ARIA_LABEL, "Ask about this project");
  assert.equal(PROJECT_PAGE_NEW_JOB_ARIA_LABEL, "New job for this project");
  assert.equal(PROJECT_PAGE_ADD_NOTE_ARIA_LABEL, "Add a note to this project");
  assert.equal(PROJECT_PAGE_FIND_ARIA_LABEL, "Find in this project");

  const page = readFileSync(new URL("../src/project-page.tsx", import.meta.url), "utf8");
  for (const name of [
    "PROJECT_PAGE_ASK_LABEL",
    "PROJECT_PAGE_NEW_JOB_LABEL",
    "PROJECT_PAGE_ADD_NOTE_LABEL",
    "PROJECT_PAGE_FIND_ARIA_LABEL",
    "PROJECT_PAGE_ASK_ARIA_LABEL",
    "PROJECT_PAGE_NEW_JOB_ARIA_LABEL",
    "PROJECT_PAGE_ADD_NOTE_ARIA_LABEL",
  ]) {
    assert.ok(page.includes(name), `project-page.tsx uses ${name}`);
  }

  const row = /const actions = [\s\S]*?<div className="([^"]+)">/.exec(page);
  assert.ok(row, "the actions wrapper exists");
  const classes = (row[1] ?? "").split(/\s+/).filter(Boolean);
  assert.ok(!classes.includes("flex-wrap"), "the actions wrapper does not wrap");
  assert.ok(classes.includes("flex") && classes.includes("items-center") && classes.includes("gap-1"));
  assert.ok(!classes.includes("flex-col"), "the actions wrapper is not a column");
});

test("promises that name no day stand after those that do, and are counted with them", () => {
  const reply = parseProjectPageReply({ project: { id: 1, name: "Cafe", life: "work", counts: { fact: 0, decision: 0, commitment: 3, note: 0 }, total: 3 }, due: [{ id: 2, text: "Pay", due: "2027-01-05" }], undated: [{ id: 3, text: "Call" }, { id: 0, text: "x" }, { id: 4, text: " " }], recent: [], jobs: { running: [], waiting: [] }, lastChanged: "2027-01-01T10:00:00.000Z" })!;
  const [group] = projectPageGroups(reply, new Date(2027, 0, 1, 12));
  assert.deepEqual([group!.title, group!.count, group!.lines.map((l) => [l.title, l.line])], ["Promises", 2, [["Pay", "Due the 5th"], ["Call", "No day yet"]]]);
});
