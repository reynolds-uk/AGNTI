import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/index.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };

function tmp() {
  const root = mkdtempSync(join(tmpdir(), "agnti-about-"));
  return { root, data: join(root, "data"), done: () => rmSync(root, { recursive: true, force: true }) };
}

const code = (data: string) => readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();

async function signIn(url: string, data: string): Promise<string> {
  const r = await fetch(`${url}/api/session`, { method: "POST", headers: H, body: JSON.stringify({ code: code(data) }) });
  assert.equal(r.status, 200);
  return (r.headers.get("set-cookie") ?? "").split(";")[0];
}

async function readAbout(url: string, cookie: string): Promise<{ status: number; body: Record<string, unknown> }> {
  const r = await fetch(`${url}/api/about`, { headers: { ...H, cookie } });
  const body = (await r.json()) as Record<string, unknown>;
  return { status: r.status, body };
}

test("with no release set the route reports null and the record schema", async () => {
  const t = tmp();
  const s = await startServer({ dataDir: t.data, port: 0, release: null });
  try {
    const cookie = await signIn(s.url, t.data);
    const about = await readAbout(s.url, cookie);
    assert.equal(about.status, 200);
    assert.equal(about.body.release, null);
    assert.equal(typeof about.body.schema, "number");
    const health = (await (await fetch(`${s.url}/api/health`)).json()) as { schema: number };
    assert.equal(about.body.schema, health.schema);
  } finally {
    await s.close();
    t.done();
  }
});

test("a good release value is reported", async () => {
  const t = tmp();
  const release = "2026.12.19-rc_1";
  const s = await startServer({ dataDir: t.data, port: 0, release });
  try {
    const cookie = await signIn(s.url, t.data);
    const about = await readAbout(s.url, cookie);
    assert.equal(about.status, 200);
    assert.equal(about.body.release, release);
  } finally {
    await s.close();
    t.done();
  }
});

test("a release with a space or more than 40 characters is treated as unset", async () => {
  for (const bad of ["1.2.3 beta", "a".repeat(41)]) {
    const t = tmp();
    const s = await startServer({ dataDir: t.data, port: 0, release: bad });
    try {
      const cookie = await signIn(s.url, t.data);
      const about = await readAbout(s.url, cookie);
      assert.equal(about.status, 200, bad);
      assert.equal(about.body.release, null, bad);
    } finally {
      await s.close();
      t.done();
    }
  }
});

test("a release of exactly 40 allowed characters is kept", async () => {
  const t = tmp();
  const release = "a".repeat(40);
  const s = await startServer({ dataDir: t.data, port: 0, release });
  try {
    const cookie = await signIn(s.url, t.data);
    const about = await readAbout(s.url, cookie);
    assert.equal(about.status, 200);
    assert.equal(about.body.release, release);
  } finally {
    await s.close();
    t.done();
  }
});

test("signed out, the about route answers 401", async () => {
  const t = tmp();
  const s = await startServer({ dataDir: t.data, port: 0, release: "2026.12.19" });
  try {
    const r = await fetch(`${s.url}/api/about`, { headers: H });
    assert.equal(r.status, 401);
  } finally {
    await s.close();
    t.done();
  }
});

test("the about reply has no fields besides release and schema", async () => {
  const t = tmp();
  const s = await startServer({ dataDir: t.data, port: 0, release: "2026.12.19" });
  try {
    const cookie = await signIn(s.url, t.data);
    const about = await readAbout(s.url, cookie);
    assert.deepEqual(Object.keys(about.body).sort(), ["release", "schema"]);
  } finally {
    await s.close();
    t.done();
  }
});
