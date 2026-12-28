// T79-01: an item can be marked as checked against its source again. Nothing else changes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/index.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };

type T = { after: (fn: () => void | Promise<void>) => void };

async function start(t: T, undoSeconds?: number) {
  const root = mkdtempSync(join(tmpdir(), "agnti-record-checked-"));
  const data = join(root, "data");
  const server = await startServer({ dataDir: data, port: 0, ...(undoSeconds === undefined ? {} : { undoSeconds }) });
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
  return { status: response.status, body: parsed };
}

async function save(url: string, cookie: string, text: string, extra: Record<string, unknown> = {}) {
  const r = await call(url, "POST", "/api/records", cookie, { kind: "fact", text, ...extra });
  assert.equal(r.status, 201);
  return r.body.item as { id: number; text: string; kind: string; projectId: number | null; lastChecked: string | null; confidential: boolean };
}

test("marking an item checked sets the day it was checked and changes nothing else", async (t) => {
  const { url, cookie } = await start(t);
  const item = await save(url, cookie, "The boiler was serviced in March.");
  assert.equal(item.lastChecked ?? null, null);

  const r = await call(url, "POST", `/api/records/${item.id}/checked`, cookie, {});
  assert.equal(r.status, 200);
  assert.equal(r.body.item.id, item.id);
  assert.equal(typeof r.body.item.lastChecked, "string");
  assert.equal(Number.isFinite(Date.parse(r.body.item.lastChecked)), true);
  for (const key of ["text", "kind", "projectId", "confidential"] as const) {
    assert.deepEqual(r.body.item[key], item[key], key);
  }
  assert.equal(r.body.item.supersededBy, null);
  assert.equal(r.body.item.retractedAt, null);

  const history = await call(url, "GET", `/api/records/${item.id}/history`, cookie);
  assert.equal(history.status, 200);
  assert.equal(JSON.stringify(history.body).split('"id":').length - 1 >= 1, true);
  const read = await call(url, "GET", `/api/records/${item.id}`, cookie);
  assert.equal(read.status, 200);
  assert.equal(JSON.stringify(read.body).includes(r.body.item.lastChecked), true, "the reader's reply holds the day");
});

test("it can be marked again, and a confidential item stays confidential", async (t) => {
  const { url, cookie } = await start(t);
  const item = await save(url, cookie, "The alarm word is on the fuse box.", { confidential: true });
  const once = await call(url, "POST", `/api/records/${item.id}/checked`, cookie, {});
  const twice = await call(url, "POST", `/api/records/${item.id}/checked`, cookie, {});
  assert.equal(once.status, 200);
  assert.equal(twice.status, 200);
  assert.equal(twice.body.item.confidential, true);
  assert.equal(Date.parse(twice.body.item.lastChecked) >= Date.parse(once.body.item.lastChecked), true);
});

test("an item that was replaced or taken back is not marked", async (t) => {
  const { url, cookie } = await start(t, 600);
  const old = await save(url, cookie, "The joiner comes on Tuesday.");
  const replaced = await call(url, "POST", `/api/records/${old.id}/replace`, cookie, { text: "The joiner comes on Thursday." });
  assert.equal(replaced.status, 201);
  const onOld = await call(url, "POST", `/api/records/${old.id}/checked`, cookie, {});
  assert.equal(onOld.status, 409);
  assert.equal(onOld.body.error, "this item has already been replaced");
  const onNew = await call(url, "POST", `/api/records/${replaced.body.item.id}/checked`, cookie, {});
  assert.equal(onNew.status, 200);

  const gone = await save(url, cookie, "A slip of the thumb.");
  assert.equal((await call(url, "POST", `/api/records/${gone.id}/undo`, cookie, {})).status, 200);
  const onGone = await call(url, "POST", `/api/records/${gone.id}/checked`, cookie, {});
  assert.equal(onGone.status, 409);
  assert.equal(onGone.body.error, "this item was taken back");
});

test("an item that does not exist is not found; the request takes no keys; signed out, nothing is marked", async (t) => {
  const { url, cookie } = await start(t);
  const item = await save(url, cookie, "The tiles are cream.");
  for (const missing of [String(item.id + 40), "0", "99999999999999999999999"]) {
    const r = await call(url, "POST", `/api/records/${missing}/checked`, cookie, {});
    assert.equal(r.status, 404, missing);
    assert.equal(r.body.error, "no such record", missing);
  }
  const withKey = await call(url, "POST", `/api/records/${item.id}/checked`, cookie, { lastChecked: "2020-01-01T00:00:00.000Z" });
  assert.equal(withKey.status, 400);
  const out = await call(url, "POST", `/api/records/${item.id}/checked`, null, {});
  assert.equal(out.status, 401);
  const read = await call(url, "GET", `/api/records/${item.id}`, cookie);
  assert.equal(JSON.stringify(read.body).includes('"lastChecked":null'), true, "nothing was marked by any of these");
});
