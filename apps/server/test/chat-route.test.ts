import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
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

async function listen(handler: (req: IncomingMessage, res: ServerResponse, body: unknown) => void | Promise<void>) {
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    let body: unknown = null;
    try {
      body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    } catch {
      body = null;
    }
    await handler(req, res, body);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("server has no port");
  return {
    url: `http://127.0.0.1:${address.port}`,
    close: () => new Promise<void>((resolve, reject) => {
      if (!server.listening) return resolve();
      server.close((err) => (err ? reject(err) : resolve()));
      server.closeAllConnections();
    }),
  };
}

function modelLine(text: string): string {
  return `data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`;
}

async function ask(
  url: string,
  cookie: string | null,
  question: string,
  conversationId = "chat-1",
  opts: { headers?: Record<string, string>; signal?: AbortSignal; raw?: string } = {},
): Promise<Response> {
  const headers: Record<string, string> = { ...H, ...(opts.headers ?? {}) };
  if (cookie) headers.cookie = cookie;
  return fetch(`${url}/api/chat`, {
    method: "POST",
    headers,
    body: opts.raw ?? JSON.stringify({ question, conversationId }),
    signal: opts.signal,
  });
}

async function events(res: Response): Promise<any[]> {
  const text = await res.text();
  return text.split("\n").filter((line) => line.trim()).map((line) => JSON.parse(line));
}

test("asks with sources first, streamed deltas, and done with only offered citations", async () => {
  const seen: unknown[] = [];
  const fake = await listen((_req, res, body) => {
    seen.push(body);
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    res.write(modelLine("The roof is "));
    res.write(modelLine("cedar [1] "));
    res.write(modelLine("and not [9]."));
    res.write("data: [DONE]\n\n");
    res.end();
  });
  const restoreEnv = withEnv({ AGNTI_MODEL: "fake-model", AGNTI_MODEL_URL: fake.url });
  const t = tmp();
  let s: Running | undefined;
  try {
    s = await startServer({ dataDir: t.data, port: 0 });
    const cookie = await signIn(s.url, t.data);
    for (const text of ["The roof is cedar.", "The roof gutters are copper."]) {
      const saved = await fetch(`${s.url}/api/records`, {
        method: "POST", headers: { ...H, cookie }, body: JSON.stringify({ kind: "note", text }),
      });
      assert.equal(saved.status, 201);
    }

    const res = await ask(s.url, cookie, "What about the roof?");
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("content-type"), "application/x-ndjson");
    const got = await events(res);

    assert.equal(got[0].type, "sources");
    assert.ok(got[0].sources.length >= 1);
    for (const source of got[0].sources) assert.ok(source.at, "each source carries its saved date");
    assert.equal(got[got.length - 1].type, "done");
    const deltas = got.slice(1, -1);
    assert.ok(deltas.length >= 1);
    for (const event of deltas) assert.equal(event.type, "delta");
    const answer = deltas.map((event) => event.text).join("");
    assert.equal(answer, "The roof is cedar [1] and not [9].");
    assert.deepEqual(got[got.length - 1].used, [1]);

    // W8: the earlier turn is kept bare and with no citations.
    const second = await ask(s.url, cookie, "What about the roof again?", "chat-1");
    assert.equal((await events(second)).at(-1).type, "done");
    const secondRequest = seen[1] as { messages: { role: string; content: string }[] };
    const assistant = secondRequest.messages.find((m) => m.role === "assistant");
    assert.ok(assistant);
    assert.doesNotMatch(assistant.content, /\[\d+\]/);
    const user = secondRequest.messages.filter((m) => m.role === "user").at(-1);
    assert.equal(user?.content.endsWith("Question: What about the roof again?"), true);
  } finally {
    if (s) await s.close();
    await fake.close();
    restoreEnv();
    t.done();
  }
});

test("off when no model is named or the address is outside this machine, and other routes still answer", async () => {
  const t = tmp();
  let s: Running | undefined;
  let restoreEnv = withEnv({});
  try {
    s = await startServer({ dataDir: t.data, port: 0 });
    let cookie = await signIn(s.url, t.data);
    const noModel = await ask(s.url, cookie, "hello");
    assert.equal(noModel.status, 200);
    const noModelEvents = await events(noModel);
    assert.equal(noModelEvents.length, 1);
    assert.equal(noModelEvents[0].type, "error");
    assert.equal(noModelEvents[0].kind, "off");
    assert.equal((await fetch(`${s.url}/api/health`)).status, 200);
    await s.close();
    s = undefined;

    const t2 = tmp();
    restoreEnv = withEnv({ AGNTI_MODEL: "fake-model", AGNTI_MODEL_URL: "http://example.com:11434" });
    try {
      s = await startServer({ dataDir: t2.data, port: 0 });
      cookie = await signIn(s.url, t2.data);
      const badAddress = await ask(s.url, cookie, "hello");
      const badEvents = await events(badAddress);
      assert.equal(badEvents[0].type, "error");
      assert.equal(badEvents[0].kind, "off");
      assert.match(badEvents[0].message, /this machine/);
      const health = await fetch(`${s.url}/api/health`);
      assert.equal(health.status, 200);
      assert.deepEqual(await health.json(), { ok: true, schema: 12, record: "ok" });
      await s.close();
      s = undefined;
    } finally {
      restoreEnv();
      t2.done();
    }
  } finally {
    if (s) await s.close();
    t.done();
  }
});

test("unreachable when the model server is closed", async () => {
  const fake = await listen((_req, res) => { res.end(); });
  const url = fake.url;
  await fake.close();
  const restoreEnv = withEnv({ AGNTI_MODEL: "fake-model", AGNTI_MODEL_URL: url });
  const t = tmp();
  let s: Running | undefined;
  try {
    s = await startServer({ dataDir: t.data, port: 0 });
    const cookie = await signIn(s.url, t.data);
    const got = await events(await ask(s.url, cookie, "hello"));
    assert.equal(got[0].type, "sources");
    assert.deepEqual(got.at(-1), { type: "error", kind: "unreachable", message: ERROR_WORDS.unreachable });
  } finally {
    if (s) await s.close();
    restoreEnv();
    t.done();
  }
});

test("one answer at a time: busy while writing, free after it ends", async () => {
  let calls = 0;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  let started!: () => void;
  const firstStarted = new Promise<void>((resolve) => { started = resolve; });
  const fake = await listen(async (_req, res) => {
    calls++;
    res.on("error", () => {});
    if (calls === 1) {
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.write(modelLine("One "));
      started();
      await gate;
      res.write(modelLine("answer [1]."));
      res.write("data: [DONE]\n\n");
      res.end();
    } else {
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.write(modelLine("Second answer [1]."));
      res.write("data: [DONE]\n\n");
      res.end();
    }
  });
  const restoreEnv = withEnv({ AGNTI_MODEL: "fake-model", AGNTI_MODEL_URL: fake.url });
  const t = tmp();
  let s: Running | undefined;
  try {
    s = await startServer({ dataDir: t.data, port: 0 });
    const cookie = await signIn(s.url, t.data);
    const first = await ask(s.url, cookie, "first question", "chat-a");
    await firstStarted;
    const second = await ask(s.url, cookie, "second question", "chat-a");
    const secondEvents = await events(second);
    assert.deepEqual(secondEvents, [{ type: "error", kind: "busy", message: ERROR_WORDS.busy }]);
    release();
    const firstEvents = await events(first);
    assert.equal(firstEvents.at(-1).type, "done");

    const third = await ask(s.url, cookie, "third question", "chat-b");
    const thirdEvents = await events(third);
    assert.equal(thirdEvents.at(-1).type, "done");
  } finally {
    release();
    if (s) await s.close();
    await fake.close();
    restoreEnv();
    t.done();
  }
});

test("a client disconnect aborts the model call and frees the chat", async () => {
  let calls = 0;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  let started!: () => void;
  const firstStarted = new Promise<void>((resolve) => { started = resolve; });
  const fake = await listen(async (_req, res) => {
    calls++;
    res.on("error", () => {});
    if (calls === 1) {
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.write(modelLine("One "));
      started();
      await gate;
      if (!res.destroyed) { res.write("data: [DONE]\n\n"); res.end(); }
    } else {
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.write(modelLine("After disconnect [1]."));
      res.write("data: [DONE]\n\n");
      res.end();
    }
  });
  const restoreEnv = withEnv({ AGNTI_MODEL: "fake-model", AGNTI_MODEL_URL: fake.url });
  const t = tmp();
  let s: Running | undefined;
  try {
    s = await startServer({ dataDir: t.data, port: 0 });
    const cookie = await signIn(s.url, t.data);
    const control = new AbortController();
    const first = await ask(s.url, cookie, "long question", "chat-d", { signal: control.signal });
    const reading = first.text().catch(() => {});
    await firstStarted;
    control.abort();
    await reading;
    // The server may take a moment to run its finally block.
    let freed = false;
    for (let i = 0; i < 60; i++) {
      const got = await events(await ask(s.url, cookie, "after?", "chat-d"));
      if (got.at(-1)?.type === "done") { freed = true; break; }
      await new Promise((r) => setTimeout(r, 20));
    }
    assert.equal(freed, true, "chat is free again after the client disconnects");
    release();
  } finally {
    release();
    if (s) await s.close();
    await fake.close();
    restoreEnv();
    t.done();
  }
});

test("chat needs a session and the app header, and refuses a 20 KB body", async () => {
  const restoreEnv = withEnv({});
  const t = tmp();
  let s: Running | undefined;
  try {
    s = await startServer({ dataDir: t.data, port: 0 });
    assert.equal((await ask(s.url, null, "hello")).status, 401);
    const cookie = await signIn(s.url, t.data);
    const noHeader = await ask(s.url, cookie, "hello", "chat-1", { headers: { "X-AGNTI": "" } });
    assert.equal(noHeader.status, 403);

    const huge = JSON.stringify({ question: "x".repeat(21_000), conversationId: "chat-1" });
    assert.ok(Buffer.byteLength(huge) > 20 * 1024);
    const refused = await ask(s.url, cookie, "", "chat-1", { raw: huge });
    assert.equal(refused.status, 400);
    assert.match((await refused.json()).error, /too large/);

    const empty = await ask(s.url, cookie, "   ");
    assert.equal(empty.status, 400);
    const badId = await ask(s.url, cookie, "hello", "bad id!");
    assert.equal(badId.status, 400);
  } finally {
    if (s) await s.close();
    restoreEnv();
    t.done();
  }
});
