import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RecordStore } from "../src/index.ts";
import { handleChat, createChatState } from "../src/chat/route.ts";
import type { ChatState } from "../src/chat/route.ts";
import { ERROR_WORDS } from "../src/chat/events.ts";

function clock() {
  let t = Date.parse("2026-12-16T09:00:00Z");
  return () => new Date((t += 60_000)).toISOString();
}

async function startServer(
  handler: (req: IncomingMessage, res: ServerResponse) => void | Promise<void>,
) {
  const server = createServer((req, res) => {
    void handler(req, res);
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

async function startRoute(store: RecordStore, chat: ChatState) {
  return startServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    let body: Record<string, unknown> = {};
    try {
      body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>;
    } catch {
      body = {};
    }
    await handleChat({ req, store, sessionId: "session-1", chat }, body, res);
  });
}

async function ask(url: string, body: Record<string, unknown>) {
  const response = await fetch(`${url}/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: response.status, text: await response.text() };
}

interface ChatEvent {
  type: string;
  [key: string]: unknown;
}

function parseEvents(text: string): ChatEvent[] {
  return text
    .split("\n")
    .filter((line) => line.trim().length > 0)
    .map((line) => JSON.parse(line) as ChatEvent);
}

test("a question gets an answer and its sources", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "agnti-chat-direct-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const store = new RecordStore({ path: join(dir, "record.sqlite"), now: clock() });

  const model = await startServer(async (req, res) => {
    for await (const _ of req) {
      // Drain the request body; the test model ignores its contents.
    }
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    res.write(modelLine("The answer is here."));
    res.end("data: [DONE]\n\n");
  });
  t.after(() => model.close());

  const chat = createChatState({ AGNTI_MODEL: "test-model", AGNTI_MODEL_URL: model.url });
  const route = await startRoute(store, chat);
  t.after(() => route.close());

  const result = await ask(route.url, { question: "What did we decide?", conversationId: "conv-1" });
  assert.equal(result.status, 200);

  const events = parseEvents(result.text);
  const sources = events.find((event) => event.type === "sources");
  assert.ok(sources, "expected a sources event");
  assert.ok(Array.isArray(sources.sources), "expected sources to be a list");

  const answer = events
    .filter((event) => event.type === "delta")
    .map((event) => String(event.text))
    .join("");
  assert.equal(answer, "The answer is here.");
  assert.ok(events.some((event) => event.type === "done"), "expected a done event");
  assert.equal(events.some((event) => event.type === "error"), false);
});

test("the model being off gives the plain off answer", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "agnti-chat-direct-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const store = new RecordStore({ path: join(dir, "record.sqlite"), now: clock() });

  const chat = createChatState({});
  const route = await startRoute(store, chat);
  t.after(() => route.close());

  const result = await ask(route.url, { question: "What did we decide?", conversationId: "conv-1" });
  assert.equal(result.status, 200);

  const events = parseEvents(result.text);
  const error = events.find((event) => event.type === "error");
  assert.ok(error, "expected an error event");
  assert.equal(error.kind, "off");
  assert.equal(error.message, `${ERROR_WORDS.off} AGNTI looks for it at http://127.0.0.1:11434.`);
});

test("an empty question is refused", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "agnti-chat-direct-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const store = new RecordStore({ path: join(dir, "record.sqlite"), now: clock() });

  const chat = createChatState({});
  const route = await startRoute(store, chat);
  t.after(() => route.close());

  for (const question of ["", "   "]) {
    const result = await ask(route.url, { question, conversationId: "conv-1" });
    assert.equal(result.status, 400);
    const body = JSON.parse(result.text) as { error?: string };
    assert.ok(typeof body.error === "string" && body.error.includes("question"));
  }
});

test("a model that times out gives the timeout words", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "agnti-chat-direct-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const store = new RecordStore({ path: join(dir, "record.sqlite"), now: clock() });

  const model = await startServer(async (req, res) => {
    for await (const _ of req) {
      // Drain the request body and never answer, so the route's timeout fires.
    }
    void res;
  });
  t.after(() => model.close());

  const chat = createChatState({
    AGNTI_MODEL: "test-model",
    AGNTI_MODEL_URL: model.url,
    AGNTI_MODEL_TIMEOUT_MS: "1000",
  });
  const route = await startRoute(store, chat);
  t.after(() => route.close());

  const result = await ask(route.url, { question: "What did we decide?", conversationId: "conv-1" });
  assert.equal(result.status, 200);

  const events = parseEvents(result.text);
  const error = events.find((event) => event.type === "error");
  assert.ok(error, "expected an error event");
  assert.equal(error.kind, "timeout");
  assert.equal(error.message, ERROR_WORDS.timeout);
});
