// T76-01: a correction may move an item to another project. The old item is kept, as ever.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RecordStore } from "../src/record/record.ts";
import {
  CORRECT_NO_PROJECT,
  CORRECT_PROMISE,
  CORRECT_UNCHANGED,
  correctItem,
} from "../src/record/correct-item.ts";
import { startServer } from "../src/index.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
const NOW = "2026-12-27T10:00:00.000Z";

function open(): RecordStore {
  return new RecordStore({ path: ":memory:", now: () => NOW });
}

type T = { after: (fn: () => void | Promise<void>) => void };

async function start(t: T) {
  const root = mkdtempSync(join(tmpdir(), "agnti-record-move-"));
  const data = join(root, "data");
  const server = await startServer({ dataDir: data, port: 0 });
  t.after(async () => { await server.close(); rmSync(root, { recursive: true, force: true }); });
  const code = readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();
  const response = await fetch(`${server.url}/api/session`, { method: "POST", headers: H, body: JSON.stringify({ code }) });
  assert.equal(response.status, 200);
  await response.text();
  const cookie = (response.headers.get("set-cookie") ?? "").split(";")[0];
  return { url: server.url, cookie };
}

async function call(url: string, method: string, path: string, cookie: string, body?: unknown) {
  const response = await fetch(`${url}${path}`, {
    method, headers: { ...H, cookie }, body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let parsed: any = null;
  try { parsed = JSON.parse(text); } catch { parsed = null; }
  return { status: response.status, body: parsed };
}

test("moving an item makes a new version in the new project and keeps the old one", () => {
  const store = open();
  const kitchen = store.addProject("Kitchen", "personal");
  const garden = store.addProject("Garden", "personal");
  const source = store.addSource({ kind: "conversation", title: "Chat", locator: "thread/1" });
  const old = store.save({
    kind: "fact", text: "The shed needs a new roof.", origin: "said", sourceId: source,
    projectId: kitchen, eventDate: "2026-12-20",
  });

  const result = correctItem(store, old.id, old.text, undefined, garden);
  assert.equal(result.status, 201);
  if (result.status !== 201) return;
  assert.equal(result.body.replaced, old.id);
  assert.notEqual(result.body.item.id, old.id);
  assert.equal(result.body.item.text, "The shed needs a new roof.");
  assert.equal(result.body.item.kind, "fact");
  assert.equal(result.body.item.projectId, garden);
  assert.equal(result.body.item.eventDate, "2026-12-20");

  const kept = store.get(old.id);
  assert.ok(kept);
  assert.equal(kept.projectId, kitchen, "the old version still says where it was");
  assert.equal(kept.supersededBy, result.body.item.id);
  assert.deepEqual(store.history(result.body.item.id).map((item) => item.projectId), [kitchen, garden]);
});

test("words, kind and project can change in one correction", () => {
  const store = open();
  const kitchen = store.addProject("Kitchen", "personal");
  const garden = store.addProject("Garden", "personal");
  const source = store.addSource({ kind: "conversation", title: "Chat", locator: "thread/1" });
  const old = store.save({ kind: "note", text: "Shed roof?", origin: "said", sourceId: source, projectId: kitchen });

  const result = correctItem(store, old.id, "The shed gets a new roof in March.", "decision", garden);
  assert.equal(result.status, 201);
  if (result.status !== 201) return;
  assert.equal(result.body.item.text, "The shed gets a new roof in March.");
  assert.equal(result.body.item.kind, "decision");
  assert.equal(result.body.item.projectId, garden);
});

test("an item in no project can be put into one", () => {
  const store = open();
  const garden = store.addProject("Garden", "personal");
  const source = store.addSource({ kind: "conversation", title: "Chat", locator: "thread/1" });
  const old = store.save({ kind: "note", text: "Order the bulbs.", origin: "said", sourceId: source });
  assert.equal(old.projectId, null);

  const result = correctItem(store, old.id, old.text, undefined, garden);
  assert.equal(result.status, 201);
  if (result.status !== 201) return;
  assert.equal(result.body.item.projectId, garden);
});

test("the same words in the same project change nothing", () => {
  const store = open();
  const kitchen = store.addProject("Kitchen", "personal");
  const source = store.addSource({ kind: "conversation", title: "Chat", locator: "thread/1" });
  const old = store.save({ kind: "fact", text: "The tiles are white.", origin: "said", sourceId: source, projectId: kitchen });

  const same = correctItem(store, old.id, old.text, undefined, kitchen);
  assert.deepEqual(same, { status: 409, body: { error: CORRECT_UNCHANGED } });
  assert.equal(store.get(old.id)?.supersededBy, null);
});

test("a project that does not exist is refused and nothing is written", () => {
  const store = open();
  const kitchen = store.addProject("Kitchen", "personal");
  const source = store.addSource({ kind: "conversation", title: "Chat", locator: "thread/1" });
  const old = store.save({ kind: "fact", text: "The tiles are white.", origin: "said", sourceId: source, projectId: kitchen });

  for (const bad of [kitchen + 50, 0, -1, 1.5, Number.NaN]) {
    const result = correctItem(store, old.id, "The tiles are cream.", undefined, bad);
    assert.deepEqual(result, { status: 404, body: { error: CORRECT_NO_PROJECT } }, String(bad));
  }
  const still = store.get(old.id);
  assert.equal(still?.supersededBy, null);
  assert.equal(still?.text, "The tiles are white.");
  assert.equal(store.history(old.id).length, 1);
});

test("a confidential item stays confidential when it is moved", () => {
  const store = open();
  const kitchen = store.addProject("Kitchen", "personal");
  const garden = store.addProject("Garden", "personal");
  const source = store.addSource({ kind: "conversation", title: "Chat", locator: "thread/1" });
  const old = store.save({
    kind: "fact", text: "The alarm code is on the fuse box.", origin: "said", sourceId: source,
    projectId: kitchen, confidential: true,
  });

  const result = correctItem(store, old.id, old.text, undefined, garden);
  assert.equal(result.status, 201);
  if (result.status !== 201) return;
  assert.equal(result.body.item.confidential, true);
  assert.equal(result.body.item.projectId, garden);
});

test("a promise is not moved: its day and its marks are kept against its number", () => {
  const store = open();
  const kitchen = store.addProject("Kitchen", "personal");
  const garden = store.addProject("Garden", "personal");
  const source = store.addSource({ kind: "conversation", title: "Chat", locator: "thread/1" });
  const old = store.save({ kind: "commitment", text: "Call the roofer by Friday.", origin: "said", sourceId: source, projectId: kitchen });

  const result = correctItem(store, old.id, old.text, undefined, garden);
  assert.deepEqual(result, { status: 400, body: { error: CORRECT_PROMISE } });
  assert.equal(store.get(old.id)?.projectId, kitchen);
  assert.equal(store.get(old.id)?.supersededBy, null);
});

test("over the server: an item moves, and each project's page shows what it holds now", async (t) => {
  const { url, cookie } = await start(t);
  const kitchen = (await call(url, "POST", "/api/projects", cookie, { name: "Kitchen", life: "personal" })).body.id as number;
  const garden = (await call(url, "POST", "/api/projects", cookie, { name: "Garden", life: "personal" })).body.id as number;
  const saved = await call(url, "POST", "/api/records", cookie, { kind: "fact", text: "The shed needs a new roof.", projectId: kitchen });
  assert.equal(saved.status, 201);
  const id = saved.body.item.id as number;

  const moved = await call(url, "POST", `/api/records/${id}/replace`, cookie, { text: "The shed needs a new roof.", projectId: garden });
  assert.equal(moved.status, 201);
  assert.equal(moved.body.replaced, id);
  assert.equal(moved.body.item.projectId, garden);
  assert.equal(moved.body.item.text, "The shed needs a new roof.");

  const inGarden = await call(url, "GET", `/api/search?q=shed&project=${garden}`, cookie);
  assert.equal(inGarden.status, 200);
  assert.equal(JSON.stringify(inGarden.body).includes("The shed needs a new roof."), true);
  const inKitchen = await call(url, "GET", `/api/search?q=shed&project=${kitchen}`, cookie);
  assert.equal(inKitchen.status, 200);
  assert.equal(JSON.stringify(inKitchen.body).includes("The shed needs a new roof."), false, "the item has left the first project");

  const history = await call(url, "GET", `/api/records/${moved.body.item.id}/history`, cookie);
  assert.equal(history.status, 200);
  assert.equal(JSON.stringify(history.body).includes(`"projectId":${kitchen}`), true, "the earlier version says where it was");
});

test("over the server: a project that is not a project's number is refused before the record is touched", async (t) => {
  const { url, cookie } = await start(t);
  const kitchen = (await call(url, "POST", "/api/projects", cookie, { name: "Kitchen", life: "personal" })).body.id as number;
  const saved = await call(url, "POST", "/api/records", cookie, { kind: "fact", text: "The tiles are white.", projectId: kitchen });
  const id = saved.body.item.id as number;

  for (const bad of ["2", null, 0, -3, 1.5, true, [kitchen], { id: kitchen }]) {
    const r = await call(url, "POST", `/api/records/${id}/replace`, cookie, { text: "The tiles are cream.", projectId: bad });
    assert.equal(r.status, 400, JSON.stringify(bad));
    assert.equal(r.body.error, "project must be a project number", JSON.stringify(bad));
  }
  const missing = await call(url, "POST", `/api/records/${id}/replace`, cookie, { text: "The tiles are cream.", projectId: kitchen + 99 });
  assert.equal(missing.status, 404);
  assert.equal(missing.body.error, CORRECT_NO_PROJECT);

  const same = await call(url, "POST", `/api/records/${id}/replace`, cookie, { text: "The tiles are white.", projectId: kitchen });
  assert.equal(same.status, 409);
  assert.equal(same.body.error, CORRECT_UNCHANGED);

  const history = await call(url, "GET", `/api/records/${id}/history`, cookie);
  assert.equal(history.status, 200);
  assert.equal(JSON.stringify(history.body).includes("The tiles are cream."), false);
});

test("over the server: a correction with no project named leaves the item where it is", async (t) => {
  const { url, cookie } = await start(t);
  const kitchen = (await call(url, "POST", "/api/projects", cookie, { name: "Kitchen", life: "personal" })).body.id as number;
  const saved = await call(url, "POST", "/api/records", cookie, { kind: "fact", text: "The tiles are white.", projectId: kitchen });
  const r = await call(url, "POST", `/api/records/${saved.body.item.id}/replace`, cookie, { text: "The tiles are cream." });
  assert.equal(r.status, 201);
  assert.equal(r.body.item.projectId, kitchen);
});
