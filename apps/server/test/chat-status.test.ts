import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/index.ts";
import type { Running } from "../src/index.ts";
import { ERROR_WORDS } from "../src/chat/events.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
const ENV_KEYS = [
  "AGNTI_MODEL", "AGNTI_MODEL_URL", "AGNTI_MODEL_TIMEOUT_MS",
  "AGNTI_MODEL_MAX_TOKENS", "AGNTI_CONTEXT_WORDS",
] as const;

function tmp() {
  const root = mkdtempSync(join(tmpdir(), "agnti-chat-"));
  return { data: join(root, "data"), done: () => rmSync(root, { recursive: true, force: true }) };
}

function withEnv(vars: Partial<Record<(typeof ENV_KEYS)[number], string>>) {
  const saved = new Map<string, string | undefined>();
  for (const key of ENV_KEYS) {
    saved.set(key, process.env[key]);
    delete process.env[key];
  }
  for (const [key, value] of Object.entries(vars)) {
    if (value !== undefined) process.env[key] = value;
  }
  return () => {
    for (const key of ENV_KEYS) {
      const value = saved.get(key);
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  };
}

const code = (data: string) => readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();

async function signIn(url: string, data: string): Promise<string> {
  const r = await fetch(`${url}/api/session`, {
    method: "POST", headers: H, body: JSON.stringify({ code: code(data) }),
  });
  assert.equal(r.status, 200);
  return r.headers.get("set-cookie")!.split(";")[0];
}

async function status(url: string, cookie: string | null): Promise<Response> {
  const headers: Record<string, string> = {};
  if (cookie) headers.cookie = cookie;
  return fetch(`${url}/api/chat`, { headers });
}

async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("server has no port");
  const port = address.port;
  await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  return port;
}

test("on when a model is named, without its address", async () => {
  const port = await freePort();
  const restoreEnv = withEnv({ AGNTI_MODEL: "fake-model", AGNTI_MODEL_URL: `http://127.0.0.1:${port}` });
  const t = tmp();
  let s: Running | undefined;
  try {
    s = await startServer({ dataDir: t.data, port: 0 });
    const cookie = await signIn(s.url, t.data);
    const res = await status(s.url, cookie);
    assert.equal(res.status, 200);
    const text = await res.text();
    assert.equal(text.includes("127.0.0.1"), false);
    assert.deepEqual(JSON.parse(text), { on: true, id: "local", model: "fake-model", limit: 8000, words: 8000, pictures: true, ais: [{ id: "local", name: "Local AI", notes: true, limit: 8000, words: 8000, pictures: true, web: false }] });
  } finally {
    if (s) await s.close();
    restoreEnv();
    t.done();
  }
});

test("off when no model is named", async () => {
  const restoreEnv = withEnv({});
  const t = tmp();
  let s: Running | undefined;
  try {
    s = await startServer({ dataDir: t.data, port: 0 });
    const cookie = await signIn(s.url, t.data);
    const res = await status(s.url, cookie);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { on: false, reason: `${ERROR_WORDS.off} AGNTI looks for it at http://127.0.0.1:11434.` });
  } finally {
    if (s) await s.close();
    restoreEnv();
    t.done();
  }
});

test("off when the address is outside this machine", async () => {
  const restoreEnv = withEnv({ AGNTI_MODEL: "fake-model", AGNTI_MODEL_URL: "http://example.com:11434" });
  const t = tmp();
  let s: Running | undefined;
  try {
    s = await startServer({ dataDir: t.data, port: 0 });
    const cookie = await signIn(s.url, t.data);
    const res = await status(s.url, cookie);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.on, false);
    assert.match(body.reason, /must point at this machine/);
  } finally {
    if (s) await s.close();
    restoreEnv();
    t.done();
  }
});

test("signed out gets 401", async () => {
  const restoreEnv = withEnv({});
  const t = tmp();
  let s: Running | undefined;
  try {
    s = await startServer({ dataDir: t.data, port: 0 });
    const res = await status(s.url, null);
    assert.equal(res.status, 401);
  } finally {
    if (s) await s.close();
    restoreEnv();
    t.done();
  }
});
