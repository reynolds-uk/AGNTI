// T77-01: a "This was wrong" note can be settled over the server. It is kept, never removed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/index.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };

type T = { after: (fn: () => void | Promise<void>) => void };

async function start(t: T) {
  const root = mkdtempSync(join(tmpdir(), "agnti-feedback-close-"));
  const data = join(root, "data");
  const server = await startServer({ dataDir: data, port: 0 });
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
  const response = await fetch(`${url}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await response.text();
  let parsed: any = null;
  try { parsed = JSON.parse(text); } catch { parsed = null; }
  return { status: response.status, body: parsed };
}

async function mark(url: string, cookie: string, note: string): Promise<number> {
  const r = await call(url, "POST", "/api/feedback", cookie, { kind: "answer", about: "What colour are the tiles?", note });
  assert.equal(r.status, 201);
  return r.body.id as number;
}

function rows(server: { store: { db: { prepare: (sql: string) => { get: () => unknown } } } }): number {
  return Number((server.store.db.prepare("SELECT COUNT(*) AS n FROM feedback").get() as { n: number }).n);
}

test("a settled note leaves the open list and is kept in the record", async (t) => {
  const { server, url, cookie } = await start(t);
  const first = await mark(url, cookie, "It said white; they are cream.");
  const second = await mark(url, cookie, "The date was wrong.");
  assert.equal((await call(url, "GET", "/api/feedback", cookie)).body.open.length, 2);

  const closed = await call(url, "POST", `/api/feedback/${first}/close`, cookie, {});
  assert.equal(closed.status, 200);
  assert.equal(closed.body.closed, true);
  assert.equal(typeof closed.body.closedAt, "string");
  assert.equal(Number.isFinite(Date.parse(closed.body.closedAt)), true);

  const open = (await call(url, "GET", "/api/feedback", cookie)).body.open as { id: number }[];
  assert.deepEqual(open.map((note) => note.id), [second]);
  assert.equal(rows(server), 2, "the settled note is still in the record");
});

test("settling a note twice changes nothing and answers the same", async (t) => {
  const { server, url, cookie } = await start(t);
  const id = await mark(url, cookie, "Wrong supplier.");
  const once = await call(url, "POST", `/api/feedback/${id}/close`, cookie, {});
  const twice = await call(url, "POST", `/api/feedback/${id}/close`, cookie, {});
  assert.equal(twice.status, 200);
  assert.deepEqual(twice.body, once.body);
  assert.equal(rows(server), 1);
});

test("a note that does not exist is not found, and nothing is written", async (t) => {
  const { server, url, cookie } = await start(t);
  const id = await mark(url, cookie, "Wrong day.");
  for (const missing of [String(id + 40), "0", "99999999999999999999999"]) {
    const r = await call(url, "POST", `/api/feedback/${missing}/close`, cookie, {});
    assert.equal(r.status, 404, missing);
    assert.equal(r.body.error, "no such note", missing);
  }
  assert.equal((await call(url, "GET", "/api/feedback", cookie)).body.open.length, 1);
  assert.equal(rows(server), 1);
});

test("the request takes no keys, and other methods and shapes of the address are not this route", async (t) => {
  const { url, cookie } = await start(t);
  const id = await mark(url, cookie, "Wrong total.");
  const withKey = await call(url, "POST", `/api/feedback/${id}/close`, cookie, { note: "changed" });
  assert.equal(withKey.status, 400);
  for (const path of [`/api/feedback/${id}/close/`, `/api/feedback/-1/close`, `/api/feedback/1.5/close`, `/api/feedback/abc/close`, `/api/feedback//close`]) {
    const r = await call(url, "POST", path, cookie, {});
    assert.equal(r.status, 404, path);
  }
  const get = await call(url, "GET", `/api/feedback/${id}/close`, cookie);
  assert.equal(get.status, 404);
  assert.equal((await call(url, "GET", "/api/feedback", cookie)).body.open.length, 1, "nothing was settled by any of these");
});

test("signed out, nothing is settled", async (t) => {
  const { url, cookie } = await start(t);
  const id = await mark(url, cookie, "Wrong name.");
  const r = await call(url, "POST", `/api/feedback/${id}/close`, null, {});
  assert.equal(r.status, 401);
  assert.equal((await call(url, "GET", "/api/feedback", cookie)).body.open.length, 1);
});
