import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/index.ts";
import { JobStore } from "../src/jobs/jobs.ts";
import type { Item, ProjectSummary } from "../src/record/record.ts";
import { projectPage } from "../src/record/project-page.ts";

// The days and hours below are those of London, wherever this runs.
process.env.TZ = "Europe/London";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };

function tmp(label: string) {
  const root = mkdtempSync(join(tmpdir(), `agnti-project-page-route-${label}-`));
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
  await response.text();
  return (response.headers.get("set-cookie") ?? "").split(";")[0];
}

interface PageReply {
  project: ProjectSummary & { lastChanged: string };
  due: { id: number; text: string; due: string }[];
  recent: Item[];
  jobs: {
    running: { id: string; title: string; status: string; projectId: number | null }[];
    waiting: { id: string; title: string; status: string; projectId: number | null }[];
  };
  lastChanged: string;
}

test("one project's page needs sign in and an unknown or malformed number is 404", async () => {
  const dir = tmp("guard");
  const s = await startServer({ dataDir: dir.data, port: 0 });
  try {
    const signedOut = await fetch(`${s.url}/api/projects/1`);
    assert.equal(signedOut.status, 401);
    assert.deepEqual(await signedOut.json(), { error: "sign in first" });

    const cookie = await signIn(s.url, dir.data);
    for (const path of [
      "/api/projects/999999",
      "/api/projects/not-a-number",
      "/api/projects/0",
      "/api/projects/-1",
    ]) {
      const res = await fetch(`${s.url}${path}`, { headers: { cookie } });
      assert.equal(res.status, 404, path);
      assert.deepEqual(await res.json(), { error: "no such project" }, path);
    }
  } finally {
    await s.close();
    dir.done();
  }
});

test("one project's page has its counts, promises due, five newest items, jobs and last change", async () => {
  const dir = tmp("full");
  let current = Date.parse("2026-12-25T09:00:00.000Z");
  const now = () => new Date(current).toISOString();
  const setDay = (day: string) => { current = Date.parse(day); };
  const s = await startServer({ dataDir: dir.data, port: 0, now });
  try {
    const cookie = await signIn(s.url, dir.data);
    const call = async <T>(method: string, path: string, body?: unknown) => {
      const res = await fetch(`${s.url}${path}`, {
        method,
        headers: { ...H, Origin: s.url, cookie },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      return { status: res.status, body: (await res.json()) as T };
    };

    setDay("2026-12-19T09:00:00.000Z");
    const added = await call<{ id: number }>("POST", "/api/projects", { name: "Garden room", life: "personal" });
    assert.equal(added.status, 201);
    const projectId = added.body.id;
    const other = await call<{ id: number }>("POST", "/api/projects", { name: "Kitchen", life: "work" });
    assert.equal(other.status, 201);
    const otherId = other.body.id;

    const sourceId = s.store.addSource({ kind: "conversation", title: "Site visit notes" });
    const save = (
      day: string,
      kind: "fact" | "decision" | "commitment" | "note",
      text: string,
      extra: { confidential?: boolean; projectId?: number } = {},
    ) => {
      setDay(day);
      return s.store.save({
        kind,
        text,
        origin: "said",
        sourceId,
        projectId: extra.projectId ?? projectId,
        confidential: extra.confidential,
      });
    };

    const fact = save("2026-12-20T10:00:00.000Z", "fact", "The garden wall is stone.");
    const decision = save("2026-12-21T10:00:00.000Z", "decision", "Use cedar for the fence.");
    const donePromise = save("2026-12-22T10:00:00.000Z", "commitment", "Pay the deposit today.");
    const movedPromise = save("2026-12-22T11:00:00.000Z", "commitment", "Send plans by the 22nd.");
    const laterPromise = save("2026-12-22T12:00:00.000Z", "commitment", "Order tiles by Friday.");
    const undatedPromise = save("2026-12-23T10:00:00.000Z", "commitment", "Call the yard about the gate.");
    const privateItem = save("2026-12-24T10:00:00.000Z", "commitment", "Pay the private invoice today.", {
      confidential: true,
    });
    const elsewhere = save("2026-12-24T11:00:00.000Z", "note", "A kitchen note.", {
      projectId: otherId,
    });
    assert.ok(fact.id > 0 && decision.id > 0 && elsewhere.id > 0);

    setDay("2026-12-25T09:00:00.000Z");
    const jobs = new JobStore(s.store.db, now);
    const running = jobs.create({
      id: "job-running",
      title: "Check the fence quote",
      lane: "research",
      ask: "Check the quote against the notes.",
      budgetPence: 100,
      projectId,
    });
    const started = jobs.start(running.id);
    assert.equal(started.status, "running");
    const queued = jobs.create({
      id: "job-queued",
      title: "Draft the gate letter",
      lane: "build",
      ask: "Draft a letter about the gate.",
      budgetPence: 0,
      projectId,
    });
    const waiting = jobs.create({
      id: "job-waiting",
      title: "Price the tiles",
      lane: "research",
      ask: "Price the tiles.",
      budgetPence: 200,
      projectId,
    });
    jobs.waitFor(waiting.id, "Waiting for your yes to spend");
    const finished = jobs.create({
      id: "job-finished",
      title: "Old job",
      lane: "research",
      ask: "Old ask.",
      budgetPence: 0,
      projectId,
    });
    jobs.start(finished.id);
    jobs.finish(finished.id, "passed", "Done");
    const otherJob = jobs.create({
      id: "job-other",
      title: "Kitchen job",
      lane: "build",
      ask: "Kitchen ask.",
      budgetPence: 0,
      projectId: otherId,
    });
    assert.ok(queued.id && otherJob.id);

    const before = await call<PageReply>("GET", `/api/projects/${projectId}`);
    assert.equal(before.status, 200);
    assert.equal(before.body.project.id, projectId);
    assert.equal(before.body.project.name, "Garden room");
    assert.equal(before.body.project.life, "personal");
    assert.equal(before.body.project.total, 6, "confidential and other projects are left out");
    assert.deepEqual(before.body.project.counts, { fact: 1, decision: 1, commitment: 4, note: 0 });
    assert.equal(before.body.project.lastChanged, undatedPromise.importedAt);
    assert.equal(before.body.lastChanged, undatedPromise.importedAt);
    assert.equal(before.body.recent.length, 5, "only the five newest current items are sent");
    assert.deepEqual(
      before.body.recent.map((entry) => entry.id),
      [undatedPromise.id, laterPromise.id, movedPromise.id, donePromise.id, decision.id],
      "newest first, with the oldest item, confidential items and other projects left out",
    );
    assert.equal(before.body.recent.some((entry) => entry.id === privateItem.id), false);
    assert.equal(before.body.recent[0]?.source.title, "Site visit notes");
    assert.deepEqual(
      before.body.due.map((entry) => [entry.id, entry.due, entry.text]),
      [
        [donePromise.id, "2026-12-22", "Pay the deposit today."],
        [movedPromise.id, "2026-12-22", "Send plans by the 22nd."],
        [laterPromise.id, "2026-12-25", "Order tiles by Friday."],
      ],
      "promises with a due day are earliest first, overdue first, and undated promises are left out",
    );
    assert.deepEqual(
      before.body.jobs.running.map((entry) => entry.id).sort(),
      ["job-queued", "job-running"],
    );
    assert.deepEqual(before.body.jobs.waiting.map((entry) => entry.id), ["job-waiting"]);
    assert.equal(before.body.jobs.running.every((entry) => entry.projectId === projectId), true);
    assert.equal(
      [...before.body.jobs.running, ...before.body.jobs.waiting].some((entry) => entry.id === "job-finished"),
      false,
    );
    assert.equal(
      [...before.body.jobs.running, ...before.body.jobs.waiting].some((entry) => entry.id === "job-other"),
      false,
    );

    // Marking one promise done leaves it off Due; moving another puts it in its new place.
    const done = await call<{ item: Item }>("POST", `/api/records/${donePromise.id}/done`, {});
    assert.equal(done.status, 201);
    const moved = await call<{ due: string }>("POST", `/api/records/${movedPromise.id}/due`, {
      due: "2026-12-30",
    });
    assert.equal(moved.status, 201);
    assert.equal(moved.body.due, "2026-12-30");
    const after = await call<PageReply>("GET", `/api/projects/${projectId}`);
    assert.equal(after.status, 200);
    assert.deepEqual(
      after.body.due.map((entry) => [entry.id, entry.due]),
      [
        [laterPromise.id, "2026-12-25"],
        [movedPromise.id, "2026-12-30"],
      ],
    );
    assert.equal(after.body.project.total, 6, "promise actions add facts outside the project");
    assert.equal(after.body.recent.length, 5);

    // The separate items address keeps its pinned shape for the old panel and for Show all.
    const allItems = await call<{ project: ProjectSummary; items: Item[] }>(
      "GET",
      `/api/projects/${projectId}/items`,
    );
    assert.equal(allItems.status, 200);
    assert.equal(allItems.body.project.total, 6);
    assert.equal(allItems.body.items.length, 6);
    assert.equal(allItems.body.items.some((entry) => entry.id === privateItem.id), false);

    // The store helper agrees with the route and returns null for an unknown project.
    const direct = projectPage(s.store, projectId, new Date(now()));
    assert.ok(direct);
    assert.equal(direct.project.id, projectId);
    assert.equal(projectPage(s.store, 999999, new Date(now())), null);
  } finally {
    await s.close();
    dir.done();
  }
});
