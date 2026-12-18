import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/index.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };

function tmp() {
  const root = mkdtempSync(join(tmpdir(), "agnti-workers-api-"));
  return { root, data: join(root, "data"), done: () => rmSync(root, { recursive: true, force: true }) };
}

const code = (data: string) => readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();

async function signIn(url: string, data: string): Promise<string> {
  const r = await fetch(`${url}/api/session`, { method: "POST", headers: H, body: JSON.stringify({ code: code(data) }) });
  assert.equal(r.status, 200);
  return (r.headers.get("set-cookie") ?? "").split(";")[0];
}

function goodProfile() {
  return {
    profileVersion: 1,
    id: "build-worker-01",
    role: "Builder",
    lane: "build",
    adapter: "local-worker",
    model: "model-1.fast",
    budgetPence: 250,
    timeLimitSeconds: 300,
    mayAskFor: ["more-time", "a-decision"],
  };
}

test("the workers route needs a signed-in owner", async () => {
  const t = tmp();
  const s = await startServer({ dataDir: t.data, port: 0 });
  try {
    const r = await fetch(`${s.url}/api/workers`, { headers: H });
    assert.equal(r.status, 401);
  } finally {
    await s.close();
    t.done();
  }
});

test("with no workers folder set, the route reports set false", async () => {
  const t = tmp();
  const s = await startServer({ dataDir: t.data, port: 0 });
  try {
    const cookie = await signIn(s.url, t.data);
    const r = await fetch(`${s.url}/api/workers`, { headers: { ...H, cookie } });
    assert.equal(r.status, 200);
    const body = (await r.json()) as { set: boolean; profiles: unknown[]; errors: string[] };
    assert.deepEqual(body, { set: false, profiles: [], errors: [] });
  } finally {
    await s.close();
    t.done();
  }
});

test("with a workers folder, returns its profiles and never its path", async () => {
  const t = tmp();
  const folder = join(t.root, "workers");
  mkdirSync(folder);
  writeFileSync(join(folder, "build-worker-01.json"), JSON.stringify(goodProfile()));
  const s = await startServer({ dataDir: t.data, port: 0, workersDir: folder });
  try {
    const cookie = await signIn(s.url, t.data);
    const r = await fetch(`${s.url}/api/workers`, { headers: { ...H, cookie } });
    assert.equal(r.status, 200);
    const text = await r.text();
    assert.equal(text.includes(folder), false);
    assert.equal(text.includes(t.root), false);
    const body = JSON.parse(text) as { set: boolean; profiles: { id: string }[]; errors: string[] };
    assert.equal(body.set, true);
    assert.equal(body.profiles.length, 1);
    assert.equal(body.profiles[0].id, "build-worker-01");
    assert.deepEqual(body.errors, []);
  } finally {
    await s.close();
    t.done();
  }
});
