import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import { EventEmitter } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/index.ts";
import type { Running } from "../src/index.ts";
import { handleChat, createChatState } from "../src/chat/route.ts";
import { ERROR_WORDS } from "../src/chat/events.ts";
import { LOCAL_MAX_QUESTION as MAX_QUESTION } from "../src/chat/prompt.ts";
import { RecordStore } from "../src/record/record.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
const ENV_KEYS = [
  "AGNTI_MODEL", "AGNTI_MODEL_URL", "AGNTI_MODEL_TIMEOUT_MS",
  "AGNTI_MODEL_MAX_TOKENS", "AGNTI_CONTEXT_WORDS",
] as const;
type EnvKey = (typeof ENV_KEYS)[number];

interface Cleanup {
  after(fn: () => void | Promise<void>): void;
}

function withEnv(vars: Partial<Record<EnvKey, string>>) {
  const saved = new Map<EnvKey, string | undefined>();
  for (const key of ENV_KEYS) {
    saved.set(key, process.env[key]);
    delete process.env[key];
  }
  for (const [key, value] of Object.entries(vars)) {
    if (value !== undefined) process.env[key as EnvKey] = value;
  }
  return () => {
    for (const key of ENV_KEYS) {
      const value = saved.get(key);
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  };
}

const signInCode = (data: string) => readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();

async function signIn(url: string, data: string): Promise<string> {
  const res = await fetch(`${url}/api/session`, {
    method: "POST", headers: H, body: JSON.stringify({ code: signInCode(data) }),
  });
  assert.equal(res.status, 200);
  return res.headers.get("set-cookie")!.split(";")[0];
}

async function listen(handler: (req: IncomingMessage, res: ServerResponse) => void | Promise<void>) {
  const server = createServer((req, res) => {
    void Promise.resolve().then(() => handler(req, res)).catch(() => {
      if (!res.headersSent) res.writeHead(500);
      if (!res.writableEnded) res.end();
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("server has no port");
  return {
    url: `http://127.0.0.1:${address.port}`,
    close: () => new Promise<void>((resolve, reject) => {
      if (!server.listening) {
        resolve();
        return;
      }
      server.close((err) => (err ? reject(err) : resolve()));
      server.closeAllConnections();
    }),
  };
}

async function modelServer(
  handler: (body: unknown, req: IncomingMessage, res: ServerResponse) => void | Promise<void>,
) {
  return listen(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    let body: unknown = null;
    try {
      body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    } catch {
      body = null;
    }
    await handler(body, req, res);
  });
}

function modelLine(text: string): string {
  return `data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`;
}

async function answeringModel(text: string) {
  return modelServer((_body, _req, res) => {
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    res.write(modelLine(text));
    res.end("data: [DONE]\n\n");
  });
}

async function startApp(t: Cleanup, vars: Partial<Record<EnvKey, string>> = {}) {
  const dir = mkdtempSync(join(tmpdir(), "agnti-chat-route-edges-"));
  const data = join(dir, "data");
  const restore = withEnv(vars);
  let running: Running;
  try {
    running = await startServer({ dataDir: data, port: 0 });
  } catch (e) {
    restore();
    rmSync(dir, { recursive: true, force: true });
    throw e;
  }
  t.after(async () => {
    await running.close();
    restore();
    rmSync(dir, { recursive: true, force: true });
  });
  const cookie = await signIn(running.url, data);
  return { url: running.url, cookie, data, server: running };
}

async function ask(
  url: string,
  cookie: string | null,
  body: Record<string, unknown>,
  opts: { headers?: Record<string, string>; signal?: AbortSignal; raw?: string } = {},
) {
  const headers: Record<string, string> = { ...H, ...(opts.headers ?? {}) };
  if (cookie) headers.cookie = cookie;
  return fetch(`${url}/api/chat`, {
    method: "POST",
    headers,
    body: opts.raw ?? JSON.stringify(body),
    signal: opts.signal,
  });
}

async function readEvents(res: Response): Promise<Array<Record<string, any>>> {
  const text = await res.text();
  return text
    .split("\n")
    .filter((line) => line.trim().length > 0)
    .map((line) => JSON.parse(line) as Record<string, any>)
    // The question's own number comes first; chat-conversations.test.ts looks at it.
    .filter((event) => event.type !== "turn");
}

function captureResponse() {
  const out = { status: 0, body: "" };
  const res = {
    headersSent: false,
    writableEnded: false,
    destroyed: false,
    writeHead(status: number, _headers?: Record<string, string>) {
      out.status = status;
      this.headersSent = true;
      void _headers;
    },
    write(chunk: unknown) {
      out.body += String(chunk);
      return true;
    },
    end(chunk?: unknown) {
      if (chunk !== undefined) out.body += String(chunk);
      this.writableEnded = true;
    },
    on() {
      return this;
    },
    off() {
      return this;
    },
  };
  return { out, res };
}

async function deadUrl(): Promise<string> {
  // Port 2 is given to no program. One that was just let go could be taken by another test before it is asked.
  return "http://127.0.0.1:2";
}

test("empty input, only spaces and missing fields are refused with a plain 400", async (t) => {
  const store = new RecordStore({ path: ":memory:" });
  t.after(() => store.close());
  const chat = createChatState({});
  const bodies = [
    { question: "", conversationId: "chat-1" },
    { question: "   ", conversationId: "chat-1" },
    { question: "\t\n  \r", conversationId: "chat-1" },
    { conversationId: "chat-1" },
    { question: "hello" },
    { question: "hello", conversationId: "" },
    { question: "hello", conversationId: "has space" },
    { question: "hello", conversationId: "x".repeat(65) },
    { question: "hello", conversationId: "__proto__" },
  ];
  for (const body of bodies) {
    const { out, res } = captureResponse();
    await handleChat(
      { req: {} as IncomingMessage, store, chat },
      body,
      res as unknown as ServerResponse,
    );
    assert.equal(out.status, 400, JSON.stringify(body));
    const parsed = JSON.parse(out.body) as { error?: unknown };
    assert.equal(typeof parsed.error, "string");
    assert.ok((parsed.error as string).length > 0);
    assert.equal(out.body.includes("\n"), false);
  }
});

// Fault: reading question and conversationId straight from the body threw on null, hostile getters and revoked proxies, accepted inherited fields and ignored unexpected fields.
test("wrong types, missing fields, inherited fields and hostile bodies give a plain 400 without throwing", async (t) => {
  const store = new RecordStore({ path: ":memory:" });
  t.after(() => store.close());
  const chat = createChatState({});
  const hostileQuestion = {
    conversationId: "chat-1",
    get question(): never {
      throw new Error("question read");
    },
  };
  const hostileConversation = {
    question: "hello",
    get conversationId(): never {
      throw new Error("conversation read");
    },
  };
  const { proxy, revoke } = Proxy.revocable({ question: "hello", conversationId: "chat-1" }, {});
  revoke();
  const inherited = Object.create({ question: "hello", conversationId: "chat-1" });
  const protoBody = JSON.parse(
    '{"question":"hello","conversationId":"chat-1","__proto__":{"polluted":true}}',
  );

  const bodies: Array<[string, unknown]> = [
    ["null", null],
    ["undefined", undefined],
    ["number", 42],
    ["boolean", true],
    ["text", "hello"],
    ["symbol", Symbol("body")],
    ["function", () => "hello"],
    ["array", ["hello", "chat-1"]],
    ["empty", {}],
    ["null question", { question: null, conversationId: "chat-1" }],
    ["number question", { question: 42, conversationId: "chat-1" }],
    ["list question", { question: ["hello"], conversationId: "chat-1" }],
    ["object question", { question: { text: "hello" }, conversationId: "chat-1" }],
    ["boolean question", { question: true, conversationId: "chat-1" }],
    ["wrapped question", { question: new String("hello"), conversationId: "chat-1" }],
    ["null conversation", { question: "hello", conversationId: null }],
    ["number conversation", { question: "hello", conversationId: 42 }],
    ["list conversation", { question: "hello", conversationId: ["chat-1"] }],
    ["hostile question", hostileQuestion],
    ["hostile conversation", hostileConversation],
    ["revoked proxy", proxy],
    ["inherited fields", inherited],
    ["extra field", { question: "hello", conversationId: "chat-1", extra: true }],
    ["toString key", { question: "hello", conversationId: "chat-1", toString: "x" }],
    ["__proto__ key", protoBody],
  ];

  for (const [label, body] of bodies) {
    const { out, res } = captureResponse();
    let threw = false;
    try {
      await handleChat(
        { req: {} as IncomingMessage, store, chat },
        body,
        res as unknown as ServerResponse,
      );
    } catch {
      threw = true;
    }
    assert.equal(threw, false, label);
    assert.equal(out.status, 400, label);
    const parsed = JSON.parse(out.body) as { error?: unknown };
    assert.equal(typeof parsed.error, "string", label);
    assert.ok((parsed.error as string).length > 0, label);
    assert.equal(out.body.includes("\n"), false, label);
    if (label === "__proto__ key") {
      assert.equal(({} as Record<string, unknown>).polluted, undefined);
    }
  }
});

test("a question at the limit is accepted with surrounding spaces and one past it is refused", async (t) => {
  const model = await answeringModel("Ready.");
  t.after(() => model.close());
  const app = await startApp(t, { AGNTI_MODEL: "edge-model", AGNTI_MODEL_URL: model.url });

  const atLimit = await ask(app.url, app.cookie, {
    question: "q".repeat(MAX_QUESTION),
    conversationId: "chat-at",
  });
  assert.equal(atLimit.status, 200);
  const atEvents = await readEvents(atLimit);
  assert.equal(atEvents[0].type, "sources");
  assert.equal(atEvents.at(-1)?.type, "done");

  const padded = await ask(app.url, app.cookie, {
    question: `   ${"q".repeat(MAX_QUESTION)}   `,
    conversationId: "chat-padded",
  });
  assert.equal(padded.status, 200);
  const paddedEvents = await readEvents(padded);
  assert.equal(paddedEvents.at(-1)?.type, "done");

  const onePast = await ask(app.url, app.cookie, {
    question: "q".repeat(MAX_QUESTION + 1),
    conversationId: "chat-past",
  });
  assert.equal(onePast.status, 400);
  const body = (await onePast.json()) as { error?: string };
  assert.match(body.error ?? "", /8,000 characters, or choose another AI/);
});

test("a signed-out caller gets 401 and a signed-in caller without the app header gets 403", async (t) => {
  const app = await startApp(t, {});
  const payload = JSON.stringify({ question: "hello", conversationId: "chat-1" });

  const signedOut = await fetch(`${app.url}/api/chat`, {
    method: "POST", headers: H, body: payload,
  });
  assert.equal(signedOut.status, 401);

  const noHeader = await fetch(`${app.url}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json", cookie: app.cookie },
    body: payload,
  });
  assert.equal(noHeader.status, 403);
});

test("no body, a body that is not JSON and a body that is not an object get a plain 400", async (t) => {
  const app = await startApp(t, {});

  const noBody = await fetch(`${app.url}/api/chat`, {
    method: "POST",
    headers: { "X-AGNTI": "1", "Content-Type": "application/json", cookie: app.cookie },
  });
  assert.equal(noBody.status, 400);
  const noBodyJson = (await noBody.json()) as { error?: unknown };
  assert.equal(typeof noBodyJson.error, "string");
  assert.ok((noBodyJson.error as string).length > 0);

  for (const raw of ["not json", "{broken", "[1,2]", "null", "42", '"text"']) {
    const res = await fetch(`${app.url}/api/chat`, {
      method: "POST",
      headers: { ...H, cookie: app.cookie },
      body: raw,
    });
    assert.equal(res.status, 400, raw);
    const parsed = (await res.json()) as { error?: unknown };
    assert.equal(typeof parsed.error, "string", raw);
    assert.ok((parsed.error as string).length > 0, raw);
    assert.match(parsed.error as string, /send /, raw);
  }
});

test("unexpected fields including toString and __proto__ are refused without polluting objects", async (t) => {
  const app = await startApp(t, {});
  const bodies = [
    JSON.stringify({ question: "hello", conversationId: "chat-1", extra: true }),
    JSON.stringify({ question: "hello", conversationId: "chat-1", toString: "x" }),
    '{"question":"hello","conversationId":"chat-1","__proto__":{"polluted":true}}',
  ];
  for (const raw of bodies) {
    const res = await ask(app.url, app.cookie, {}, { raw });
    assert.equal(res.status, 400);
    const parsed = (await res.json()) as { error?: string };
    assert.equal(parsed.error, "unexpected field");
  }
  assert.equal(({} as Record<string, unknown>).polluted, undefined);
});

test("names such as toString and __proto__ as conversation ids and question text are handled safely", async (t) => {
  const seen: string[] = [];
  const model = await modelServer((body, _req, res) => {
    const messages = (body as { messages?: Array<{ role: string; content: string }> }).messages ?? [];
    seen.push(messages.at(-1)?.content ?? "");
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    res.write(modelLine("Safe answer."));
    res.end("data: [DONE]\n\n");
  });
  t.after(() => model.close());
  const app = await startApp(t, { AGNTI_MODEL: "edge-model", AGNTI_MODEL_URL: model.url });

  for (const conversationId of ["toString", "constructor", "hasOwnProperty"]) {
    const res = await ask(app.url, app.cookie, {
      question: "What about __proto__ and toString?",
      conversationId,
    });
    assert.equal(res.status, 200, conversationId);
    const events = await readEvents(res);
    assert.equal(events.at(-1)?.type, "done", conversationId);
  }
  assert.equal(seen.length, 3);
  for (const message of seen) assert.ok(message.includes("__proto__ and toString"));

  const refused = await ask(app.url, app.cookie, {
    question: "hello", conversationId: "__proto__",
  });
  assert.equal(refused.status, 400);
  assert.equal(({} as Record<string, unknown>).polluted, undefined);
});

test("quotes, emoji and non-English letters round trip through the model request and events", async (t) => {
  const noteText = 'He said "café" — 日本語 and \'Привет\' 🙂';
  const question = 'What about "café" — 日本語 Привет 🙂?';
  const answer = 'The note says "café" — 日本語 Привет 🙂 [1].';
  const seen: string[] = [];
  const model = await modelServer((body, _req, res) => {
    const messages = (body as { messages?: Array<{ role: string; content: string }> }).messages ?? [];
    seen.push(messages.at(-1)?.content ?? "");
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    res.write(modelLine(answer));
    res.end("data: [DONE]\n\n");
  });
  t.after(() => model.close());
  const app = await startApp(t, { AGNTI_MODEL: "edge-model", AGNTI_MODEL_URL: model.url });

  const sourceId = app.server.store.addSource({
    kind: "conversation", title: "Edge chat", content: "café note",
  });
  app.server.store.save({ kind: "note", text: noteText, origin: "said", sourceId });

  const res = await ask(app.url, app.cookie, { question, conversationId: "chat-text" });
  assert.equal(res.status, 200);
  const events = await readEvents(res);
  assert.equal(seen.length, 1);
  assert.ok(seen[0].includes(question));
  assert.ok(seen[0].includes(noteText));
  assert.equal(events[0].type, "sources");
  const sources = events[0].sources as Array<{ text?: string }>;
  assert.ok(sources.some((source) => source.text === noteText));
  const text = events
    .filter((event) => event.type === "delta")
    .map((event) => String(event.text))
    .join("");
  assert.equal(text, answer);
  assert.deepEqual(events.at(-1), { type: "done", used: [1] });
});

test("repeated calls give the same answer and events", async (t) => {
  const model = await answeringModel("Same answer [1].");
  t.after(() => model.close());
  const app = await startApp(t, { AGNTI_MODEL: "edge-model", AGNTI_MODEL_URL: model.url });
  const sourceId = app.server.store.addSource({
    kind: "conversation", title: "Edge chat", content: "roof",
  });
  app.server.store.save({ kind: "note", text: "The roof is cedar.", origin: "said", sourceId });

  const askOnce = async (conversationId: string) => {
    const res = await ask(app.url, app.cookie, {
      question: "What about the roof?", conversationId,
    });
    assert.equal(res.status, 200);
    return readEvents(res);
  };

  const first = await askOnce("chat-repeat");
  const second = await askOnce("chat-repeat");
  const third = await askOnce("chat-other");
  assert.deepEqual(second, first);
  assert.deepEqual(third, first);
  assert.deepEqual(first.at(-1), { type: "done", used: [1] });
});

test("chat off gives the off error with plain words", async (t) => {
  const app = await startApp(t, {});
  const res = await ask(app.url, app.cookie, { question: "hello", conversationId: "chat-off" });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("content-type"), "application/x-ndjson");
  const events = await readEvents(res);
  assert.deepEqual(events, [{ type: "error", kind: "off", message: `${ERROR_WORDS.off} AGNTI looks for it at http://127.0.0.1:11434.` }]);
});

test("an unreachable model gives the unreachable error with plain words", async (t) => {
  const url = await deadUrl();
  const app = await startApp(t, { AGNTI_MODEL: "edge-model", AGNTI_MODEL_URL: url });
  const res = await ask(app.url, app.cookie, { question: "hello", conversationId: "chat-dead" });
  assert.equal(res.status, 200);
  const events = await readEvents(res);
  assert.equal(events[0].type, "sources");
  assert.deepEqual(events.at(-1), {
    type: "error", kind: "unreachable", message: ERROR_WORDS.unreachable,
  });
});

test("a model that refuses gives the refused error with plain words", async (t) => {
  const model = await modelServer((_body, _req, res) => {
    res.writeHead(503, { "Content-Type": "application/json" });
    res.end('{"error":"busy"}');
  });
  t.after(() => model.close());
  const app = await startApp(t, { AGNTI_MODEL: "edge-model", AGNTI_MODEL_URL: model.url });
  const res = await ask(app.url, app.cookie, { question: "hello", conversationId: "chat-refused" });
  assert.equal(res.status, 200);
  const events = await readEvents(res);
  assert.equal(events[0].type, "sources");
  assert.deepEqual(events.at(-1), {
    type: "error", kind: "refused", message: ERROR_WORDS.refused,
  });
  assert.equal(events.some((event) => event.type === "done"), false);
});

test("a model that times out gives the timeout error with plain words", async (t) => {
  const model = await modelServer((_body, _req, res) => {
    res.on("error", () => {});
    res.writeHead(200, { "Content-Type": "text/event-stream" });
  });
  t.after(() => model.close());
  const app = await startApp(t, {
    AGNTI_MODEL: "edge-model",
    AGNTI_MODEL_URL: model.url,
    AGNTI_MODEL_TIMEOUT_MS: "1000",
  });
  const res = await ask(app.url, app.cookie, { question: "hello", conversationId: "chat-timeout" });
  assert.equal(res.status, 200);
  const events = await readEvents(res);
  assert.equal(events[0].type, "sources");
  assert.deepEqual(events.at(-1), {
    type: "error", kind: "timeout", message: ERROR_WORDS.timeout,
  });
  assert.equal(events.some((event) => event.type === "done"), false);
});

test("a model that answers with an empty reply gives the bad-reply error with plain words", async (t) => {
  const model = await modelServer((_body, _req, res) => {
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    res.end();
  });
  t.after(() => model.close());
  const app = await startApp(t, { AGNTI_MODEL: "edge-model", AGNTI_MODEL_URL: model.url });
  const res = await ask(app.url, app.cookie, { question: "hello", conversationId: "chat-empty" });
  assert.equal(res.status, 200);
  const events = await readEvents(res);
  assert.equal(events[0].type, "sources");
  assert.deepEqual(events.at(-1), {
    type: "error", kind: "bad-reply", message: ERROR_WORDS["bad-reply"],
  });
});

test("a malformed model line gives the bad-reply error with plain words", async (t) => {
  const model = await modelServer((_body, _req, res) => {
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    res.end("data: this is not JSON\n\n");
  });
  t.after(() => model.close());
  const app = await startApp(t, { AGNTI_MODEL: "edge-model", AGNTI_MODEL_URL: model.url });
  const res = await ask(app.url, app.cookie, { question: "hello", conversationId: "chat-bad" });
  assert.equal(res.status, 200);
  const events = await readEvents(res);
  assert.equal(events[0].type, "sources");
  assert.deepEqual(events.at(-1), {
    type: "error", kind: "bad-reply", message: ERROR_WORDS["bad-reply"],
  });
});

test("a model that sends done with no words ends cleanly with done and no deltas", async (t) => {
  const model = await modelServer((_body, _req, res) => {
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    res.end("data: [DONE]\n\n");
  });
  t.after(() => model.close());
  const app = await startApp(t, { AGNTI_MODEL: "edge-model", AGNTI_MODEL_URL: model.url });
  const res = await ask(app.url, app.cookie, { question: "hello", conversationId: "chat-done" });
  assert.equal(res.status, 200);
  const events = await readEvents(res);
  assert.equal(events[0].type, "sources");
  assert.equal(events.some((event) => event.type === "delta"), false);
  assert.deepEqual(events.at(-1), { type: "done", used: [] });
});

test("two questions at once from one person refuse the second as busy and free chat after the first", async (t) => {
  let calls = 0;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  let startedResolve!: () => void;
  const started = new Promise<void>((resolve) => { startedResolve = resolve; });
  const model = await modelServer(async (_body, _req, res) => {
    calls += 1;
    res.on("error", () => {});
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    if (calls === 1) {
      res.write(modelLine("First "));
      startedResolve();
      await gate;
      res.write(modelLine("answer."));
      res.end("data: [DONE]\n\n");
    } else {
      res.write(modelLine("Next answer."));
      res.end("data: [DONE]\n\n");
    }
  });
  t.after(() => model.close());
  const app = await startApp(t, { AGNTI_MODEL: "edge-model", AGNTI_MODEL_URL: model.url });

  try {
    const first = await ask(app.url, app.cookie, {
      question: "first question", conversationId: "chat-busy",
    });
    await started;
    const second = await ask(app.url, app.cookie, {
      question: "second question", conversationId: "chat-busy",
    });
    const secondEvents = await readEvents(second);
    assert.deepEqual(secondEvents, [
      { type: "error", kind: "busy", message: ERROR_WORDS.busy, other: "chat-busy" },
    ]);

    release();
    const firstEvents = await readEvents(first);
    assert.equal(firstEvents.at(-1)?.type, "done");

    const third = await ask(app.url, app.cookie, {
      question: "third question", conversationId: "chat-busy",
    });
    const thirdEvents = await readEvents(third);
    assert.equal(thirdEvents.at(-1)?.type, "done");
  } finally {
    release();
  }
});

test("a caller going away mid-answer is written to no more, and the answer goes on and is kept", async (t) => {
  const model = await modelServer((_body, _req, res) => {
    res.on("error", () => {});
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    res.write(modelLine("First piece. "));
    res.end(modelLine("And the rest.") + "data: [DONE]\n\n");
  });
  t.after(() => model.close());
  const store = new RecordStore({ path: ":memory:" });
  t.after(() => store.close());
  const chat = createChatState({
    AGNTI_MODEL: "edge-model",
    AGNTI_MODEL_URL: model.url,
    AGNTI_MODEL_TIMEOUT_MS: "5000",
  });

  const writes: string[] = [];
  let writesAfterGone = 0;
  const req = Object.assign(new EventEmitter(), { socket: { destroyed: false } });
  const res = Object.assign(new EventEmitter(), {
    headersSent: false,
    writableEnded: false,
    destroyed: false,
    writeHead(_status: number) {
      this.headersSent = true;
    },
    write(chunk: unknown) {
      if (this.destroyed) writesAfterGone += 1;
      const line = String(chunk);
      writes.push(line);
      if (line.includes('"type":"delta"')) {
        this.destroyed = true;
        this.emit("close");
      }
      return true;
    },
    end(chunk?: unknown) {
      if (chunk !== undefined) writes.push(String(chunk));
      this.writableEnded = true;
    },
  });

  await handleChat(
    { req: req as unknown as IncomingMessage, store, chat },
    { question: "Hello?", conversationId: "chat-gone" },
    res as unknown as ServerResponse,
  );

  assert.equal(chat.busy, false);
  assert.equal(writesAfterGone, 0);
  const types = writes.map((line) => {
    assert.equal(line.endsWith("\n"), true);
    return (JSON.parse(line) as { type?: string }).type;
  });
  assert.deepEqual(types, ["turn", "sources", "delta"]);
  const [turn] = chat.kept!.turns("chat-gone");
  assert.equal(turn.state, "done");
  assert.equal(turn.answer, "First piece. And the rest.");
});

test("a record read failure gives a plain 500 and frees the chat", async (t) => {
  const store = {
    search() {
      throw new Error("record broke");
    },
    get() {
      throw new Error("record broke");
    },
  } as unknown as RecordStore;
  const chat = createChatState({ AGNTI_MODEL: "edge-model" });
  const { out, res } = captureResponse();
  await assert.doesNotReject(
    handleChat(
      { req: {} as IncomingMessage, store, chat },
      { question: "Hello?", conversationId: "chat-broken" },
      res as unknown as ServerResponse,
    ),
  );
  assert.equal(out.status, 500);
  assert.deepEqual(JSON.parse(out.body), { error: "something went wrong" });
  assert.equal(chat.busy, false);
});
