// T83-02: edges of renaming a project through PUT /api/projects/<id>.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/index.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
const NAME_WORDS = "Name must be 1 to 80 characters";

type T = { after: (fn: () => void | Promise<void>) => void };

async function start(t: T) {
  const root = mkdtempSync(join(tmpdir(), "agnti-project-rename-edges-"));
  const data = join(root, "data");
  const server = await startServer({
    dataDir: data,
    port: 0,
    now: () => "2026-12-27T09:00:00.000Z",
  });
  t.after(async () => {
    await server.close();
    rmSync(root, { recursive: true, force: true });
  });
  const code = readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();
  const response = await fetch(`${server.url}/api/session`, {
    method: "POST",
    headers: H,
    body: JSON.stringify({ code }),
  });
  assert.equal(response.status, 200);
  await response.text();
  const cookie = (response.headers.get("set-cookie") ?? "").split(";")[0];
  return { url: server.url, cookie };
}

async function call(url: string, method: string, path: string, cookie: string | null, body?: unknown) {
  const headers: Record<string, string> = { ...H };
  if (cookie !== null) headers.cookie = cookie;
  const response = await fetch(`${url}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return parseReply(response);
}

async function rawCall(url: string, method: string, path: string, cookie: string, raw: string) {
  const response = await fetch(`${url}${path}`, {
    method,
    headers: { ...H, cookie },
    body: raw,
  });
  return parseReply(response);
}

async function parseReply(response: Response) {
  const text = await response.text();
  let body: any = null;
  try { body = JSON.parse(text); } catch { body = null; }
  return { status: response.status, body, text };
}

async function newProject(url: string, cookie: string, name: string): Promise<number> {
  const made = await call(url, "POST", "/api/projects", cookie, { name });
  assert.equal(made.status, 201, made.text);
  return made.body.id as number;
}

test("the route accepts the shortest and longest allowed names and refuses one character past the longest", async (t) => {
  const { url, cookie } = await start(t);
  const id = await newProject(url, cookie, "Start");

  const shortest = "a";
  let reply = await call(url, "PUT", `/api/projects/${id}`, cookie, { name: shortest });
  assert.equal(reply.status, 200, reply.text);
  assert.deepEqual(reply.body, { id, name: shortest });

  const longest = "b".repeat(80);
  reply = await call(url, "PUT", `/api/projects/${id}`, cookie, { name: longest });
  assert.equal(reply.status, 200, reply.text);
  assert.deepEqual(reply.body, { id, name: longest });

  const tooLong = "c".repeat(81);
  reply = await call(url, "PUT", `/api/projects/${id}`, cookie, { name: tooLong });
  assert.equal(reply.status, 400);
  assert.equal(reply.body.error, NAME_WORDS);
  assert.equal((await call(url, "GET", `/api/projects/${id}`, cookie)).body.project.name, longest);
});

test("only spaces are refused and spaces around a good name are trimmed", async (t) => {
  const { url, cookie } = await start(t);
  const id = await newProject(url, cookie, "Original");

  const blank = await call(url, "PUT", `/api/projects/${id}`, cookie, { name: "   " });
  assert.equal(blank.status, 400);
  assert.equal(blank.body.error, NAME_WORDS);

  const trimmed = await call(url, "PUT", `/api/projects/${id}`, cookie, { name: "  Trimmed name  " });
  assert.equal(trimmed.status, 200, trimmed.text);
  assert.deepEqual(trimmed.body, { id, name: "Trimmed name" });
  assert.equal((await call(url, "GET", `/api/projects/${id}`, cookie)).body.project.name, "Trimmed name");
});

test("a line break inside a name is kept between its words", async (t) => {
  const { url, cookie } = await start(t);
  const id = await newProject(url, cookie, "Original");
  const name = "Kitchen\nrefit";

  const reply = await call(url, "PUT", `/api/projects/${id}`, cookie, { name });
  assert.equal(reply.status, 200, reply.text);
  assert.deepEqual(reply.body, { id, name });
  assert.equal((await call(url, "GET", `/api/projects/${id}`, cookie)).body.project.name, name);
});

test("an emoji and right-to-left letters come back exactly as given", async (t) => {
  const { url, cookie } = await start(t);
  const id = await newProject(url, cookie, "Original");

  for (const name of ["😀", "👨‍👩‍👧‍👦 garden", "مشروع الحديقة", "גינת הבית"]) {
    const reply = await call(url, "PUT", `/api/projects/${id}`, cookie, { name });
    assert.equal(reply.status, 200, `${name}: ${reply.text}`);
    assert.deepEqual(reply.body, { id, name });
    assert.equal((await call(url, "GET", `/api/projects/${id}`, cookie)).body.project.name, name);
  }
});

test("renaming a project to the name it already has succeeds and changes nothing", async (t) => {
  const { url, cookie } = await start(t);
  const id = await newProject(url, cookie, "Kitchen refit");
  const before = await call(url, "GET", `/api/projects/${id}`, cookie);

  for (const name of ["Kitchen refit", "  Kitchen refit  "]) {
    const reply = await call(url, "PUT", `/api/projects/${id}`, cookie, { name });
    assert.equal(reply.status, 200, `${name}: ${reply.text}`);
    assert.deepEqual(reply.body, { id, name: "Kitchen refit" });
  }
  const after = await call(url, "GET", `/api/projects/${id}`, cookie);
  assert.deepEqual(after.body.project, before.body.project);
});

test("taking another project's name is refused in plain words and changes nothing", async (t) => {
  const { url, cookie } = await start(t);
  const garden = await newProject(url, cookie, "Garden room");
  const kitchen = await newProject(url, cookie, "Kitchen refit");

  const reply = await call(url, "PUT", `/api/projects/${kitchen}`, cookie, { name: "Garden room" });
  assert.equal(reply.status, 409);
  assert.equal(reply.body.error, "A project with that name already exists.");
  assert.equal((await call(url, "GET", `/api/projects/${kitchen}`, cookie)).body.project.name, "Kitchen refit");
  assert.equal((await call(url, "GET", `/api/projects/${garden}`, cookie)).body.project.name, "Garden room");
  const list = await call(url, "GET", "/api/projects", cookie);
  assert.deepEqual(list.body.projects.map((p: any) => p.name).sort(), ["Garden room", "Kitchen refit"]);
});

test("bad and unknown project numbers are all 404 and change no project", async (t) => {
  const { url, cookie } = await start(t);
  const id = await newProject(url, cookie, "Keep me");

  for (const raw of ["0", "-1", "1.5", "abc", "9".repeat(30), "999999"]) {
    const reply = await call(url, "PUT", `/api/projects/${raw}`, cookie, { name: "Changed" });
    assert.equal(reply.status, 404, raw);
    assert.equal(typeof reply.body?.error, "string", raw);
    assert.ok(reply.body.error.length > 0, raw);
  }
  assert.equal((await call(url, "GET", `/api/projects/${id}`, cookie)).body.project.name, "Keep me");
  const list = await call(url, "GET", "/api/projects", cookie);
  assert.deepEqual(list.body.projects.map((p: any) => p.name), ["Keep me"]);
});

test("an extra key, no name or a name that is not text is refused with the name words", async (t) => {
  const { url, cookie } = await start(t);
  const id = await newProject(url, cookie, "Original");

  const extra = await call(url, "PUT", `/api/projects/${id}`, cookie, { name: "Valid", note: "extra" });
  assert.equal(extra.status, 400);
  assert.equal(extra.body.error, "unexpected field");

  for (const body of [{}, { name: 7 }, { name: null }, { name: ["Kitchen"] }, { name: [] }, { name: true }]) {
    const reply = await call(url, "PUT", `/api/projects/${id}`, cookie, body);
    assert.equal(reply.status, 400, JSON.stringify(body));
    assert.equal(reply.body.error, NAME_WORDS, JSON.stringify(body));
  }
  assert.equal((await call(url, "GET", `/api/projects/${id}`, cookie)).body.project.name, "Original");
});

test("a body that is not JSON is refused and changes nothing", async (t) => {
  const { url, cookie } = await start(t);
  const id = await newProject(url, cookie, "Original");

  for (const raw of ["not json", "{broken", "[1,2]", "null"]) {
    const reply = await rawCall(url, "PUT", `/api/projects/${id}`, cookie, raw);
    assert.equal(reply.status, 400, raw);
    assert.match(String(reply.body?.error), /send /, raw);
  }
  assert.equal((await call(url, "GET", `/api/projects/${id}`, cookie)).body.project.name, "Original");
});

test("no sign-in gives 401 and changes nothing", async (t) => {
  const { url, cookie } = await start(t);
  const id = await newProject(url, cookie, "Original");

  const reply = await call(url, "PUT", `/api/projects/${id}`, null, { name: "Changed" });
  assert.equal(reply.status, 401);
  assert.equal(reply.body.error, "sign in first");
  assert.equal((await call(url, "GET", `/api/projects/${id}`, cookie)).body.project.name, "Original");
  const list = await call(url, "GET", "/api/projects", cookie);
  assert.deepEqual(list.body.projects.map((p: any) => p.name), ["Original"]);
});

test("after a rename the project keeps its items and the list shows the new name once", async (t) => {
  const { url, cookie } = await start(t);
  const id = await newProject(url, cookie, "Kichen refit");
  const other = await newProject(url, cookie, "Garden room");
  for (const [text, projectId] of [
    ["The worktop is oak.", id],
    ["Tiles arrive Monday.", id],
    ["Garden note.", other],
  ] as const) {
    const saved = await call(url, "POST", "/api/records", cookie, { kind: "note", text, projectId });
    assert.equal(saved.status, 201, saved.text);
  }

  const reply = await call(url, "PUT", `/api/projects/${id}`, cookie, { name: "Kitchen refit" });
  assert.equal(reply.status, 200, reply.text);

  const items = await call(url, "GET", `/api/projects/${id}/items`, cookie);
  assert.equal(items.status, 200);
  assert.deepEqual(items.body.items.map((x: any) => x.text).sort(), ["The worktop is oak.", "Tiles arrive Monday."]);
  for (const item of items.body.items) assert.equal(item.projectId, id);

  const otherItems = await call(url, "GET", `/api/projects/${other}/items`, cookie);
  assert.deepEqual(otherItems.body.items.map((x: any) => x.text), ["Garden note."]);

  const list = await call(url, "GET", "/api/projects", cookie);
  const names = list.body.projects.map((p: any) => p.name);
  assert.equal(names.filter((name: string) => name === "Kitchen refit").length, 1);
  assert.equal(names.includes("Kichen refit"), false);
  assert.deepEqual(names.sort(), ["Garden room", "Kitchen refit"]);
});

test("renaming twice leaves only the last name", async (t) => {
  const { url, cookie } = await start(t);
  const id = await newProject(url, cookie, "First name");

  assert.equal((await call(url, "PUT", `/api/projects/${id}`, cookie, { name: "Second name" })).status, 200);
  assert.equal((await call(url, "PUT", `/api/projects/${id}`, cookie, { name: "Third name" })).status, 200);

  const list = await call(url, "GET", "/api/projects", cookie);
  assert.deepEqual(list.body.projects.map((p: any) => p.name), ["Third name"]);
  assert.equal((await call(url, "GET", `/api/projects/${id}`, cookie)).body.project.name, "Third name");
});
