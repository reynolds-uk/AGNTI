import test from "node:test";
import assert from "node:assert/strict";
import { states } from "../src/gallery/project-page-data.ts";
import {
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
  projectPageSurface,
} from "../src/project-page-model.ts";
import type { ProjectPageReply, ProjectPageSurfaceState } from "../src/project-page-model.ts";

type GalleryState = (typeof states)[number];

function stateNamed(name: string): GalleryState {
  const found = states.find((state) => state.state === name);
  if (!found) throw new Error(`missing project gallery state: ${name}`);
  return found;
}

function surfaceFor(state: GalleryState): ProjectPageSurfaceState {
  const key = "GET /api/projects/1";
  const reply = state.replies[key];
  if (!reply) throw new Error(`missing project reply for ${state.state}`);
  const online = !Object.values(state.replies).some((entry) => "fail" in entry);
  const now = new Date();
  if (!online) {
    return projectPageSurface({ online: false, loading: false, error: null, reply: null, now });
  }
  if ("wait" in reply) {
    return projectPageSurface({ online: true, loading: true, error: null, reply: null, now });
  }
  if ("fail" in reply) {
    return projectPageSurface({ online: false, loading: false, error: null, reply: null, now });
  }
  if (reply.status >= 400) {
    const body = reply.body as { error: string };
    return projectPageSurface({ online: true, loading: false, error: body.error, reply: null, now });
  }
  return projectPageSurface({ online: true, loading: false, error: null, reply: reply.body, now });
}

test("the project gallery lists loading, new and empty, busy, error and offline with plain notes", () => {
  assert.deepEqual(states.map((state) => state.surface), Array(5).fill("Project"));
  assert.deepEqual(states.map((state) => state.state), [
    "Loading",
    "New and empty",
    "Busy",
    "Error",
    "Offline",
  ]);
  for (const state of states) {
    assert.equal(typeof state.note, "string", state.state);
    assert.ok(state.note && state.note.length > 0, state.state);
    assert.match(state.note, /^[A-Z].*\.$/, state.state);
    assert.doesNotMatch(state.note, /!/, state.state);
    assert.ok(state.replies["GET /api/projects/1"], state.state);
    for (const key of Object.keys(state.replies)) {
      assert.match(key, /^GET \/api\/projects\/1(?:\/items)?$/, state.state);
    }
  }
});

test("every project gallery state reaches the state it is named for", () => {
  const expected: Record<string, string> = {
    Loading: "loading",
    "New and empty": "empty",
    Busy: "many",
    Error: "error",
    Offline: "offline",
  };
  for (const state of states) {
    const surface = surfaceFor(state);
    assert.equal(surface.kind, expected[state.state], state.state);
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

  const error = surfaceFor(stateNamed("Error"));
  assert.equal(error.kind, "error");
  if (error.kind === "error") assert.equal(error.reason, "The project could not be loaded.");

  const offline = surfaceFor(stateNamed("Offline"));
  assert.equal(offline.kind, "offline");
  if (offline.kind === "offline") {
    assert.equal(offline.body, PROJECT_PAGE_OFFLINE_BODY);
    assert.equal(offline.why, PROJECT_PAGE_OFFLINE_WHY);
  }
});

test("the busy state shows Due, Recent and Jobs with true counts and Show all", () => {
  const busy = stateNamed("Busy");
  const reply = busy.replies["GET /api/projects/1"];
  if (!reply || "wait" in reply || "fail" in reply) throw new Error("expected busy reply");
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

  const groups = projectPageGroups(body, new Date());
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
  assert.equal(jobs.lines[0]?.line, "Needs you · Build");
});

test("every made-up project date is relative to today and every reply is well formed", () => {
  const today = Date.now();
  const within = 60 * 24 * 60 * 60 * 1000;
  for (const state of states) {
    for (const [key, reply] of Object.entries(state.replies)) {
      if ("wait" in reply || "fail" in reply) continue;
      if (key === "GET /api/projects/1/items") {
        const items = (reply.body as { items: Array<{ text: string; importedAt: string }> }).items;
        for (const item of items) {
          assert.ok(Math.abs(today - Date.parse(item.importedAt)) < within, state.state);
          assert.doesNotMatch(item.text, /!/, state.state);
        }
        continue;
      }
      if (reply.status >= 400) {
        const error = (reply.body as { error: string }).error;
        assert.ok(error.length > 0, state.state);
        assert.doesNotMatch(error, /!/, state.state);
        continue;
      }
      const body = reply.body as ProjectPageReply;
      assert.ok(Math.abs(today - Date.parse(body.project.lastChanged)) < within, state.state);
      assert.equal(body.lastChanged, body.project.lastChanged);
      assert.doesNotMatch(body.project.name, /!/, state.state);
      for (const entry of body.recent) {
        assert.ok(Math.abs(today - Date.parse(entry.importedAt)) < within, state.state);
        assert.doesNotMatch(entry.text, /!/, state.state);
      }
      for (const entry of body.due) {
        assert.match(entry.due, /^\d{4}-\d{2}-\d{2}$/, state.state);
        assert.doesNotMatch(entry.text, /!/, state.state);
      }
      for (const job of [...body.jobs.running, ...body.jobs.waiting]) {
        assert.doesNotMatch(job.title, /!/, state.state);
      }
    }
  }
});
