import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { states } from "../src/gallery/project-page-data.ts";
import {
  PROJECT_PAGE_ADD_NOTE_LABEL,
  PROJECT_PAGE_BAD_DATA_REASON,
  PROJECT_PAGE_DUE_TITLE,
  PROJECT_PAGE_EMPTY_BODY,
  PROJECT_PAGE_EMPTY_TITLE,
  PROJECT_PAGE_JOBS_TITLE,
  PROJECT_PAGE_LOADING_LABEL,
  PROJECT_PAGE_OFFLINE_BODY,
  PROJECT_PAGE_OFFLINE_WHY,
  PROJECT_PAGE_RECENT_TITLE,
  PROJECT_PAGE_SHOW_ALL_LABEL,
  projectPageGroups,
  projectPageRowAction,
  projectPageSurface,
} from "../src/project-page-model.ts";
import type { ProjectPageReply, ProjectPageSurfaceState } from "../src/project-page-model.ts";
import {
  PROJECT_RENAME_DUPLICATE_REASON,
  PROJECT_RENAME_TOO_LONG_WHY,
  PROJECT_RENAME_UNCHANGED_WHY,
  projectRenameErrorMessage,
  projectRenameSurface,
} from "../src/project-rename-model.ts";

type GalleryState = (typeof states)[number];

const STATE_NAMES = [
  "Loading",
  "New and empty",
  "One item",
  "Busy",
  "Waiting for your yes",
  "Long titles",
  "Large counts",
  "The sample project",
  "Taking the sample out",
  "Sample not taken out",
  "Rename open",
  "Rename refused",
  "Rename long name",
  "Broken reply",
  "Error",
  "Offline",
];

const EXPECTED_KINDS: Record<string, string> = {
  Loading: "loading",
  "New and empty": "empty",
  "One item": "one",
  Busy: "many",
  "Waiting for your yes": "many",
  "Long titles": "many",
  "Large counts": "many",
  "The sample project": "many",
  "Taking the sample out": "many",
  "Sample not taken out": "many",
  "Rename open": "one",
  "Rename refused": "one",
  "Rename long name": "many",
  "Broken reply": "error",
  Error: "error",
  Offline: "offline",
};

const NOW = new Date("2026-12-20T12:00:00.000Z");

function stateNamed(name: string): GalleryState {
  const found = states.find((state) => state.state === name);
  if (!found) throw new Error(`missing project gallery state: ${name}`);
  return found;
}

function projectReply(state: GalleryState): GalleryState["replies"][string] {
  const reply = state.replies["GET /api/projects/1"];
  if (!reply) throw new Error(`missing project reply for ${state.state}`);
  return reply;
}

function surfaceFor(state: GalleryState): ProjectPageSurfaceState {
  const reply = projectReply(state);
  const online = !Object.values(state.replies).some((entry) => "fail" in entry);
  if (!online) {
    return projectPageSurface({ online: false, loading: false, error: null, reply: null, now: NOW });
  }
  if ("wait" in reply) {
    return projectPageSurface({ online: true, loading: true, error: null, reply: null, now: NOW });
  }
  if ("fail" in reply) {
    return projectPageSurface({ online: false, loading: false, error: null, reply: null, now: NOW });
  }
  if (reply.status >= 400) {
    const body = reply.body as { error: string };
    return projectPageSurface({ online: true, loading: false, error: body.error, reply: null, now: NOW });
  }
  return projectPageSurface({ online: true, loading: false, error: null, reply: reply.body, now: NOW });
}

test("the project gallery lists every state with plain notes and the replies the screen asks for", () => {
  assert.equal(states.every((state) => state.surface === "Project"), true);
  assert.deepEqual(states.map((state) => state.state), STATE_NAMES);
  for (const state of states) {
    assert.equal(typeof state.note, "string", state.state);
    assert.ok(state.note && state.note.length > 0, state.state);
    assert.match(state.note, /^[A-Z].*\.$/, state.state);
    assert.doesNotMatch(state.note, /!/, state.state);
    assert.ok(state.replies["GET /api/projects/1"], state.state);
    const expectedKeys = state.state === "Busy"
      ? ["GET /api/projects/1", "GET /api/projects/1/items"]
      : state.state === "Rename refused"
        ? ["GET /api/projects/1", "PUT /api/projects/1"]
        : state.sample !== undefined
        ? ["GET /api/projects/1", "POST /api/sample/take-out"]
        : ["GET /api/projects/1"];
    assert.deepEqual(Object.keys(state.replies).sort(), expectedKeys, state.state);
    const renamed = ["Rename open", "Rename refused", "Rename long name"].includes(state.state);
    assert.equal(state.rename !== undefined, renamed, state.state);
  }
});

test("the rename states show the real sheet open, off unchanged, refused by the server and over the limit", () => {
  const renameSurface = (state: GalleryState, name: string, failure?: string | null) => {
    const reply = projectReply(state);
    if ("wait" in reply || "fail" in reply || reply.status >= 400) {
      throw new Error(`expected a project reply for ${state.state}`);
    }
    const project = (reply.body as ProjectPageReply).project;
    return projectRenameSurface({
      online: true,
      originalName: project.name,
      name,
      failure: failure ?? null,
    });
  };

  const open = stateNamed("Rename open");
  if (!open.rename) throw new Error("expected the open rename state");
  assert.equal(open.rename.type, undefined);
  const openReply = projectReply(open);
  if ("wait" in openReply || "fail" in openReply) throw new Error("expected open reply");
  const openName = (openReply.body as ProjectPageReply).project.name;
  assert.equal(openName, "Hallway cupboard");
  const unchanged = renameSurface(open, openName);
  assert.equal(unchanged.canSave, false);
  assert.equal(unchanged.problem, "unchanged");
  assert.equal(unchanged.why, PROJECT_RENAME_UNCHANGED_WHY);
  assert.equal(unchanged.why, "Enter a new name");

  const refused = stateNamed("Rename refused");
  const refusedRename = refused.rename;
  if (!refusedRename || typeof refusedRename.type !== "string") {
    throw new Error("expected a typed name in the refused state");
  }
  assert.equal(refusedRename.save, true);
  assert.equal(refusedRename.type, "Kitchen refit");
  assert.notEqual(refusedRename.type, openName);
  assert.equal(renameSurface(refused, refusedRename.type).canSave, true);
  const put = refused.replies["PUT /api/projects/1"];
  if (!put || "wait" in put || "fail" in put) throw new Error("expected the rename reply");
  assert.equal(put.status, 409);
  const serverWords = (put.body as { error: string }).error;
  assert.equal(serverWords, PROJECT_RENAME_DUPLICATE_REASON);
  assert.equal(serverWords, "A project with that name already exists.");
  assert.equal(
    renameSurface(refused, refusedRename.type, projectRenameErrorMessage(new Error(serverWords))).failure,
    serverWords,
  );

  const long = stateNamed("Rename long name");
  const longRename = long.rename;
  if (!longRename || typeof longRename.type !== "string") {
    throw new Error("expected a typed name in the long state");
  }
  assert.ok(longRename.type.length > 80);
  const longSurface = renameSurface(long, longRename.type);
  assert.equal(longSurface.problem, "too_long");
  assert.equal(longSurface.canSave, false);
  assert.equal(longSurface.why, PROJECT_RENAME_TOO_LONG_WHY);
  assert.equal(longSurface.why, "Keep the name to 80 characters or fewer");

  const entriesSource = readFileSync(new URL("../src/gallery/project-page-entries.tsx", import.meta.url), "utf8");
  assert.match(entriesSource, /from "\.\.\/project-page\.tsx"/);
  assert.match(entriesSource, /PROJECT_RENAME_LABEL/);
  assert.match(entriesSource, /PROJECT_RENAME_NAME_LABEL/);
  assert.match(entriesSource, /PROJECT_RENAME_SAVE_LABEL/);
  assert.match(entriesSource, /state\.rename/);
  assert.match(entriesSource, /setNativeValue/);
  assert.doesNotMatch(entriesSource, /\bfetch\(/);
});

test("every project gallery state reaches the state it is named for", () => {
  for (const state of states) {
    const surface = surfaceFor(state);
    assert.equal(surface.kind, EXPECTED_KINDS[state.state], state.state);
  }

  const loading = surfaceFor(stateNamed("Loading"));
  assert.equal(loading.kind, "loading");
  if (loading.kind === "loading") assert.equal(loading.label, PROJECT_PAGE_LOADING_LABEL);

  const empty = surfaceFor(stateNamed("New and empty"));
  assert.equal(empty.kind, "empty");
  if (empty.kind === "empty") {
    assert.equal(empty.title, PROJECT_PAGE_EMPTY_TITLE);
    assert.equal(empty.body, PROJECT_PAGE_EMPTY_BODY);
    assert.equal(empty.project.total, 0);
  }

  const one = surfaceFor(stateNamed("One item"));
  assert.equal(one.kind, "one");
  if (one.kind === "one") {
    assert.equal(one.project.total, 1);
    assert.equal(one.groups.length, 1);
    assert.equal(one.groups[0]?.key, "recent");
    assert.equal(one.groups[0]?.shown.length, 1);
  }

  const broken = surfaceFor(stateNamed("Broken reply"));
  assert.equal(broken.kind, "error");
  if (broken.kind === "error") assert.equal(broken.reason, PROJECT_PAGE_BAD_DATA_REASON);

  const error = surfaceFor(stateNamed("Error"));
  assert.equal(error.kind, "error");
  if (error.kind === "error") assert.equal(error.reason, "The project could not be loaded.");

  const offline = surfaceFor(stateNamed("Offline"));
  assert.equal(offline.kind, "offline");
  if (offline.kind === "offline") {
    assert.equal(offline.body, PROJECT_PAGE_OFFLINE_BODY);
    assert.equal(offline.why, PROJECT_PAGE_OFFLINE_WHY);
  }

  const pageSource = readFileSync(new URL("../src/project-page.tsx", import.meta.url), "utf8");
  assert.match(pageSource, /<ErrorState[\s\S]*?onRetry=/);
  assert.match(pageSource, /icon=\{ChevronLeft\}[\s\S]*?label=\{PROJECT_PAGE_BACK_ARIA_LABEL\}/);
  assert.equal([...pageSource.matchAll(/\{topLine\(/g)].length, 4);
  assert.equal([...pageSource.matchAll(/\{topLine\(false\)\}/g)].length, 3);
  assert.equal([...pageSource.matchAll(/\{topLine\(true\)\}/g)].length, 1);
  assert.doesNotMatch(pageSource, /Back to projects/);
  assert.equal(PROJECT_PAGE_ADD_NOTE_LABEL, "Note");
  assert.match(pageSource, /PROJECT_PAGE_ADD_NOTE_LABEL/);
  assert.match(pageSource, /<Button look="quiet"[\s\S]*?onAddNote\?\.\(project\)[\s\S]*?PROJECT_PAGE_ADD_NOTE_LABEL/);

  const entriesSource = readFileSync(new URL("../src/gallery/project-page-entries.tsx", import.meta.url), "utf8");
  assert.match(entriesSource, /onAddNote=\{\(\) => \{\}\}/);
  assert.match(entriesSource, /onOpenItem=\{\(\) => \{\}\}/);
  assert.match(entriesSource, /onOpenJob=\{\(\) => \{\}\}/);

  const busyBody = projectReply(stateNamed("Busy"));
  if ("wait" in busyBody || "fail" in busyBody) throw new Error("expected busy reply");
  const busyGroups = projectPageGroups(busyBody.body as ProjectPageReply, NOW);
  for (const group of busyGroups) {
    for (const line of group.shown) {
      assert.ok(projectPageRowAction(1, line) !== null, `${group.key}: ${line.key}`);
    }
  }
});

test("the busy state shows Due, Recent and Jobs with true counts and Show all", () => {
  const busy = stateNamed("Busy");
  const reply = projectReply(busy);
  if ("wait" in reply || "fail" in reply) throw new Error("expected busy reply");
  const body = reply.body as ProjectPageReply;
  assert.equal(body.recent.length, 5, "the page reply sends only the five newest items");
  assert.equal(body.project.total, 8);
  assert.equal(body.due.length, 6);
  assert.equal(body.jobs.running.length, 2);
  assert.equal(body.jobs.waiting.length, 1);

  const itemsReply = busy.replies["GET /api/projects/1/items"];
  if (!itemsReply || "wait" in itemsReply || "fail" in itemsReply) {
    throw new Error("expected items reply");
  }
  assert.equal((itemsReply.body as { items: unknown[] }).items.length, 8);

  const groups = projectPageGroups(body, NOW);
  assert.deepEqual(groups.map((group) => group.title), [
    PROJECT_PAGE_DUE_TITLE,
    PROJECT_PAGE_RECENT_TITLE,
    PROJECT_PAGE_JOBS_TITLE,
  ]);
  const due = groups.find((group) => group.key === "due")!;
  assert.equal(due.count, 6);
  assert.equal(due.shown.length, 5);
  assert.equal(due.showAllLabel, PROJECT_PAGE_SHOW_ALL_LABEL);
  assert.equal(due.lines[0]?.overdue, true);
  const recent = groups.find((group) => group.key === "recent")!;
  assert.equal(recent.count, 8);
  assert.equal(recent.shown.length, 5);
  assert.equal(recent.showAllLabel, PROJECT_PAGE_SHOW_ALL_LABEL);
  const jobs = groups.find((group) => group.key === "jobs")!;
  assert.equal(jobs.count, 3);
  assert.equal(jobs.shown.length, 3);
  assert.equal(jobs.showAllLabel, null);
  assert.equal(jobs.lines[0]?.line, "Build");
  const rowCount = groups.reduce((total, group) => total + group.shown.length, 0);
  assert.ok(rowCount >= 8, "the busy state must be enough to scroll on a phone");
});

test("the waiting, long title, large count and broken reply states show their special case", () => {
  const waiting = stateNamed("Waiting for your yes");
  const waitingReply = projectReply(waiting);
  if ("wait" in waitingReply || "fail" in waitingReply) throw new Error("expected waiting reply");
  const waitingBody = waitingReply.body as ProjectPageReply;
  assert.equal(waitingBody.jobs.running.length, 0);
  assert.equal(waitingBody.jobs.waiting.length, 1);
  assert.equal(waitingBody.jobs.waiting[0]?.status, "needs-you");
  assert.equal(waitingBody.jobs.waiting[0]?.lastStep, "Waiting for your yes to spend");
  const waitingSurface = surfaceFor(waiting);
  assert.equal(waitingSurface.kind, "many");
  if (waitingSurface.kind === "many") {
    const jobs = waitingSurface.groups.find((group) => group.key === "jobs");
    assert.equal(jobs?.lines[0]?.line, "Build");
  }

  const long = stateNamed("Long titles");
  const longReply = projectReply(long);
  if ("wait" in longReply || "fail" in longReply) throw new Error("expected long reply");
  const longBody = longReply.body as ProjectPageReply;
  assert.ok(longBody.project.name.length > 60, "the project name must be long enough to wrap");
  assert.ok(longBody.recent.some((entry) => entry.text.length > 60));
  assert.ok(longBody.due.some((entry) => entry.text.length > 60));
  assert.ok(longBody.jobs.running.some((job) => job.title.length > 60));
  const longSurface = surfaceFor(long);
  assert.equal(longSurface.kind, "many");
  if (longSurface.kind === "many") {
    assert.equal(longSurface.header.name, longBody.project.name);
    assert.ok(longSurface.groups.every((group) => group.lines.some((line) => line.title.length > 60)));
  }

  const large = stateNamed("Large counts");
  const largeReply = projectReply(large);
  if ("wait" in largeReply || "fail" in largeReply) throw new Error("expected large reply");
  const largeBody = largeReply.body as ProjectPageReply;
  assert.ok(largeBody.project.total >= 1_000_000);
  const largeSurface = surfaceFor(large);
  assert.equal(largeSurface.kind, "many");
  if (largeSurface.kind === "many") {
    assert.match(largeSurface.header.countsLine, /^1500000 items: 500000 facts/);
  }

  const broken = stateNamed("Broken reply");
  const brokenReply = projectReply(broken);
  if ("wait" in brokenReply || "fail" in brokenReply) throw new Error("expected broken reply");
  assert.equal(brokenReply.status, 200);
  assert.deepEqual(brokenReply.body, { project: {} });
});

// Signed out and nothing found cannot happen on a project's own page: signing out leaves for the Sign in surface, and the page has no search or separate not-found state.
test("the gallery covers every kind of state, one lead, unique names and a different picture for every state", () => {
  const names = states.map((state) => state.state);
  assert.equal(new Set(names).size, names.length);

  const leads = states.filter((state) => state.lead === true);
  assert.equal(leads.length, 1);
  assert.equal(leads[0]?.state, "Busy");

  const kinds = new Set(Object.values(EXPECTED_KINDS));
  for (const kind of ["loading", "empty", "one", "many", "error", "offline"]) {
    assert.ok(kinds.has(kind), kind);
  }
  for (const special of [
    "One item",
    "Waiting for your yes",
    "Long titles",
    "Large counts",
    "Broken reply",
  ]) {
    assert.ok(names.includes(special), special);
  }

  const pictures = states.map((state) => JSON.stringify(
    Object.entries(state.replies)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, reply]) => [key, "status" in reply ? [reply.status, reply.body] : reply]),
  ));
  assert.equal(new Set(pictures).size, states.length);
});

test("every made-up date is an ISO string near the 20th of December 2026 and the words are plain British English", () => {
  const from = Date.parse("2026-12-14T00:00:00.000Z");
  const to = Date.parse("2026-12-27T00:00:00.000Z");
  const iso = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
  const checkIso = (value: string, label: string) => {
    assert.match(value, iso, label);
    const time = Date.parse(value);
    assert.equal(Number.isFinite(time), true, label);
    assert.ok(time >= from && time <= to, `${label}: ${value}`);
  };
  const checkDay = (value: string, label: string) => {
    assert.match(value, /^\d{4}-\d{2}-\d{2}$/, label);
    const time = Date.parse(`${value}T12:00:00.000Z`);
    assert.equal(Number.isFinite(time), true, label);
    assert.ok(time >= from && time <= to, `${label}: ${value}`);
  };

  for (const state of states) {
    for (const [key, reply] of Object.entries(state.replies)) {
      if ("wait" in reply || "fail" in reply) continue;
      if (key === "GET /api/projects/1/items") {
        const items = (reply.body as { items: Array<{ text: string; importedAt: string; source: { title: string } }> }).items;
        for (const item of items) {
          checkIso(item.importedAt, `${state.state}: item ${item.text}`);
          assert.doesNotMatch(item.text, /!/, state.state);
          assert.doesNotMatch(item.source.title, /!/, state.state);
        }
        continue;
      }
      if (key.startsWith("POST /api/sample/") && reply.status === 200) continue;
      if (reply.status >= 400) {
        const error = (reply.body as { error: string }).error;
        assert.ok(error.length > 0, state.state);
        assert.doesNotMatch(error, /!/, state.state);
        continue;
      }
      if (state.state === "Broken reply") {
        assert.equal(reply.status, 200, state.state);
        continue;
      }
      const body = reply.body as ProjectPageReply;
      checkIso(body.lastChanged, `${state.state}: last changed`);
      checkIso(body.project.lastChanged, `${state.state}: project last changed`);
      assert.equal(body.lastChanged, body.project.lastChanged);
      assert.doesNotMatch(body.project.name, /!/, state.state);
      for (const entry of body.recent) {
        checkIso(entry.importedAt, `${state.state}: item ${entry.text}`);
        assert.doesNotMatch(entry.text, /!/, state.state);
        assert.doesNotMatch(entry.source.title, /!/, state.state);
      }
      for (const entry of body.due) {
        checkDay(entry.due, `${state.state}: due ${entry.text}`);
        assert.doesNotMatch(entry.text, /!/, state.state);
      }
      for (const job of [...body.jobs.running, ...body.jobs.waiting]) {
        checkIso(job.createdAt, `${state.state}: job ${job.id} created`);
        if (job.startedAt !== null) checkIso(job.startedAt, `${state.state}: job ${job.id} started`);
        if (job.endedAt !== null) checkIso(job.endedAt, `${state.state}: job ${job.id} ended`);
        assert.ok(Number.isSafeInteger(job.spentPence) && job.spentPence >= 0, state.state);
        assert.ok(Number.isSafeInteger(job.budgetPence) && job.budgetPence >= 0, state.state);
        assert.doesNotMatch(job.title, /!/, state.state);
        if (job.lastStep !== null) assert.doesNotMatch(job.lastStep, /!/, state.state);
        if (job.verdict !== null) assert.doesNotMatch(job.verdict, /!/, state.state);
      }
    }
  }
});
