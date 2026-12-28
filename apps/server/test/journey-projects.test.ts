import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { startServer } from "../src/index.ts";
import { runPackCli } from "../src/packs/cli.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const SAMPLE_PACK = join(ROOT, "packs/sample");

function tmp(label: string) {
  const root = mkdtempSync(join(tmpdir(), `agnti-journey-projects-${label}-`));
  return {
    root,
    data: join(root, "data"),
    done: () => rmSync(root, { recursive: true, force: true }),
  };
}

async function signIn(url: string, data: string): Promise<string> {
  const code = readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();
  const response = await fetch(`${url}/api/session`, {
    method: "POST",
    headers: H,
    body: JSON.stringify({ code }),
  });
  assert.equal(response.status, 200);
  return (response.headers.get("set-cookie") ?? "").split(";")[0];
}

type Item = {
  id: number;
  projectId: number | null;
  kind: string;
  text: string;
  origin: string;
  passage: string | null;
  importedAt: string;
  supersededBy: number | null;
  source: { id: number; kind: string; title: string; locator: string | null };
};

type Project = {
  id: number;
  name: string;
  life: string;
  counts: { fact: number; decision: number; commitment: number; note: number };
  total: number;
};

const ZERO = { fact: 0, decision: 0, commitment: 0, note: 0 };

test("projects journey: counts, items newest first with sources, project search, pack sources and supersede keep the project", async () => {
  const dir = tmp("main");
  let tick = Date.parse("2026-12-20T09:00:00.000Z");
  const now = () => new Date((tick += 60_000)).toISOString();
  const s = await startServer({ dataDir: dir.data, port: 0, now });
  try {
    const cookie = await signIn(s.url, dir.data);
    const call = async <T>(path: string, init: RequestInit = {}): Promise<{ status: number; body: T }> => {
      const res = await fetch(`${s.url}${path}`, {
        ...init,
        headers: { ...H, Origin: s.url, cookie },
      });
      return { status: res.status, body: (await res.json()) as T };
    };

    const addProject = (name: string, life: "work" | "personal") =>
      call<{ id: number }>("/api/projects", {
        method: "POST",
        body: JSON.stringify({ name, life }),
      });

    // Three projects; the first strips spaces around its name.
    const garden = await addProject("  Garden room  ", "personal");
    assert.equal(garden.status, 201);
    const website = await addProject("Website", "work");
    assert.equal(website.status, 201);
    const empty = await addProject("Empty shelf", "work");
    assert.equal(empty.status, 201);

    const listedEmpty = await call<{ projects: Project[] }>("/api/projects");
    assert.equal(listedEmpty.status, 200);
    assert.deepEqual(listedEmpty.body.projects, [
      { id: empty.body.id, name: "Empty shelf", life: "work", counts: ZERO, total: 0 },
      { id: garden.body.id, name: "Garden room", life: "personal", counts: ZERO, total: 0 },
      { id: website.body.id, name: "Website", life: "work", counts: ZERO, total: 0 },
    ]);

    const save = async (kind: string, text: string, projectId?: number): Promise<Item> => {
      const body = projectId === undefined ? { kind, text } : { kind, text, projectId };
      const res = await call<{ item: Item }>("/api/records", {
        method: "POST",
        body: JSON.stringify(body),
      });
      assert.equal(res.status, 201, `${kind}: ${text}`);
      assert.equal(res.body.item.kind, kind);
      assert.equal(res.body.item.text, text);
      assert.equal(res.body.item.projectId, projectId ?? null);
      return res.body.item;
    };

    const gardenSaved = {
      fact: await save("fact", "The garden room floor is oak.", garden.body.id),
      decision: await save("decision", "Use cedar cladding on the garden room.", garden.body.id),
      commitment: await save("commitment", "Order the garden room glazing by Friday.", garden.body.id),
      note: await save("note", "The garden room faces south.", garden.body.id),
    };
    const websiteSaved = {
      fact: await save("fact", "The website runs on a small static server.", website.body.id),
      decision: await save("decision", "Use cladding colours in the website header.", website.body.id),
      commitment: await save("commitment", "Publish the website by Monday.", website.body.id),
      note: await save("note", "The website has a leaf logo.", website.body.id),
    };
    const loose = {
      note: await save("note", "A loose note with no project."),
      fact: await save("fact", "A loose fact with no project."),
    };
    assert.ok(loose.note.projectId === null && loose.fact.projectId === null);

    const listed = await call<{ projects: Project[] }>("/api/projects");
    assert.equal(listed.status, 200);
    const byId = new Map(listed.body.projects.map((project) => [project.id, project]));
    assert.deepEqual(byId.get(garden.body.id), {
      id: garden.body.id,
      name: "Garden room",
      life: "personal",
      counts: { fact: 1, decision: 1, commitment: 1, note: 1 },
      total: 4,
    });
    assert.deepEqual(byId.get(website.body.id), {
      id: website.body.id,
      name: "Website",
      life: "work",
      counts: { fact: 1, decision: 1, commitment: 1, note: 1 },
      total: 4,
    });
    assert.deepEqual(byId.get(empty.body.id), {
      id: empty.body.id,
      name: "Empty shelf",
      life: "work",
      counts: ZERO,
      total: 0,
    });
    // Items with no project do not add to any project's counts.
    assert.equal(listed.body.projects.reduce((sum, project) => sum + project.total, 0), 8);

    const readGarden = await call<{ project: Project; items: Item[] }>(
      `/api/projects/${garden.body.id}/items`,
    );
    assert.equal(readGarden.status, 200);
    assert.equal(readGarden.body.project.id, garden.body.id);
    assert.deepEqual(
      readGarden.body.items.map((item) => item.id),
      [
        gardenSaved.note.id,
        gardenSaved.commitment.id,
        gardenSaved.decision.id,
        gardenSaved.fact.id,
      ],
      "one project's items come newest first",
    );
    for (const item of readGarden.body.items) {
      assert.equal(item.projectId, garden.body.id);
      assert.equal(item.source.kind, "conversation");
      assert.equal(item.source.title, "Said in AGNTI");
    }
    const readGardenOne = await call<{
      project: Project & { lastChanged: string };
      due: { id: number; text: string; due: string }[];
      recent: Item[];
      jobs: { running: Item[]; waiting: Item[] };
      lastChanged: string;
    }>(`/api/projects/${garden.body.id}`);
    assert.equal(readGardenOne.status, 200);
    assert.equal(readGardenOne.body.project.id, garden.body.id);
    assert.equal(readGardenOne.body.project.name, "Garden room");
    assert.equal(readGardenOne.body.project.lastChanged, gardenSaved.note.importedAt);
    assert.equal(readGardenOne.body.lastChanged, gardenSaved.note.importedAt);
    assert.deepEqual(readGardenOne.body.recent, readGarden.body.items);
    assert.deepEqual(
      readGardenOne.body.due.map((entry) => entry.id),
      [gardenSaved.commitment.id],
      "the project's promise with a due day is listed",
    );
    assert.deepEqual(readGardenOne.body.jobs, { running: [], waiting: [] });

    const searchAll = await call<{ hits: { item: Item; match: string }[] }>(
      "/api/search?q=cladding",
    );
    assert.equal(searchAll.status, 200);
    assert.deepEqual(
      searchAll.body.hits.map((hit) => hit.item.id).sort((a, b) => a - b),
      [gardenSaved.decision.id, websiteSaved.decision.id].sort((a, b) => a - b),
    );
    const searchGarden = await call<{ hits: { item: Item; match: string }[] }>(
      `/api/search?q=cladding&project=${garden.body.id}`,
    );
    assert.equal(searchGarden.status, 200);
    assert.deepEqual(searchGarden.body.hits.map((hit) => hit.item.id), [gardenSaved.decision.id]);
    assert.equal(
      searchGarden.body.hits[0].item.source.title,
      "Said in AGNTI",
    );
    const searchWebsite = await call<{ hits: { item: Item; match: string }[] }>(
      `/api/search?q=cladding&project=${website.body.id}`,
    );
    assert.equal(searchWebsite.status, 200);
    assert.deepEqual(searchWebsite.body.hits.map((hit) => hit.item.id), [websiteSaved.decision.id]);
    const searchEmpty = await call<{ hits: { item: Item; match: string }[] }>(
      `/api/search?q=cladding&project=${empty.body.id}`,
    );
    assert.equal(searchEmpty.status, 200);
    assert.deepEqual(searchEmpty.body.hits, []);

    // Superseding without giving a project keeps the replacement in the old item's project.
    const oldDecision = gardenSaved.decision;
    const replacement = s.store.supersede(oldDecision.id, {
      kind: "decision",
      text: "Use larch cladding on the garden room.",
      origin: "said",
      sourceId: oldDecision.source.id,
    });
    assert.equal(replacement.projectId, garden.body.id);
    assert.equal(s.store.get(oldDecision.id)?.supersededBy, replacement.id);

    const afterSupersede = await call<{ project: Project; items: Item[] }>(
      `/api/projects/${garden.body.id}/items`,
    );
    assert.equal(afterSupersede.status, 200);
    assert.equal(afterSupersede.body.project.total, 4);
    assert.deepEqual(afterSupersede.body.project.counts, {
      fact: 1,
      decision: 1,
      commitment: 1,
      note: 1,
    });
    assert.equal(afterSupersede.body.items[0].id, replacement.id);
    assert.equal(afterSupersede.body.items[0].projectId, garden.body.id);
    assert.equal(
      afterSupersede.body.items.some((item) => item.id === oldDecision.id),
      false,
      "a superseded item is left out of the project's current items",
    );
    const searchReplacement = await call<{ hits: { item: Item; match: string }[] }>(
      `/api/search?q=larch&project=${garden.body.id}`,
    );
    assert.equal(searchReplacement.status, 200);
    assert.deepEqual(searchReplacement.body.hits.map((hit) => hit.item.id), [replacement.id]);

    // Load the sample pack: it joins the existing Garden room project, with each file as a source.
    const packFolder = join(dir.root, "sample-pack");
    cpSync(SAMPLE_PACK, packFolder, { recursive: true });
    const loaded = runPackCli(packFolder, dir.data);
    assert.equal(loaded.split("\n")[0], "pack Sample garden project with measurements, supplier quotes and joinery notes: 4 files, 30 items, 0 unchanged");

    const afterPackList = await call<{ projects: Project[] }>("/api/projects");
    assert.equal(afterPackList.status, 200);
    assert.equal(afterPackList.body.projects.length, 3, "the pack reused the Garden room project");
    const gardenAfterPack = afterPackList.body.projects.find(
      (project) => project.id === garden.body.id,
    )!;
    assert.deepEqual(gardenAfterPack.counts, {
      fact: 9,
      decision: 9,
      commitment: 7,
      note: 9,
    });
    assert.equal(gardenAfterPack.total, 34);

    const afterPack = await call<{ project: Project; items: Item[] }>(
      `/api/projects/${garden.body.id}/items`,
    );
    assert.equal(afterPack.status, 200);
    const packItems = afterPack.body.items.filter((item) => item.source.kind === "pack");
    assert.equal(packItems.length, 30);
    for (const item of packItems) {
      assert.equal(item.projectId, garden.body.id);
      if (item.kind === "fact") {
        assert.equal(item.source.title, "Sample garden project with measurements, supplier quotes and joinery notes/facts.md");
        assert.match(item.passage ?? "", /^facts\.md:\d+$/);
      } else if (item.kind === "decision") {
        assert.equal(item.source.title, "Sample garden project with measurements, supplier quotes and joinery notes/decisions.md");
        assert.match(item.passage ?? "", /^decisions\.md:\d+$/);
      } else if (item.kind === "commitment") {
        assert.equal(item.source.title, "Sample garden project with measurements, supplier quotes and joinery notes/promises.md");
        assert.match(item.passage ?? "", /^promises\.md:\d+$/);
      } else if (item.kind === "note") {
        assert.equal(item.source.title, "Sample garden project with measurements, supplier quotes and joinery notes/notes.md");
        assert.match(item.passage ?? "", /^notes\.md:\d+$/);
      } else {
        assert.fail(`unexpected pack item kind: ${item.kind}`);
      }
    }
    assert.equal(
      afterPack.body.items.some((item) => item.id === replacement.id),
      true,
      "the superseded item's replacement still shows in the project",
    );
  } finally {
    await s.close();
    dir.done();
  }
});

// Fault: saving a record that named an unknown project reached the database and answered 500 "something went wrong"; it is now refused with 404 "no such project" and saves nothing.
// Fault: a duplicate project name exposed the database's "UNIQUE constraint failed: projects.name" as 400; it is now refused with 409 and "A project with that name already exists."
test("projects journey limits: bad names, duplicate names, an unknown project and a signed-out caller are refused and save nothing", async () => {
  const dir = tmp("limits");
  const s = await startServer({ dataDir: dir.data, port: 0 });
  try {
    const cookie = await signIn(s.url, dir.data);
    const call = async (method: string, path: string, body?: unknown, signedIn = true) => {
      const res = await fetch(`${s.url}${path}`, {
        method,
        headers: { ...H, Origin: s.url, ...(signedIn ? { cookie } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      return { status: res.status, body: (await res.json()) as { error?: string; [key: string]: unknown } };
    };

    const garden = await call("POST", "/api/projects", { name: "Garden room", life: "personal" });
    assert.equal(garden.status, 201);
    const website = await call("POST", "/api/projects", { name: "Website", life: "work" });
    assert.equal(website.status, 201);
    const gardenId = garden.body.id as number;
    const websiteId = website.body.id as number;

    const count = (table: string) =>
      Number((s.store.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n);
    const before = { projects: count("projects"), records: count("records"), sources: count("sources") };

    const badName = "Name must be 1 to 80 characters";
    for (const [label, name] of [
      ["empty name", ""],
      ["spaces only", "    "],
      ["name over 80", "a".repeat(81)],
    ] as const) {
      const res = await call("POST", "/api/projects", { name });
      assert.equal(res.status, 400, label);
      assert.deepEqual(res.body, { error: badName }, label);
    }

    for (const [label, name] of [
      ["duplicate name", "Garden room"],
      ["duplicate after trimming", "  Garden room  "],
    ] as const) {
      const res = await call("POST", "/api/projects", { name });
      assert.equal(res.status, 409, label);
      assert.deepEqual(res.body, { error: "A project with that name already exists." }, label);
    }

    for (const path of [
      "/api/projects/999999",
      "/api/projects/999999/items",
      "/api/projects/not-a-number",
      "/api/projects/0/items",
    ]) {
      const res = await call("GET", path);
      assert.equal(res.status, 404, path);
      assert.deepEqual(res.body, { error: "no such project" }, path);
    }
    const searchUnknown = await call("GET", "/api/search?q=roof&project=999999");
    assert.equal(searchUnknown.status, 404);
    assert.deepEqual(searchUnknown.body, { error: "no such project" });
    const saveUnknown = await call("POST", "/api/records", {
      kind: "note",
      text: "This must not be saved.",
      projectId: 999999,
    });
    assert.equal(saveUnknown.status, 404);
    assert.deepEqual(saveUnknown.body, { error: "no such project" });

    const signedOutCases: { label: string; method: string; path: string; body?: unknown }[] = [
      { label: "list projects", method: "GET", path: "/api/projects" },
      { label: "read one project", method: "GET", path: `/api/projects/${gardenId}` },
      { label: "read project items", method: "GET", path: `/api/projects/${websiteId}/items` },
      { label: "add project", method: "POST", path: "/api/projects", body: { name: "Signed out" } },
      { label: "save record", method: "POST", path: "/api/records", body: { kind: "note", text: "This must not be saved." } },
      { label: "search", method: "GET", path: "/api/search?q=Garden" },
    ];
    for (const entry of signedOutCases) {
      const res = await call(entry.method, entry.path, entry.body, false);
      assert.equal(res.status, 401, entry.label);
      assert.deepEqual(res.body, { error: "sign in first" }, entry.label);
    }

    assert.deepEqual(
      { projects: count("projects"), records: count("records"), sources: count("sources") },
      before,
      "refused calls saved nothing",
    );
    const listed = await call("GET", "/api/projects");
    assert.equal(listed.status, 200);
    assert.deepEqual(
      (listed.body.projects as Project[]).map((project) => ({ id: project.id, name: project.name })),
      [
        { id: gardenId, name: "Garden room" },
        { id: websiteId, name: "Website" },
      ],
    );
  } finally {
    await s.close();
    dir.done();
  }
});
