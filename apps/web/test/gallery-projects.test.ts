import test from "node:test";
import assert from "node:assert/strict";
import { states } from "../src/gallery/projects-data.ts";
import { fetchFromGallery } from "../src/gallery/fake-fetch.ts";
import { api } from "../src/api.ts";
import { getPacks } from "../src/packs-api.ts";
import type { FetchLike } from "../src/packs-api.ts";
import {
  PACKS_EMPTY_BODY,
  PACKS_EMPTY_TITLE,
  PACKS_ERROR_TITLE,
  PACKS_LOADING_LABEL,
  PACKS_OFFLINE_BODY,
  PACKS_OFFLINE_TITLE,
  PACKS_OFFLINE_WHY,
  packLines,
  packSheet,
  packsSurface,
} from "../src/packs-model.ts";
import type { PackSummary, PacksSurfaceState } from "../src/packs-model.ts";
import {
  PROJECTS_EMPTY_ACTION,
  PROJECTS_EMPTY_BODY,
  PROJECTS_EMPTY_TITLE,
  PROJECTS_ERROR_TITLE,
  PROJECTS_LOADING_LABEL,
  PROJECTS_OFFLINE_BODY,
  PROJECTS_OFFLINE_TITLE,
  PROJECTS_OFFLINE_WHY,
  PROJECT_DETAIL_LOADING_LABEL,
  projectCountsLine,
  projectDetailSurface,
  projectsSurface,
} from "../src/projects-model.ts";
import type {
  ProjectDetailSurfaceState,
  ProjectItem,
  ProjectSummary,
  ProjectsSurfaceState,
} from "../src/projects-model.ts";

type GalleryState = (typeof states)[number];
type Replies = GalleryState["replies"];
type Reply = Replies[string];

const PROJECT_FIELDS = ["id", "name", "life", "counts", "total", "lastChanged"];
const COUNT_FIELDS = ["fact", "decision", "commitment", "note"];
const ITEM_FIELDS = ["id", "kind", "text", "importedAt", "source"];
const SOURCE_FIELDS = ["title"];
const PACK_FIELDS = ["name", "files", "items", "lastImported"];
const KINDS = ["fact", "decision", "commitment", "note"];

const NOW = new Date("2026-12-26T12:00:00.000Z");
const EXPECTED: Record<string, { projects: string; packs: string; detail?: string }> = {
  Loading: { projects: "loading", packs: "loading" },
  "No projects": { projects: "empty", packs: "empty" },
  "One project": { projects: "one", packs: "empty" },
  "Twelve projects": { projects: "many", packs: "empty" },
  "One project open": { projects: "one", packs: "empty", detail: "many" },
  "No packs": { projects: "many", packs: "empty" },
  "One pack": { projects: "one", packs: "one" },
  "Three packs": { projects: "one", packs: "many" },
  "Project with no items": { projects: "one", packs: "empty", detail: "empty" },
  "Project items loading": { projects: "one", packs: "empty", detail: "loading" },
  "Project items failed": { projects: "one", packs: "empty", detail: "error" },
  "One item": { projects: "one", packs: "empty", detail: "one" },
  "Project open offline": { projects: "offline", packs: "offline", detail: "offline" },
  "Long titles": { projects: "many", packs: "many" },
  "Large counts": { projects: "one", packs: "one" },
  "One broken pack": { projects: "one", packs: "error" },
  Error: { projects: "error", packs: "error" },
  Offline: { projects: "offline", packs: "offline" },
};

function stateNamed(name: string): GalleryState {
  const found = states.find((item) => item.state === name);
  if (!found) throw new Error(`missing projects gallery state: ${name}`);
  return found;
}

function standIn(replies: Replies): FetchLike {
  return (url, init) => fetchFromGallery(replies, url, init);
}

function exactKeys(value: unknown, expected: string[], label: string): void {
  assert.ok(typeof value === "object" && value !== null && !Array.isArray(value), label);
  assert.deepEqual(
    Object.keys(value as Record<string, unknown>).sort(),
    [...expected].sort(),
    label,
  );
}

async function outcome(promise: Promise<unknown>): Promise<string> {
  return Promise.race([
    promise.then(() => "settled", () => "rejected"),
    Promise.resolve("pending"),
  ]);
}

async function readProjects(
  replies: Replies,
): Promise<{ projects: ProjectSummary[] | null; error: string | null }> {
  const original = globalThis.fetch;
  globalThis.fetch = standIn(replies) as typeof fetch;
  try {
    const reply = await api.projects();
    return { projects: reply.projects as unknown as ProjectSummary[], error: null };
  } catch (error) {
    return {
      projects: null,
      error: error instanceof Error && error.message ? error.message : "Unknown error.",
    };
  } finally {
    globalThis.fetch = original;
  }
}

async function readPacks(
  replies: Replies,
): Promise<{ packs: PackSummary[] | null; error: string | null }> {
  try {
    const packs = await getPacks(standIn(replies));
    return { packs, error: null };
  } catch (error) {
    return {
      packs: null,
      error: error instanceof Error && error.message ? error.message : "Unknown error.",
    };
  }
}

async function readDetail(
  replies: Replies,
  id: number,
): Promise<{ project: ProjectSummary | null; items: ProjectItem[] | null; error: string | null }> {
  try {
    const res = await standIn(replies)(`/api/projects/${id}/items`, {
      method: "GET",
      credentials: "same-origin",
    });
    let data: unknown = null;
    try { data = await res.json(); } catch { data = null; }
    if (!res.ok) {
      const reason = data && typeof data === "object" && "error" in data
        && typeof (data as { error?: unknown }).error === "string"
        && (data as { error: string }).error.length > 0
        ? (data as { error: string }).error
        : `The project could not be loaded (${res.status}).`;
      return { project: null, items: null, error: reason };
    }
    if (
      !data || typeof data !== "object" || !("project" in data) || !("items" in data)
      || !Array.isArray((data as { items: unknown }).items)
    ) {
      return { project: null, items: null, error: "The answer from AGNTI could not be read. Try again." };
    }
    const body = data as { project: ProjectSummary; items: ProjectItem[] };
    return { project: body.project, items: body.items, error: null };
  } catch (error) {
    return {
      project: null,
      items: null,
      error: error instanceof Error && error.message ? error.message : "Unknown error.",
    };
  }
}

interface Surface {
  projects: ProjectsSurfaceState;
  packs: PacksSurfaceState;
  detail: ProjectDetailSurfaceState | null;
}

async function surfaceFor(state: GalleryState): Promise<Surface> {
  const replies = state.replies;
  const online = !Object.values(replies).some((reply) => "fail" in reply);
  const projectReply = replies["GET /api/projects"];
  const packsReply = replies["GET /api/packs"];

  let projects: ProjectSummary[] | null = null;
  let projectsError: string | null = null;
  let loadingProjects = false;
  if (projectReply && "wait" in projectReply) {
    loadingProjects = true;
  } else {
    const read = await readProjects(replies);
    projects = read.projects;
    projectsError = read.error;
  }

  let packs: PackSummary[] | null = null;
  let packsError: string | null = null;
  let loadingPacks = false;
  if (packsReply && "wait" in packsReply) {
    loadingPacks = true;
  } else {
    const read = await readPacks(replies);
    packs = read.packs;
    packsError = read.error;
  }

  const now = NOW;
  const projectsState = projectsSurface({
    online,
    loading: loadingProjects,
    error: projectsError,
    projects,
    now,
  });
  const packsState = packsSurface({
    online,
    loading: loadingPacks,
    error: packsError,
    packs,
    now,
  });

  let detail: ProjectDetailSurfaceState | null = null;
  const detailKey = Object.keys(replies).find((key) =>
    /^GET \/api\/projects\/\d+\/items$/.test(key));
  if (detailKey) {
    const match = /^GET \/api\/projects\/(\d+)\/items$/.exec(detailKey);
    if (!match) throw new Error(`bad detail key: ${detailKey}`);
    const id = Number(match[1]);
    const reply = replies[detailKey];
    if (!reply) throw new Error(`missing detail reply: ${detailKey}`);
    if ("wait" in reply) {
      detail = projectDetailSurface({
        online,
        loading: true,
        error: null,
        project: projects?.[0] ?? null,
        items: null,
        now,
      });
    } else if ("fail" in reply) {
      detail = projectDetailSurface({
        online: false,
        loading: false,
        error: null,
        project: projects?.[0] ?? null,
        items: null,
        now,
      });
    } else if (reply.status >= 400) {
      const body = reply.body as { error: string };
      detail = projectDetailSurface({
        online,
        loading: false,
        error: body.error,
        project: projects?.[0] ?? null,
        items: null,
        now,
      });
    } else {
      const read = await readDetail(replies, id);
      detail = projectDetailSurface({
        online,
        loading: false,
        error: read.error,
        project: read.project,
        items: read.items,
        now,
      });
    }
  }

  return { projects: projectsState, packs: packsState, detail };
}

test("the projects gallery lists the named states with plain notes and reply keys", () => {
  assert.equal(states.every((state) => state.surface === "Projects"), true);
  assert.deepEqual(states.map((state) => state.state), Object.keys(EXPECTED));
  for (const state of states) {
    assert.equal(typeof state.note, "string", state.state);
    assert.ok(state.note && state.note.length > 0, state.state);
    assert.match(state.note, /^[A-Z].*\.$/, state.state);
    assert.doesNotMatch(state.note, /!/, state.state);
    const keys = Object.keys(state.replies);
    assert.ok(keys.includes("GET /api/projects"), state.state);
    assert.ok(keys.includes("GET /api/packs"), state.state);
    for (const key of keys) {
      assert.match(key, /^GET \/api\/(projects(\/\d+\/items)?|packs)$/, state.state);
    }
  }
});

test("the loading state keeps both readers waiting and the models loading", async () => {
  const state = stateNamed("Loading");
  for (const reply of Object.values(state.replies)) {
    assert.equal("wait" in reply, true, state.state);
  }
  assert.equal(
    await outcome(fetchFromGallery(state.replies, "/api/projects", { method: "GET" })),
    "pending",
  );
  assert.equal(await outcome(getPacks(standIn(state.replies))), "pending");

  const surface = await surfaceFor(state);
  assert.equal(surface.projects.kind, "loading");
  if (surface.projects.kind !== "loading") throw new Error("expected loading");
  assert.equal(surface.projects.label, PROJECTS_LOADING_LABEL);
  assert.equal(surface.packs.kind, "loading");
  if (surface.packs.kind !== "loading") throw new Error("expected loading");
  assert.equal(surface.packs.label, PACKS_LOADING_LABEL);
});

test("no projects reads empty lists and reaches the empty projects and packs states", async () => {
  const state = stateNamed("No projects");
  const projects = await readProjects(state.replies);
  const packs = await readPacks(state.replies);
  assert.equal(projects.error, null);
  assert.equal(packs.error, null);
  assert.deepEqual(projects.projects, []);
  assert.deepEqual(packs.packs, []);

  const surface = await surfaceFor(state);
  assert.equal(surface.projects.kind, "empty");
  if (surface.projects.kind !== "empty") throw new Error("expected empty");
  assert.equal(surface.projects.title, PROJECTS_EMPTY_TITLE);
  assert.equal(surface.projects.body, PROJECTS_EMPTY_BODY);
  assert.equal(surface.projects.action, PROJECTS_EMPTY_ACTION);
  assert.equal(surface.packs.kind, "empty");
  if (surface.packs.kind !== "empty") throw new Error("expected empty");
  assert.equal(surface.packs.title, PACKS_EMPTY_TITLE);
  assert.equal(surface.packs.body, PACKS_EMPTY_BODY);
});

test("one project reads its counts and reaches the one project state", async () => {
  const state = stateNamed("One project");
  const read = await readProjects(state.replies);
  assert.equal(read.error, null);
  assert.equal(read.projects?.length, 1);
  const only = read.projects?.[0];
  if (!only) throw new Error("expected one project");
  assert.equal(only.name, "Kitchen refit");
  assert.equal(only.life, "work");
  assert.equal(only.total, 8);
  assert.deepEqual(only.counts, { fact: 3, decision: 2, commitment: 2, note: 1 });

  const surface = await surfaceFor(state);
  assert.equal(surface.projects.kind, "one");
  if (surface.projects.kind !== "one") throw new Error("expected one");
  assert.equal(surface.projects.lines.length, 1);
  assert.equal(surface.projects.lines[0]?.title, "Kitchen refit");
  assert.match(surface.projects.lines[0]?.line ?? "", /^8 items · last changed (today|yesterday|the \d+|\d+th \w+|\d+ \w+ \d{4})$/);
  assert.equal(surface.projects.groups.length, 1);
  assert.equal(surface.projects.groups[0]?.title, "Work");
  assert.equal(surface.projects.groups[0]?.count, 1);
});

test("twelve projects read varied counts across both parts of life and reach the many state", async () => {
  const state = stateNamed("Twelve projects");
  const read = await readProjects(state.replies);
  assert.equal(read.error, null);
  assert.equal(read.projects?.length, 12);
  const projects = read.projects ?? [];
  assert.equal(projects.some((project) => project.life === "work"), true);
  assert.equal(projects.some((project) => project.life === "personal"), true);
  const totals = new Set(projects.map((project) => project.total));
  assert.ok(totals.size >= 6);
  for (const project of projects) {
    const sum = project.counts.fact + project.counts.decision
      + project.counts.commitment + project.counts.note;
    assert.equal(project.total, sum, project.name);
    assert.ok(project.name.length > 0);
  }

  const surface = await surfaceFor(state);
  assert.equal(surface.projects.kind, "many");
  if (surface.projects.kind !== "many") throw new Error("expected many");
  assert.equal(surface.projects.projects.length, 12);
  assert.equal(surface.projects.lines.length, 12);
  assert.match(surface.projects.lines[0]?.line ?? "", /^8 items · last changed /);
  assert.match(surface.projects.lines[6]?.line ?? "", /^14 items · last changed /);
  assert.deepEqual(surface.projects.groups.map((group) => [group.title, group.count]), [
    ["Work", 7],
    ["Personal", 5],
  ]);
});

test("one project open reads thirty items of every kind and reaches the many detail state", async () => {
  const state = stateNamed("One project open");
  const detailKey = "GET /api/projects/1/items";
  assert.equal(Object.hasOwn(state.replies, detailKey), true);
  const read = await readDetail(state.replies, 1);
  assert.equal(read.error, null);
  assert.ok(read.project !== null);
  assert.ok(read.items !== null);
  const items = read.items ?? [];
  assert.equal(items.length, 30);
  assert.equal(new Set(items.map((entry) => entry.id)).size, 30);
  const kinds = [...new Set(items.map((entry) => entry.kind))].sort();
  assert.deepEqual(kinds, [...KINDS].sort());
  for (const kind of KINDS) {
    assert.equal(
      items.filter((entry) => entry.kind === kind).length,
      read.project?.counts[kind as keyof ProjectSummary["counts"]],
      kind,
    );
  }
  assert.equal(read.project?.total, 30);
  assert.equal(projectCountsLine(read.project!), "30 items: 8 facts, 7 decisions, 8 promises, 7 notes");

  const surface = await surfaceFor(state);
  assert.equal(surface.projects.kind, "one");
  assert.equal(surface.detail?.kind, "many");
  if (!surface.detail || surface.detail.kind !== "many") throw new Error("expected many detail");
  assert.equal(surface.detail.items.length, 30);
  assert.equal(surface.detail.countsLine, "30 items: 8 facts, 7 decisions, 8 promises, 7 notes");
  assert.equal(surface.detail.items[0]?.text, "Clear the old units out of the kitchen.");
  assert.equal(surface.detail.items[0]?.kindWords, "Promise");
  assert.ok(surface.detail.items[0]?.dateWords.length);

  const loadingDetail = projectDetailSurface({
    online: true,
    loading: true,
    error: null,
    project: read.project,
    items: null,
    now: NOW,
  });
  assert.equal(loadingDetail.kind, "loading");
  if (loadingDetail.kind !== "loading") throw new Error("expected loading detail");
  assert.equal(loadingDetail.label, PROJECT_DETAIL_LOADING_LABEL);
});

test("no packs reaches the packs empty state while the project list stays loaded", async () => {
  const state = stateNamed("No packs");
  const read = await readPacks(state.replies);
  assert.equal(read.error, null);
  assert.deepEqual(read.packs, []);

  const surface = await surfaceFor(state);
  assert.equal(surface.projects.kind, "many");
  if (surface.projects.kind !== "many") throw new Error("expected many projects");
  assert.equal(surface.projects.projects.length, 2);
  assert.equal(surface.packs.kind, "empty");
  if (surface.packs.kind !== "empty") throw new Error("expected empty packs");
  assert.equal(surface.packs.title, PACKS_EMPTY_TITLE);
  assert.equal(surface.packs.body, PACKS_EMPTY_BODY);
});

test("three packs read in name order and reach the packs list and sheet words", async () => {
  const state = stateNamed("Three packs");
  const read = await readPacks(state.replies);
  assert.equal(read.error, null);
  assert.equal(read.packs?.length, 3);
  const packs = read.packs ?? [];
  const lines = packLines(packs, NOW);
  assert.deepEqual(lines.map((line) => line.title), ["Building quotes", "Family week", "Home repairs"]);
  assert.match(lines[0]?.line ?? "", /^14 items from 3 files · last loaded /);
  assert.match(lines[1]?.line ?? "", /^22 items from 4 files · last loaded /);
  assert.match(lines[2]?.line ?? "", /^8 items from 2 files · last loaded /);

  const sheet = packSheet(packs[0]!, NOW);
  assert.equal(sheet.title, "Building quotes");
  assert.equal(sheet.files, "3 files");
  assert.equal(sheet.notes, "14 notes");
  assert.ok(sheet.loaded.length > 0);
  assert.match(sheet.use, /Chat/);

  const surface = await surfaceFor(state);
  assert.equal(surface.packs.kind, "many");
  if (surface.packs.kind !== "many") throw new Error("expected many packs");
  assert.equal(surface.packs.packs.length, 3);
  assert.deepEqual(surface.packs.lines.map((line) => line.title), [
    "Building quotes",
    "Family week",
    "Home repairs",
  ]);
});

test("one broken pack is refused by the packs reader and reaches the packs error state", async () => {
  const state = stateNamed("One broken pack");
  const reply = state.replies["GET /api/packs"];
  if (!reply || "wait" in reply || "fail" in reply) throw new Error("expected a status reply");
  assert.equal(reply.status, 200);
  const packs = (reply.body as { packs: Array<Record<string, unknown>> }).packs;
  assert.equal(packs.length, 3);
  const broken = packs.filter((pack) =>
    !(typeof pack.files === "number" && Number.isSafeInteger(pack.files) && pack.files >= 0));
  assert.equal(broken.length, 1);
  assert.equal(broken[0]?.files, -1);

  const read = await readPacks(state.replies);
  assert.equal(read.packs, null);
  assert.equal(read.error, "The answer from AGNTI could not be read. Try again.");

  const surface = await surfaceFor(state);
  assert.equal(surface.projects.kind, "one");
  assert.equal(surface.packs.kind, "error");
  if (surface.packs.kind !== "error") throw new Error("expected packs error");
  assert.equal(surface.packs.title, PACKS_ERROR_TITLE);
  assert.equal(surface.packs.reason, "The answer from AGNTI could not be read. Try again.");
});

test("the error replies are refused by both readers and reach the error states", async () => {
  const state = stateNamed("Error");
  for (const reply of Object.values(state.replies)) {
    assert.equal("status" in reply, true, state.state);
    if (!("status" in reply)) throw new Error("expected a status reply");
    assert.ok(reply.status >= 400);
    exactKeys(reply.body, ["error"], state.state);
  }
  const projects = await readProjects(state.replies);
  const packs = await readPacks(state.replies);
  assert.equal(projects.projects, null);
  assert.equal(packs.packs, null);
  assert.equal(projects.error, "The projects could not be loaded.");
  assert.equal(packs.error, "The packs could not be loaded.");

  const surface = await surfaceFor(state);
  assert.equal(surface.projects.kind, "error");
  if (surface.projects.kind !== "error") throw new Error("expected error");
  assert.equal(surface.projects.title, PROJECTS_ERROR_TITLE);
  assert.equal(surface.projects.reason, "The projects could not be loaded.");
  assert.equal(surface.packs.kind, "error");
  if (surface.packs.kind !== "error") throw new Error("expected error");
  assert.equal(surface.packs.title, PACKS_ERROR_TITLE);
  assert.equal(surface.packs.reason, "The packs could not be loaded.");
});

test("the offline replies fail and reach the offline states", async () => {
  const state = stateNamed("Offline");
  for (const reply of Object.values(state.replies)) {
    assert.equal("fail" in reply, true, state.state);
  }
  const projects = await readProjects(state.replies);
  const packs = await readPacks(state.replies);
  assert.equal(projects.projects, null);
  assert.equal(packs.packs, null);
  assert.ok(projects.error && projects.error.length > 0);
  assert.ok(packs.error && packs.error.length > 0);

  const surface = await surfaceFor(state);
  assert.equal(surface.projects.kind, "offline");
  if (surface.projects.kind !== "offline") throw new Error("expected offline");
  assert.equal(surface.projects.title, PROJECTS_OFFLINE_TITLE);
  assert.equal(surface.projects.body, PROJECTS_OFFLINE_BODY);
  assert.equal(surface.projects.why, PROJECTS_OFFLINE_WHY);
  assert.equal(surface.packs.kind, "offline");
  if (surface.packs.kind !== "offline") throw new Error("expected offline");
  assert.equal(surface.packs.title, PACKS_OFFLINE_TITLE);
  assert.equal(surface.packs.body, PACKS_OFFLINE_BODY);
  assert.equal(surface.packs.why, PACKS_OFFLINE_WHY);
});

test("every reply holds only fields its reader knows and every field it needs", () => {
  for (const state of states) {
    for (const [key, reply] of Object.entries(state.replies)) {
      const label = `${state.state}: ${key}`;
      if ("wait" in reply || "fail" in reply) continue;
      assert.equal(typeof reply.status, "number", label);
      if (reply.status >= 400) {
        exactKeys(reply.body, ["error"], label);
        const reason = (reply.body as { error: unknown }).error;
        assert.equal(typeof reason, "string", label);
        assert.ok(typeof reason === "string" && reason.length > 0, label);
        assert.doesNotMatch(String(reason), /!/, label);
        continue;
      }
      assert.equal(reply.status, 200, label);
      if (key === "GET /api/projects") {
        exactKeys(reply.body, ["projects"], label);
        const projects = (reply.body as { projects: unknown }).projects;
        assert.ok(Array.isArray(projects), label);
        for (const value of projects) {
          exactKeys(value, PROJECT_FIELDS, label);
          const project = value as Record<string, unknown>;
          assert.equal(typeof project.id, "number", label);
          assert.equal(typeof project.name, "string", label);
          assert.ok((project.name as string).length > 0, label);
          assert.ok(project.life === "work" || project.life === "personal", label);
          assert.equal(typeof project.total, "number", label);
          assert.equal(typeof project.lastChanged, "string", label);
          assert.ok(Number.isFinite(Date.parse(project.lastChanged as string)), label);
          exactKeys(project.counts, COUNT_FIELDS, label);
          const counts = project.counts as Record<string, unknown>;
          for (const field of COUNT_FIELDS) {
            assert.equal(typeof counts[field], "number", `${label} ${field}`);
            assert.ok(Number.isSafeInteger(counts[field]) && (counts[field] as number) >= 0, label);
          }
        }
      } else if (key === "GET /api/packs") {
        exactKeys(reply.body, ["packs"], label);
        const packs = (reply.body as { packs: unknown }).packs;
        assert.ok(Array.isArray(packs), label);
        let badFiles = 0;
        for (const value of packs) {
          exactKeys(value, PACK_FIELDS, label);
          const pack = value as Record<string, unknown>;
          assert.equal(typeof pack.name, "string", label);
          assert.ok((pack.name as string).length > 0, label);
          assert.equal(typeof pack.items, "number", label);
          assert.ok(Number.isSafeInteger(pack.items) && (pack.items as number) >= 0, label);
          assert.equal(typeof pack.lastImported, "string", label);
          assert.ok(Number.isFinite(Date.parse(pack.lastImported as string)), label);
          assert.equal(typeof pack.files, "number", label);
          if (!(Number.isSafeInteger(pack.files) && (pack.files as number) >= 0)) badFiles += 1;
        }
        assert.equal(badFiles, state.state === "One broken pack" ? 1 : 0, label);
      } else if (/^GET \/api\/projects\/\d+\/items$/.test(key)) {
        exactKeys(reply.body, ["project", "items"], label);
        const body = reply.body as { project: unknown; items: unknown };
        exactKeys(body.project, PROJECT_FIELDS, label);
        const project = body.project as Record<string, unknown>;
        assert.ok(project.life === "work" || project.life === "personal", label);
        exactKeys(project.counts, COUNT_FIELDS, label);
        assert.ok(Array.isArray(body.items), label);
        for (const value of body.items) {
          exactKeys(value, ITEM_FIELDS, label);
          const item = value as Record<string, unknown>;
          assert.equal(typeof item.id, "number", label);
          assert.ok(typeof item.kind === "string" && KINDS.includes(item.kind), label);
          assert.equal(typeof item.text, "string", label);
          assert.ok((item.text as string).length > 0, label);
          assert.equal(typeof item.importedAt, "string", label);
          assert.ok(Number.isFinite(Date.parse(item.importedAt as string)), label);
          exactKeys(item.source, SOURCE_FIELDS, label);
          const source = item.source as Record<string, unknown>;
          assert.equal(typeof source.title, "string", label);
          assert.ok((source.title as string).length > 0, label);
        }
      } else {
        assert.fail(`unexpected reply key: ${key}`);
      }
    }
  }
});

test("the long titles state wraps long project and pack names while one item has a single item", async () => {
  const long = stateNamed("Long titles");
  const projects = await readProjects(long.replies);
  const packs = await readPacks(long.replies);
  assert.equal(projects.projects?.length, 2);
  assert.ok((projects.projects ?? []).every((project) => project.name.length > 60));
  assert.equal(packs.packs?.length, 2);
  assert.ok((packs.packs ?? []).every((pack) => pack.name.length > 60));
  const longSurface = await surfaceFor(long);
  assert.equal(longSurface.projects.kind, "many");
  assert.equal(longSurface.projects.lines.some((line) => line.title.length > 60), true);
  assert.equal(longSurface.packs.lines.some((line) => line.title.length > 60), true);

  const single = stateNamed("One item");
  const read = await readDetail(single.replies, 13);
  assert.equal(read.project?.total, 1);
  assert.equal(read.items?.length, 1);
  const surface = await surfaceFor(single);
  assert.equal(surface.detail?.kind, "one");
  if (!surface.detail || surface.detail.kind !== "one") throw new Error("expected one detail");
  assert.equal(surface.detail.items.length, 1);
  assert.match(surface.detail.items[0]?.dateLine ?? "", /^Added /);
});

test("every state passes through the readers and models to the state it is named for", async () => {
  for (const state of states) {
    const expected = EXPECTED[state.state];
    assert.ok(expected, state.state);
    const surface = await surfaceFor(state);
    assert.equal(surface.projects.kind, expected.projects, state.state);
    assert.equal(surface.packs.kind, expected.packs, state.state);
    if (expected.detail) {
      assert.ok(surface.detail, state.state);
      assert.equal(surface.detail.kind, expected.detail, state.state);
    } else {
      assert.equal(surface.detail, null, state.state);
    }
  }
});

// Signed out, nothing found and something waiting for a yes cannot happen here: signing out leaves for the Sign in surface, the project list has no search and there are no approvals.
test("the gallery covers every kind of state, one lead, unique names and a different picture for every state", () => {
  const names = states.map((state) => state.state);
  assert.equal(new Set(names).size, names.length);

  const leads = states.filter((state) => state.lead === true);
  assert.equal(leads.length, 1);
  assert.equal(leads[0]?.state, "Twelve projects");

  const projectsKinds = new Set(Object.values(EXPECTED).map((entry) => entry.projects));
  assert.deepEqual([...projectsKinds].sort(), ["empty", "error", "loading", "many", "offline", "one"]);
  const packsKinds = new Set(Object.values(EXPECTED).map((entry) => entry.packs));
  assert.deepEqual([...packsKinds].sort(), ["empty", "error", "loading", "many", "offline", "one"]);
  const detailKinds = new Set(Object.values(EXPECTED).flatMap((entry) =>
    entry.detail === undefined ? [] : [entry.detail]));
  assert.deepEqual([...detailKinds].sort(), ["empty", "error", "loading", "many", "offline", "one"]);

  assert.ok(names.includes("Long titles"));
  assert.ok(names.includes("Large counts"));

  for (const state of states) {
    const keys = Object.keys(state.replies).sort();
    assert.ok(keys.includes("GET /api/projects"), state.state);
    assert.ok(keys.includes("GET /api/packs"), state.state);
    const detailKeys = keys.filter((key) => key.endsWith("/items"));
    assert.ok(detailKeys.length <= 1, state.state);
    const expected = EXPECTED[state.state];
    assert.ok(expected, state.state);
    assert.equal(detailKeys.length > 0, expected.detail !== undefined, state.state);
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
  for (const state of states) {
    for (const [key, reply] of Object.entries(state.replies)) {
      if ("wait" in reply || "fail" in reply || reply.status >= 400) continue;
      const body = reply.body as Record<string, unknown>;
      if (key === "GET /api/packs") {
        const packs = body.packs as PackSummary[];
        for (const pack of packs) {
          assert.match(pack.lastImported, iso, `${state.state}: ${pack.name}`);
          const time = Date.parse(pack.lastImported);
          assert.equal(Number.isFinite(time), true, state.state);
          assert.ok(time >= from && time <= to, `${state.state}: ${pack.name}`);
          assert.doesNotMatch(pack.name, /!/, state.state);
        }
      } else if (key === "GET /api/projects") {
        const projects = body.projects as ProjectSummary[];
        for (const project of projects) {
          assert.match(project.lastChanged as string, iso, `${state.state}: ${project.name}`);
          const time = Date.parse(project.lastChanged as string);
          assert.equal(Number.isFinite(time), true, state.state);
          assert.ok(time >= from && time <= to, `${state.state}: ${project.name}`);
          assert.doesNotMatch(project.name, /!/, state.state);
        }
      } else {
        const items = body.items as ProjectItem[];
        for (const item of items) {
          assert.match(item.importedAt, iso, state.state);
          const time = Date.parse(item.importedAt);
          assert.equal(Number.isFinite(time), true, state.state);
          assert.ok(time >= from && time <= to, `${state.state}: ${item.text}`);
          assert.doesNotMatch(item.text, /!/, state.state);
          assert.doesNotMatch(item.source.title, /!/, state.state);
        }
      }
    }
  }
});
