// T72-01: renaming a project. Only the name changes; items keep the project by its number.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RecordStore } from "../src/record/record.ts";
import { startServer } from "../src/index.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
const DUPLICATE = "A project with that name already exists.";
const NAME_WORDS = "Name must be 1 to 80 characters";

type T = { after: (fn: () => void | Promise<void>) => void };

async function start(t: T) {
  const root = mkdtempSync(join(tmpdir(), "agnti-project-rename-"));
  const data = join(root, "data");
  const server = await startServer({ dataDir: data, port: 0 });
  t.after(async () => { await server.close(); rmSync(root, { recursive: true, force: true }); });
  const code = readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();
  const response = await fetch(`${server.url}/api/session`, { method: "POST", headers: H, body: JSON.stringify({ code }) });
  assert.equal(response.status, 200);
  await response.text();
  return { url: server.url, cookie: (response.headers.get("set-cookie") ?? "").split(";")[0] };
}

async function call(url: string, method: string, path: string, cookie: string | null, body?: unknown) {
  const headers: Record<string, string> = { ...H };
  if (cookie !== null) headers.cookie = cookie;
  const response = await fetch(`${url}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await response.text();
  let parsed: any = null;
  try { parsed = JSON.parse(text); } catch { parsed = null; }
  return { status: response.status, body: parsed, text };
}

test("the store renames a project and nothing else about it changes", () => {
  const store = new RecordStore({ path: ":memory:", now: () => "2026-12-27T07:00:00.000Z" });
  const kitchen = store.addProject("Kichen refit", "personal");
  const garden = store.addProject("Garden room", "work");
  const source = store.addSource({ kind: "conversation", title: "Chat", locator: "thread/1" });
  const item = store.save({ kind: "fact", text: "The worktop is oak.", origin: "said", sourceId: source, projectId: kitchen });

  assert.equal(store.renameProject(kitchen, "Kitchen refit"), true);
  const after = store.getProject(kitchen);
  assert.equal(after?.name, "Kitchen refit");
  assert.equal(after?.life, "personal");
  assert.equal(store.get(item.id)?.projectId, kitchen);
  assert.deepEqual(store.listProjects().map((p) => p.name), ["Garden room", "Kitchen refit"]);
  assert.equal(store.listProjectItems(kitchen, { limit: 10 }).length, 1);

  for (const id of [0, -1, 1.5, 999, Number.NaN]) assert.equal(store.renameProject(id, "Other"), false, String(id));
  // The store holds the table's own rule (1 to 200 characters, text); the route trims and limits to 80.
  assert.throws(() => store.renameProject(kitchen, ""));
  assert.throws(() => store.renameProject(kitchen, 7 as never), /project name must be text/);
  assert.throws(() => store.renameProject(kitchen, "Garden room"), /UNIQUE constraint failed: projects\.name/);
  assert.equal(store.getProject(kitchen)?.name, "Kitchen refit");
  assert.equal(store.getProject(garden)?.name, "Garden room");
});

test("the route renames a project for a signed-in person, with the same limits as a new one", async (t) => {
  const { url, cookie } = await start(t);
  const made = await call(url, "POST", "/api/projects", cookie, { name: "Kichen refit", life: "personal" });
  assert.equal(made.status, 201, made.text);
  const id = made.body.id as number;
  const other = await call(url, "POST", "/api/projects", cookie, { name: "Garden room" });
  assert.equal(other.status, 201);
  const kept = await call(url, "POST", "/api/records", cookie, { kind: "fact", text: "The worktop is oak.", projectId: id });
  assert.equal(kept.status, 201, kept.text);

  assert.equal((await call(url, "PUT", `/api/projects/${id}`, null, { name: "Kitchen refit" })).status, 401);
  for (const body of [{ name: "" }, { name: "   " }, { name: "a".repeat(81) }, { name: 7 }, {}]) {
    const reply = await call(url, "PUT", `/api/projects/${id}`, cookie, body);
    assert.equal(reply.status, 400, JSON.stringify(body).slice(0, 40));
    assert.equal(reply.body.error, NAME_WORDS);
  }
  assert.equal((await call(url, "PUT", `/api/projects/${id}`, cookie, { name: "Kitchen refit", life: "work" })).status, 400);
  assert.equal((await call(url, "PUT", "/api/projects/999999", cookie, { name: "Kitchen refit" })).status, 404);
  assert.equal((await call(url, "PUT", "/api/projects/0", cookie, { name: "Kitchen refit" })).status, 404);
  const taken = await call(url, "PUT", `/api/projects/${id}`, cookie, { name: "Garden room" });
  assert.equal(taken.status, 409);
  assert.equal(taken.body.error, DUPLICATE);
  assert.equal((await call(url, "GET", `/api/projects/${id}`, cookie)).body.project.name, "Kichen refit");

  const done = await call(url, "PUT", `/api/projects/${id}`, cookie, { name: "  Kitchen refit  " });
  assert.equal(done.status, 200, done.text);
  assert.deepEqual(done.body, { id, name: "Kitchen refit" });
  // The same name again is not an error and changes nothing.
  assert.deepEqual((await call(url, "PUT", `/api/projects/${id}`, cookie, { name: "Kitchen refit" })).body, { id, name: "Kitchen refit" });

  const page = await call(url, "GET", `/api/projects/${id}`, cookie);
  assert.equal(page.body.project.name, "Kitchen refit");
  assert.equal(page.body.project.life, "personal");
  const items = await call(url, "GET", `/api/projects/${id}/items`, cookie);
  assert.deepEqual(items.body.items.map((x: any) => x.text), ["The worktop is oak."]);
  const list = await call(url, "GET", "/api/projects", cookie);
  assert.deepEqual(list.body.projects.map((p: any) => p.name).sort(), ["Garden room", "Kitchen refit"]);
  const found = await call(url, "GET", `/api/search?q=worktop&project=${id}`, cookie);
  assert.equal(found.status, 200);
  // The old name is free again for a new project.
  assert.equal((await call(url, "POST", "/api/projects", cookie, { name: "Kichen refit" })).status, 201);
});
