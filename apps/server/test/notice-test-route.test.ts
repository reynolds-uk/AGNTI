import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/index.ts";
import type { Running } from "../src/index.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
const PUSH_URL = "https://push.example/Abc_123-xyz";
const TEST_WORDS = "AGNTI can reach this device.";
const PRIVATE_NOTE = "Garden cladding costs 12.50 today.";

function tempDir(): string {
  return mkdtempSync(join(tmpdir(), "agnti-notice-test-"));
}

const codeIn = (data: string) => readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();

async function signIn(url: string, data: string): Promise<string> {
  const response = await fetch(`${url}/api/session`, {
    method: "POST",
    headers: H,
    body: JSON.stringify({ code: codeIn(data) }),
  });
  assert.equal(response.status, 200);
  return (response.headers.get("set-cookie") ?? "").split(";")[0];
}

async function withPushUrl<T>(value: string | undefined, fn: () => Promise<T>): Promise<T> {
  const previous = process.env.AGNTI_PUSH_URL;
  if (value === undefined) delete process.env.AGNTI_PUSH_URL;
  else process.env.AGNTI_PUSH_URL = value;
  try {
    return await fn();
  } finally {
    if (previous === undefined) delete process.env.AGNTI_PUSH_URL;
    else process.env.AGNTI_PUSH_URL = previous;
  }
}

type Sent = { url: string; init: RequestInit };

function capturePush(mode: "ok" | "down") {
  const sent: Sent[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url === PUSH_URL) {
      sent.push({ url, init: init ?? {} });
      if (mode === "down") throw new Error("network down");
      return new Response("", { status: 200 });
    }
    return original(input, init);
  }) as typeof fetch;
  return {
    sent,
    restore: () => {
      globalThis.fetch = original;
    },
  };
}

async function postTest(url: string, cookie?: string): Promise<Response> {
  const headers: Record<string, string> = { ...H };
  if (cookie !== undefined) headers.cookie = cookie;
  return fetch(`${url}/api/notify/test`, {
    method: "POST",
    headers,
    body: "{}",
  });
}

test("POST /api/notify/test sends one fixed notice and carries nothing from the record", async () => {
  const dir = tempDir();
  let server: Running | null = null;
  await withPushUrl(PUSH_URL, async () => {
    const push = capturePush("ok");
    try {
      server = await startServer({ dataDir: join(dir, "data"), port: 0 });
      const cookie = await signIn(server.url, join(dir, "data"));
      const saved = await fetch(`${server.url}/api/records`, {
        method: "POST",
        headers: { ...H, cookie },
        body: JSON.stringify({ kind: "note", text: PRIVATE_NOTE }),
      });
      assert.equal(saved.status, 201);

      const response = await postTest(server.url, cookie);
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), { sent: 1, failed: 0 });

      assert.equal(push.sent.length, 1);
      const call = push.sent[0];
      assert.equal(call.url, PUSH_URL);
      assert.equal(call.init.method, "POST");
      assert.equal(call.init.body, TEST_WORDS);
      const headers = new Headers(call.init.headers);
      assert.equal(headers.get("Title"), TEST_WORDS);
      assert.deepEqual([...headers.keys()], ["title"]);

      const raw = JSON.stringify({
        url: call.url,
        headers: Object.fromEntries(headers.entries()),
        body: call.init.body,
      });
      for (const word of ["Garden", "cladding", "12.50", "record"]) {
        assert.equal(raw.includes(word), false, word);
      }
    } finally {
      if (server) await server.close();
      push.restore();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

test("POST /api/notify/test with no push setting answers 200 with sent 0 and a plain reason", async () => {
  const dir = tempDir();
  let server: Running | null = null;
  await withPushUrl(undefined, async () => {
    const push = capturePush("ok");
    try {
      server = await startServer({ dataDir: join(dir, "data"), port: 0 });
      const cookie = await signIn(server.url, join(dir, "data"));
      const response = await postTest(server.url, cookie);
      assert.equal(response.status, 200);
      const body = (await response.json()) as { sent: number; failed: number; reason: string };
      assert.equal(body.sent, 0);
      assert.equal(body.failed, 0);
      assert.equal(typeof body.reason, "string");
      assert.match(body.reason, /^[A-Z].*\.$/);
      assert.equal(body.reason.includes("!"), false);
      assert.equal(push.sent.length, 0);
    } finally {
      if (server) await server.close();
      push.restore();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

test("POST /api/notify/test when the push endpoint is down reports one failure", async () => {
  const dir = tempDir();
  let server: Running | null = null;
  await withPushUrl(PUSH_URL, async () => {
    const push = capturePush("down");
    try {
      server = await startServer({ dataDir: join(dir, "data"), port: 0 });
      const cookie = await signIn(server.url, join(dir, "data"));
      const response = await postTest(server.url, cookie);
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), { sent: 0, failed: 1 });
      assert.equal(push.sent.length, 1);
    } finally {
      if (server) await server.close();
      push.restore();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

test("POST /api/notify/test refuses a second notice within 30 seconds and allows one at 30 seconds", async () => {
  const dir = tempDir();
  let server: Running | null = null;
  let clock = Date.parse("2026-12-25T09:00:00.000Z");
  await withPushUrl(PUSH_URL, async () => {
    const push = capturePush("ok");
    try {
      server = await startServer({
        dataDir: join(dir, "data"),
        port: 0,
        now: () => new Date(clock).toISOString(),
      });
      const cookie = await signIn(server.url, join(dir, "data"));

      const first = await postTest(server.url, cookie);
      assert.equal(first.status, 200);
      assert.deepEqual(await first.json(), { sent: 1, failed: 0 });
      assert.equal(push.sent.length, 1);

      const tooSoon = await postTest(server.url, cookie);
      assert.equal(tooSoon.status, 429);
      const refused = (await tooSoon.json()) as { error: string };
      assert.match(refused.error, /^[A-Z].*\.$/);
      assert.equal(refused.error.includes("!"), false);
      assert.equal(push.sent.length, 1);

      clock += 30_000;
      const later = await postTest(server.url, cookie);
      assert.equal(later.status, 200);
      assert.deepEqual(await later.json(), { sent: 1, failed: 0 });
      assert.equal(push.sent.length, 2);
    } finally {
      if (server) await server.close();
      push.restore();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

test("POST /api/notify/test is refused when signed out", async () => {
  const dir = tempDir();
  let server: Running | null = null;
  await withPushUrl(PUSH_URL, async () => {
    const push = capturePush("ok");
    try {
      server = await startServer({ dataDir: join(dir, "data"), port: 0 });
      const anonymous = await postTest(server.url);
      assert.equal(anonymous.status, 401);

      const cookie = await signIn(server.url, join(dir, "data"));
      const out = await fetch(`${server.url}/api/session`, {
        method: "DELETE",
        headers: { ...H, cookie },
        body: "{}",
      });
      assert.equal(out.status, 200);
      const afterOut = await postTest(server.url, cookie);
      assert.equal(afterOut.status, 401);
      assert.equal(push.sent.length, 0);
    } finally {
      if (server) await server.close();
      push.restore();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
