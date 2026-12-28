// T83-03: edges of moving an item to another project through the replace route.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  CORRECT_NO_PROJECT,
  CORRECT_REPLACED,
  CORRECT_SOURCE_TITLE,
  CORRECT_TAKEN_BACK,
  CORRECT_UNCHANGED,
} from "../src/record/correct-item.ts";
import { startServer } from "../src/index.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
const NOW = "2026-12-27T10:00:00.000Z";

type T = { after: (fn: () => void | Promise<void>) => void };

async function start(t: T) {
  const root = mkdtempSync(join(tmpdir(), "agnti-record-move-edges-"));
  const data = join(root, "data");
  const server = await startServer({ dataDir: data, port: 0, now: () => NOW, undoSeconds: 600 });
  t.after(async () => { await server.close(); rmSync(root, { recursive: true, force: true }); });
  const code = readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();
  const response = await fetch(`${server.url}/api/session`, { method: "POST", headers: H, body: JSON.stringify({ code }) });
  assert.equal(response.status, 200);
  await response.text();
  const cookie = (response.headers.get("set-cookie") ?? "").split(";")[0];
  return { server, url: server.url, cookie };
}

async function call(url: string, method: string, path: string, cookie: string | null, body?: unknown) {
  const headers: Record<string, string> = { ...H };
  if (cookie !== null) headers.cookie = cookie;
  const response = await fetch(`${url}${path}`, {
    method, headers, body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let parsed: any = null;
  try { parsed = JSON.parse(text); } catch { parsed = null; }
  return { status: response.status, body: parsed, text };
}

async function addProject(url: string, cookie: string, name: string, life: "work" | "personal" = "personal") {
  const r = await call(url, "POST", "/api/projects", cookie, { name, life });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body.id as number;
}

async function save(url: string, cookie: string, body: Record<string, unknown>) {
  const r = await call(url, "POST", "/api/records", cookie, body);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body.item as any;
}

test("over the server: moving with the same words and kind makes a new version in the other project", async (t) => {
  const { url, cookie } = await start(t);
  const kitchen = await addProject(url, cookie, "Kitchen");
  const garden = await addProject(url, cookie, "Garden");
  const old = await save(url, cookie, { kind: "fact", text: "The shed needs a new roof.", projectId: kitchen });

  const moved = await call(url, "POST", `/api/records/${old.id}/replace`, cookie, {
    text: "The shed needs a new roof.", kind: "fact", projectId: garden,
  });
  assert.equal(moved.status, 201, moved.text);
  assert.equal(moved.body.replaced, old.id);
  assert.notEqual(moved.body.item.id, old.id);
  assert.equal(moved.body.item.text, "The shed needs a new roof.");
  assert.equal(moved.body.item.kind, "fact");
  assert.equal(moved.body.item.projectId, garden);

  const kept = await call(url, "GET", `/api/records/${old.id}`, cookie);
  assert.equal(kept.status, 200);
  assert.equal(kept.body.item.projectId, kitchen);
  assert.equal(kept.body.item.supersededBy, moved.body.item.id);
});

test("over the server: moving with new words changes the words and the project together", async (t) => {
  const { url, cookie } = await start(t);
  const kitchen = await addProject(url, cookie, "Kitchen");
  const garden = await addProject(url, cookie, "Garden");
  const old = await save(url, cookie, { kind: "note", text: "Shed roof?", projectId: kitchen });

  const moved = await call(url, "POST", `/api/records/${old.id}/replace`, cookie, {
    text: "The shed gets a new roof in March.", projectId: garden,
  });
  assert.equal(moved.status, 201, moved.text);
  assert.equal(moved.body.item.text, "The shed gets a new roof in March.");
  assert.equal(moved.body.item.kind, "note");
  assert.equal(moved.body.item.projectId, garden);

  const kept = await call(url, "GET", `/api/records/${old.id}`, cookie);
  assert.equal(kept.body.item.text, "Shed roof?");
  assert.equal(kept.body.item.projectId, kitchen);
  assert.equal(kept.body.item.supersededBy, moved.body.item.id);
});

test("over the server: naming the project the item is already in changes nothing and writes no version", async (t) => {
  const { url, cookie } = await start(t);
  const kitchen = await addProject(url, cookie, "Kitchen");
  const old = await save(url, cookie, { kind: "fact", text: "The tiles are white.", projectId: kitchen });

  for (const kind of [undefined, "fact"]) {
    const body: Record<string, unknown> = { text: "The tiles are white.", projectId: kitchen };
    if (kind !== undefined) body.kind = kind;
    const same = await call(url, "POST", `/api/records/${old.id}/replace`, cookie, body);
    assert.equal(same.status, 409, JSON.stringify(body));
    assert.equal(same.body.error, CORRECT_UNCHANGED);
  }

  const kept = await call(url, "GET", `/api/records/${old.id}`, cookie);
  assert.equal(kept.body.item.supersededBy, null);
  const history = await call(url, "GET", `/api/records/${old.id}/history`, cookie);
  assert.deepEqual(history.body.history.map((item: any) => item.id), [old.id]);
});

test("over the server: a projectId that is not a project's number is refused in plain words and writes nothing", async (t) => {
  const { url, cookie } = await start(t);
  const kitchen = await addProject(url, cookie, "Kitchen");
  const old = await save(url, cookie, { kind: "fact", text: "The tiles are white.", projectId: kitchen });

  for (const bad of [0, -1, 1.5, "3", null, [kitchen]]) {
    const r = await call(url, "POST", `/api/records/${old.id}/replace`, cookie, {
      text: "The tiles are cream.", projectId: bad,
    });
    assert.equal(r.status, 400, JSON.stringify(bad));
    assert.equal(r.body.error, "project must be a project number", JSON.stringify(bad));
  }
  const missing = await call(url, "POST", `/api/records/${old.id}/replace`, cookie, {
    text: "The tiles are cream.", projectId: kitchen + 99,
  });
  assert.equal(missing.status, 404);
  assert.equal(missing.body.error, CORRECT_NO_PROJECT);

  const kept = await call(url, "GET", `/api/records/${old.id}`, cookie);
  assert.equal(kept.body.item.supersededBy, null);
  assert.equal(kept.body.item.text, "The tiles are white.");
  const history = await call(url, "GET", `/api/records/${old.id}/history`, cookie);
  assert.deepEqual(history.body.history.map((item: any) => item.id), [old.id]);
  const found = await call(url, "GET", "/api/search?q=cream", cookie);
  assert.equal(found.status, 200);
  assert.deepEqual(found.body.hits, []);
});

test("over the server: a confidential item stays confidential after a move and stays out of ordinary search", async (t) => {
  const { url, cookie } = await start(t);
  const kitchen = await addProject(url, cookie, "Kitchen");
  const garden = await addProject(url, cookie, "Garden");
  const old = await save(url, cookie, {
    kind: "fact", text: "The alarm word is on the blue card.", projectId: kitchen, confidential: true,
  });

  const moved = await call(url, "POST", `/api/records/${old.id}/replace`, cookie, {
    text: "The alarm word is now on the green card.", projectId: garden,
  });
  assert.equal(moved.status, 201, moved.text);
  assert.equal(moved.body.item.confidential, true);
  assert.equal(moved.body.item.projectId, garden);

  const read = await call(url, "GET", `/api/records/${moved.body.item.id}`, cookie);
  assert.equal(read.body.item.confidential, true);
  const inGarden = await call(url, "GET", `/api/search?q=alarm&project=${garden}`, cookie);
  assert.equal(inGarden.status, 200);
  assert.equal(inGarden.body.hits.some((hit: any) => hit.item.id === moved.body.item.id), false);
  assert.equal(inGarden.text.includes("green card"), false);
  const everywhere = await call(url, "GET", "/api/search?q=alarm", cookie);
  assert.equal(everywhere.status, 200);
  assert.equal(everywhere.text.includes("green card"), false);
});

test("over the server: an item taken back cannot be moved and the reply says why", async (t) => {
  const { url, cookie } = await start(t);
  const kitchen = await addProject(url, cookie, "Kitchen");
  const garden = await addProject(url, cookie, "Garden");
  const old = await save(url, cookie, { kind: "note", text: "Ignore this line.", projectId: kitchen });
  const undone = await call(url, "POST", `/api/records/${old.id}/undo`, cookie, {});
  assert.equal(undone.status, 200);
  assert.deepEqual(undone.body, { undone: true });

  const moved = await call(url, "POST", `/api/records/${old.id}/replace`, cookie, {
    text: "Ignore that line.", projectId: garden,
  });
  assert.equal(moved.status, 409);
  assert.equal(moved.body.error, CORRECT_TAKEN_BACK);

  const kept = await call(url, "GET", `/api/records/${old.id}`, cookie);
  assert.equal(kept.body.item.projectId, kitchen);
  assert.equal(kept.body.item.supersededBy, null);
  assert.ok(kept.body.item.retractedAt);
  const history = await call(url, "GET", `/api/records/${old.id}/history`, cookie);
  assert.deepEqual(history.body.history.map((item: any) => item.id), [old.id]);
});

test("over the server: an item already replaced cannot be moved and the reply says why", async (t) => {
  const { url, cookie } = await start(t);
  const kitchen = await addProject(url, cookie, "Kitchen");
  const garden = await addProject(url, cookie, "Garden");
  const old = await save(url, cookie, { kind: "fact", text: "The gate is green.", projectId: kitchen });
  const corrected = await call(url, "POST", `/api/records/${old.id}/replace`, cookie, { text: "The gate is blue." });
  assert.equal(corrected.status, 201, corrected.text);
  const newId = corrected.body.item.id as number;

  const moved = await call(url, "POST", `/api/records/${old.id}/replace`, cookie, {
    text: "Move the old gate.", projectId: garden,
  });
  assert.equal(moved.status, 409);
  assert.equal(moved.body.error, CORRECT_REPLACED);

  const keptOld = await call(url, "GET", `/api/records/${old.id}`, cookie);
  assert.equal(keptOld.body.item.projectId, kitchen);
  assert.equal(keptOld.body.item.supersededBy, newId);
  const keptNew = await call(url, "GET", `/api/records/${newId}`, cookie);
  assert.equal(keptNew.body.item.projectId, kitchen);
  const history = await call(url, "GET", `/api/records/${newId}/history`, cookie);
  assert.deepEqual(history.body.history.map((item: any) => item.id), [old.id, newId]);
});

test("over the server: after a move the projects list the right items and both versions keep their source and passage", async (t) => {
  const { server, url, cookie } = await start(t);
  const kitchen = await addProject(url, cookie, "Kitchen");
  const garden = await addProject(url, cookie, "Garden");
  const source = server.store.addSource({ kind: "file", title: "Field notes", locator: "notes.md" });
  const old = server.store.save({
    kind: "fact", text: "The boiler is in the cellar.", origin: "said", sourceId: source,
    projectId: kitchen, passage: "notes.md:12", eventDate: "2026-12-20",
  });

  const moved = await call(url, "POST", `/api/records/${old.id}/replace`, cookie, {
    text: old.text, kind: "fact", projectId: garden,
  });
  assert.equal(moved.status, 201, moved.text);
  const newId = moved.body.item.id as number;

  const inKitchen = await call(url, "GET", `/api/projects/${kitchen}/items`, cookie);
  assert.equal(inKitchen.status, 200);
  assert.deepEqual(inKitchen.body.items.map((item: any) => item.id), []);
  const inGarden = await call(url, "GET", `/api/projects/${garden}/items`, cookie);
  assert.equal(inGarden.status, 200);
  assert.deepEqual(inGarden.body.items.map((item: any) => item.id), [newId]);
  assert.equal(inGarden.body.items[0].projectId, garden);

  const history = await call(url, "GET", `/api/records/${newId}/history`, cookie);
  assert.equal(history.status, 200);
  const versions = history.body.history as any[];
  assert.deepEqual(versions.map((item) => item.id), [old.id, newId]);
  assert.deepEqual(versions.map((item) => item.projectId), [kitchen, garden]);
  assert.equal(versions[0].source.title, "Field notes");
  assert.equal(versions[0].source.locator, "notes.md");
  assert.equal(versions[0].passage, "notes.md:12");
  assert.equal(versions[1].source.title, CORRECT_SOURCE_TITLE);
  assert.equal(versions[1].eventDate, "2026-12-20");
});

// Fault: an item could move between a Work project and a Personal one with no word said (T85-01).
test("over the server: moving between Work and Personal is refused with a plain reason", async (t) => {
  const { url, cookie } = await start(t);
  const work = await addProject(url, cookie, "Office", "work");
  const personal = await addProject(url, cookie, "Home", "personal");
  const inWork = await save(url, cookie, { kind: "fact", text: "The report is ready.", projectId: work });

  const toPersonal = await call(url, "POST", `/api/records/${inWork.id}/replace`, cookie, {
    text: "The report is ready.", projectId: personal,
  });
  assert.equal(toPersonal.status, 400, "a move from Work to Personal must be refused");
  assert.equal(toPersonal.body?.error, "a Work item can only move to another Work project");

  const inPersonal = await save(url, cookie, { kind: "note", text: "Buy the bulbs.", projectId: personal });
  const toWork = await call(url, "POST", `/api/records/${inPersonal.id}/replace`, cookie, {
    text: "Buy the bulbs.", projectId: work,
  });
  assert.equal(toWork.status, 400, "a move from Personal to Work must be refused");
  assert.equal(toWork.body?.error, "a Personal item can only move to another Personal project");

  // Nothing was written by either refusal, and an item in no project may go to either.
  const stillWork = await call(url, "GET", `/api/records/${inWork.id}`, cookie);
  assert.equal(stillWork.body.item.projectId, work);
  assert.equal(stillWork.body.item.supersededBy, null);
  const stillPersonal = await call(url, "GET", `/api/records/${inPersonal.id}`, cookie);
  assert.equal(stillPersonal.body.item.projectId, personal);
  assert.equal(stillPersonal.body.item.supersededBy, null);
  const loose = await save(url, cookie, { kind: "note", text: "Ring the surveyor." });
  const filed = await call(url, "POST", `/api/records/${loose.id}/replace`, cookie, {
    text: "Ring the surveyor.", projectId: personal,
  });
  assert.equal(filed.status, 201, filed.text);
  assert.equal(filed.body.item.projectId, personal);
  const within = await addProject(url, cookie, "Garden", "personal");
  const moved = await call(url, "POST", `/api/records/${filed.body.item.id}/replace`, cookie, {
    text: "Ring the surveyor.", projectId: within,
  });
  assert.equal(moved.status, 201, moved.text);
});

test("over the server: moving without a signed-in session is refused with 401", async (t) => {
  const { url, cookie } = await start(t);
  const kitchen = await addProject(url, cookie, "Kitchen");
  const garden = await addProject(url, cookie, "Garden");
  const old = await save(url, cookie, { kind: "fact", text: "The tiles are white.", projectId: kitchen });

  const anonymous = await call(url, "POST", `/api/records/${old.id}/replace`, null, {
    text: "The tiles are white.", projectId: garden,
  });
  assert.equal(anonymous.status, 401);
  const kept = await call(url, "GET", `/api/records/${old.id}`, cookie);
  assert.equal(kept.body.item.projectId, kitchen);
  assert.equal(kept.body.item.supersededBy, null);
});

test("over the server: naming the item's own project with new words is an ordinary correction there", async (t) => {
  const { url, cookie } = await start(t);
  const kitchen = await addProject(url, cookie, "Kitchen");
  const old = await save(url, cookie, { kind: "fact", text: "The tiles are white.", projectId: kitchen });

  const fixed = await call(url, "POST", `/api/records/${old.id}/replace`, cookie, {
    text: "The tiles are cream.", projectId: kitchen,
  });
  assert.equal(fixed.status, 201, fixed.text);
  assert.equal(fixed.body.item.projectId, kitchen);
  assert.equal(fixed.body.item.text, "The tiles are cream.");
  const history = await call(url, "GET", `/api/records/${fixed.body.item.id}/history`, cookie);
  assert.deepEqual(history.body.history.map((item: any) => item.projectId), [kitchen, kitchen]);
});
