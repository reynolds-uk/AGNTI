// The sample project from the screen: one tap in, one tap out, and nothing a request can point elsewhere.
import { test } from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RecordStore } from "../src/record/record.ts";
import {
  SAMPLE_DIR,
  SAMPLE_MISSING,
  SAMPLE_NAME,
  loadSample,
  packsInUse,
  sampleState,
  takeOutSample,
} from "../src/packs/sample.ts";
import { listPacks } from "../src/packs/list.ts";
import { startServer } from "../src/index.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
const ITEMS = 30;

type Reply = { status: number; body: Record<string, unknown> };

function memory(t: TestContext): RecordStore {
  const store = new RecordStore({ path: ":memory:" });
  t.after(() => store.close());
  return store;
}

async function start(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "agnti-sample-"));
  const server = await startServer({ dataDir: join(root, "data"), port: 0 });
  t.after(async () => { await server.close(); rmSync(root, { recursive: true, force: true }); });
  const code = readFileSync(join(root, "data", "sign-in-code.txt"), "utf8").trim();
  const session = await fetch(`${server.url}/api/session`, { method: "POST", headers: H, body: JSON.stringify({ code }) });
  await session.text();
  const cookie = (session.headers.get("set-cookie") ?? "").split(";")[0];
  const call = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<Reply> => {
    const res = await fetch(`${server.url}${path}`, {
      method,
      headers: { ...H, cookie, ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, body: await res.json() as Record<string, unknown> };
  };
  return { server, call };
}

const rows = (store: RecordStore) => Number((store.db.prepare("SELECT COUNT(*) AS n FROM records").get() as { n: number }).n);

test("the name the code knows is the name in the sample's own pack.json", () => {
  assert.equal((JSON.parse(readFileSync(join(SAMPLE_DIR, "pack.json"), "utf8")) as { name: string }).name, SAMPLE_NAME);
});

test("one tap loads the sample, a second adds nothing, and both name its project", async (t) => {
  const { server, call } = await start(t);
  const first = await call("POST", "/api/sample", {});
  assert.equal(first.status, 201);
  assert.equal(first.body.items, ITEMS);
  const again = await call("POST", "/api/sample", {});
  assert.deepEqual(again, { status: 200, body: { items: 0, projectId: first.body.projectId } });
  assert.equal(rows(server.store), ITEMS);

  const page = await call("GET", `/api/projects/${String(first.body.projectId)}`);
  assert.equal((page.body.project as { name: string }).name, "Garden room");
  assert.equal(page.body.sample, true);
});

test("taking it out leaves the project, keeps what the person added, and empties every list", async (t) => {
  const { server, call } = await start(t);
  const { body } = await call("POST", "/api/sample", {});
  const projectId = body.projectId as number;
  const mine = await call("POST", "/api/records", { text: "My own note about the gate.", projectId });
  assert.equal(mine.status, 201);
  const promise = server.store.listProjectItems(projectId).find((item) => item.kind === "commitment")!;
  assert.equal((await call("POST", `/api/records/${promise.id}/done`, {})).status, 201);

  const out = await call("POST", "/api/sample/take-out", {});
  assert.deepEqual(out, { status: 200, body: { items: ITEMS } });
  const page = await call("GET", `/api/projects/${projectId}`);
  assert.equal(page.body.sample, undefined);
  assert.equal((page.body.project as { total: number }).total, 1);
  assert.deepEqual((await call("GET", "/api/packs")).body, { packs: [] });
  assert.deepEqual((await call("GET", "/api/today")).body.commitments, []);
  assert.deepEqual((await call("GET", "/api/search?q=cedar")).body, { hits: [] });
  assert.deepEqual((await call("GET", "/api/search?q=glazing")).body, { hits: [] }, "the done mark goes with its promise");
  // Nothing is deleted: the items are there, marked.
  assert.equal(rows(server.store), ITEMS + 2);
  assert.notEqual(server.store.get(promise.id)?.retractedAt, null);

  assert.deepEqual(await call("POST", "/api/sample/take-out", {}), { status: 200, body: { items: 0 } });
});

test("the emptied sample project leaves the list, and gives its name up", async (t) => {
  const { call } = await start(t);
  const names = async () => ((await call("GET", "/api/projects")).body.projects as { name: string; id: number }[]);
  const { body } = await call("POST", "/api/sample", {});
  assert.deepEqual((await names()).map((p) => p.name), ["Garden room"]);
  await call("POST", "/api/sample/take-out", {});
  assert.deepEqual(await names(), []);

  const made = await call("POST", "/api/projects", { name: "Garden room", life: "work" });
  assert.equal(made.status, 201);
  assert.notEqual(made.body.id, body.projectId);
  assert.deepEqual((await names()).map((p) => [p.id, p.name]), [[made.body.id, "Garden room"]]);
  assert.equal((await call("POST", "/api/projects", { name: "Garden room", life: "work" })).status, 409);
});

test("a sample project with a confidential note of the person's own stays in the list", async (t) => {
  const { call } = await start(t);
  const { body } = await call("POST", "/api/sample", {});
  assert.equal((await call("POST", "/api/records", { text: "Kept private.", projectId: body.projectId, confidential: true })).status, 201);
  await call("POST", "/api/sample/take-out", {});
  assert.equal(((await call("GET", "/api/projects")).body.projects as unknown[]).length, 1);
});

test("a sample that was taken out can be loaded again, once", async (t) => {
  const store = memory(t);
  assert.equal(sampleState(store.db), "none");
  loadSample(store);
  assert.equal(sampleState(store.db), "in");
  takeOutSample(store);
  assert.equal(sampleState(store.db), "out");
  assert.equal(loadSample(store).status, 201);
  assert.equal(loadSample(store).status, 200);
  assert.equal(rows(store), ITEMS * 2);
  assert.deepEqual(packsInUse(store), [], "it is a project, and is not named a second time");
  assert.deepEqual(listPacks(store).map(({ files, items }) => ({ files, items })), [{ files: 4, items: ITEMS }]);
});

test("a corrected item stays as the person's own when the sample goes", async (t) => {
  const { server, call } = await start(t);
  const { body } = await call("POST", "/api/sample", {});
  const fact = server.store.listProjectItems(body.projectId as number).find((item) => item.kind === "fact")!;
  assert.equal((await call("POST", `/api/records/${fact.id}/replace`, { text: "The room is 5 metres wide." })).status, 201);
  assert.equal((await call("POST", "/api/sample/take-out", {})).body.items, ITEMS - 1);
  assert.equal(((await call("GET", "/api/search?q=metres")).body.hits as unknown[]).length, 1);
  assert.deepEqual((await call("GET", "/api/packs")).body, { packs: [] });
});

test("a copy without the packs folder, or with another pack in its place, says so and adds nothing", (t) => {
  const store = memory(t);
  const root = mkdtempSync(join(tmpdir(), "agnti-sample-none-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  assert.deepEqual(loadSample(store, join(root, "packs", "sample")), { status: 404, body: { error: SAMPLE_MISSING } });
  const other = join(root, "other");
  cpSync(SAMPLE_DIR, other, { recursive: true });
  const manifest = JSON.parse(readFileSync(join(other, "pack.json"), "utf8")) as Record<string, unknown>;
  writeFileSync(join(other, "pack.json"), JSON.stringify({ ...manifest, name: "Another pack" }));
  assert.equal(loadSample(store, other).status, 404);
  assert.equal(rows(store), 0);
  assert.deepEqual(store.listProjects(), []);
  assert.doesNotMatch(SAMPLE_MISSING, /\/|\.ts|pack\.json/);
});

test("a pack of the person's own with a longer name is not the sample", (t) => {
  const store = memory(t);
  const source = store.addSource({ kind: "pack", title: `${SAMPLE_NAME} and more/notes.md`, content: "x" });
  const item = store.save({ kind: "note", text: "Mine.", origin: "said", sourceId: source });
  assert.equal(sampleState(store.db), "none");
  takeOutSample(store);
  assert.equal(store.get(item.id)?.retractedAt, null);
});

test("neither route takes a path, a pack or any other field", async (t) => {
  const { server, call } = await start(t);
  for (const path of ["/api/sample", "/api/sample/take-out"]) {
    for (const body of [{ path: "/etc" }, { pack: "../other" }, { dir: "packs/sample" }, { project: "Kitchen" }]) {
      assert.deepEqual(await call("POST", path, body), { status: 400, body: { error: "unexpected field" } });
    }
    assert.equal((await call("GET", path)).status, 404);
    for (const more of ["/%2e%2e%2fother", "/other", "?path=/etc"]) {
      const reply = await call("POST", `${path}${more}`, { name: "x" });
      assert.equal(reply.status === 404 || reply.status === 400, true, more);
    }
  }
  assert.equal(rows(server.store), 0);
});

test("both routes need sign-in, this app's own page and its header", async (t) => {
  const { server, call } = await start(t);
  for (const path of ["/api/sample", "/api/sample/take-out"]) {
    assert.equal((await call("POST", path, {}, { cookie: "" })).status, 401);
    assert.equal((await call("POST", path, {}, { Origin: "https://elsewhere.example" })).status, 403);
    assert.equal((await call("POST", path, {}, { "X-AGNTI": "" })).status, 403);
  }
  assert.equal(rows(server.store), 0);
});
