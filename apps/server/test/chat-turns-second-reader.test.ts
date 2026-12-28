// T91-09: a second reader on the turns Chat keeps between questions.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/index.ts";
import type { Running } from "../src/index.ts";
import { Turns } from "../src/chat/turns.ts";
import { buildMessages } from "../src/chat/prompt.ts";
import type { ChatMessage } from "../src/chat/prompt.ts";
import type { ContextPack } from "../src/record/context.ts";
import { createChatState } from "../src/chat/route.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
const NOW = "2026-12-28T09:00:00.000Z";
const ENV_KEYS = [
  "AGNTI_MODEL", "AGNTI_MODEL_URL", "AGNTI_MODEL_TIMEOUT_MS",
  "AGNTI_MODEL_MAX_TOKENS", "AGNTI_CONTEXT_WORDS",
] as const;

type T = { after: (fn: () => void | Promise<void>) => void };

interface PromptMessage {
  role: string;
  content: string;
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

function modelLine(text: string): string {
  return `data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`;
}

async function listen(handler: (req: IncomingMessage, res: ServerResponse) => void | Promise<void>) {
  const sockets = new Set<any>();
  const server = createServer((req, res) => {
    void Promise.resolve().then(() => handler(req, res)).catch(() => {
      if (!res.headersSent) res.writeHead(500);
      if (!res.writableEnded) res.end();
    });
  });
  server.on("connection", (socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("stand-in has no port");
  return {
    url: `http://127.0.0.1:${address.port}`,
    close: () => new Promise<void>((resolve, reject) => {
      for (const socket of sockets) socket.destroy();
      if (!server.listening) {
        resolve();
        return;
      }
      server.close((err) => (err ? reject(err) : resolve()));
      server.closeAllConnections();
    }),
  };
}

async function signIn(url: string, data: string): Promise<string> {
  const code = readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();
  const response = await fetch(`${url}/api/session`, {
    method: "POST",
    headers: H,
    body: JSON.stringify({ code }),
  });
  assert.equal(response.status, 200);
  await response.text();
  return (response.headers.get("set-cookie") ?? "").split(";")[0];
}

async function startChat(
  t: T,
  reply: (call: number, body: unknown) => string = () => "An answer [1].",
) {
  const root = mkdtempSync(join(tmpdir(), "agnti-chat-turns-reader-"));
  const data = join(root, "data");
  const prompts: string[] = [];
  let calls = 0;
  const model = await listen(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    const raw = Buffer.concat(chunks).toString("utf8");
    prompts.push(raw);
    let body: unknown = null;
    try {
      body = JSON.parse(raw);
    } catch {
      body = null;
    }
    const text = reply(calls++, body);
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    res.write(modelLine(text));
    res.end("data: [DONE]\n\n");
  });
  const restore = withEnv({ AGNTI_MODEL: "stand-in-model", AGNTI_MODEL_URL: model.url });
  let server: Running;
  try {
    server = await startServer({ dataDir: data, port: 0, now: () => NOW });
  } catch (error) {
    await model.close();
    restore();
    rmSync(root, { recursive: true, force: true });
    throw error;
  }
  t.after(async () => {
    await server.close();
    await model.close();
    restore();
    rmSync(root, { recursive: true, force: true });
  });
  const cookie = await signIn(server.url, data);
  return {
    url: server.url,
    data,
    server,
    cookie,
    prompts,
    signIn: () => signIn(server.url, data),
  };
}

async function ask(
  app: { url: string },
  cookie: string,
  question: string,
  conversationId: unknown,
  extra: Record<string, unknown> = {},
) {
  const response = await fetch(`${app.url}/api/chat`, {
    method: "POST",
    headers: { ...H, Origin: app.url, cookie },
    body: JSON.stringify({ question, conversationId, ...extra }),
  });
  const text = await response.text();
  const events: Array<Record<string, any>> = [];
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    try {
      events.push(JSON.parse(line) as Record<string, any>);
    } catch {
      // A refusal is plain JSON, not NDJSON.
    }
  }
  return { status: response.status, text, events };
}

function messagesOf(raw: string): PromptMessage[] {
  const body = JSON.parse(raw) as { messages?: PromptMessage[] };
  return body.messages ?? [];
}

const EMPTY_PACK: ContextPack = { text: "", sources: [], words: 0, budget: 600 };

test("Turns refuses an id of the wrong type, 10,000 characters or with control characters", () => {
  const turns = new Turns({ maxTurns: 6, idleMs: 60_000, maxConversations: 20 });
  const badIds: unknown[] = [
    null,
    undefined,
    42,
    true,
    {},
    [],
    "a".repeat(10_000),
    "line\nbreak",
    "null\0char",
    "tab\tchar",
    "carriage\rreturn",
  ];
  for (const id of badIds) {
    assert.throws(() => turns.get(id as string), /conversation id/, String(id));
    assert.throws(
      () => turns.add(id as string, { role: "user", content: "hello" }),
      /conversation id/,
      String(id),
    );
    assert.throws(() => turns.forget(id as string), /conversation id/, String(id));
  }
});

test("the chat route refuses an id of the wrong type, 10,000 characters or with control characters before the model", async (t) => {
  const app = await startChat(t);
  const badIds: unknown[] = [
    null,
    42,
    true,
    ["chat-1"],
    "a".repeat(10_000),
    "line\nbreak",
    "null\0char",
    "tab\tchar",
    "carriage\rreturn",
  ];
  for (const id of badIds) {
    const result = await ask(app, app.cookie, "hello", id);
    assert.equal(result.status, 400, String(id));
    assert.match(result.text, /conversationId/);
  }
  assert.equal(app.prompts.length, 0, "no invalid id reaches the model");
});

test("the same conversation id in two sign-in sessions never shares turns", async (t) => {
  const app = await startChat(t, (call) =>
    call === 0 ? "first-session-marker." : "other-answer.");
  const secondCookie = await app.signIn();
  assert.notEqual(secondCookie, app.cookie);

  const first = await ask(app, app.cookie, "First session question?", "shared-chat");
  assert.equal(first.status, 200);
  assert.equal(first.text.includes("first-session-marker"), true);

  const other = await ask(app, secondCookie, "Second session question?", "shared-chat");
  assert.equal(other.status, 200);
  assert.equal(app.prompts.length, 2);
  const otherMessages = messagesOf(app.prompts[1]);
  assert.equal(otherMessages.some((m) => m.content.includes("first-session-marker")), false);
  assert.equal(otherMessages.some((m) => m.role === "assistant"), false);
  assert.deepEqual(otherMessages.map((m) => m.role), ["system", "user"]);

  const firstAgain = await ask(app, app.cookie, "Back in the first session?", "shared-chat");
  assert.equal(firstAgain.status, 200);
  const firstMessages = messagesOf(app.prompts[2]);
  assert.equal(firstMessages.some((m) => m.content.includes("first-session-marker")), true);
});

test("10,000 conversations in one session stay within the configured bound", () => {
  const chat = createChatState({});
  for (let i = 0; i < 10_000; i++) {
    chat.turns.add(`conv-${i}`, { role: "user", content: `question ${i}` });
  }
  assert.deepEqual(chat.turns.get("conv-0"), []);
  assert.deepEqual(chat.turns.get("conv-9979"), []);
  for (let i = 9980; i < 10_000; i++) {
    assert.deepEqual(chat.turns.get(`conv-${i}`), [{ role: "user", content: `question ${i}` }]);
  }
});

test("10,000 sign-in sessions with one conversation id stay within the configured bound", () => {
  const chat = createChatState({});
  const keyFor = (session: number) =>
    createHash("sha256").update(`session-${session}:shared-chat`).digest("hex");
  for (let i = 0; i < 10_000; i++) {
    chat.turns.add(keyFor(i), { role: "user", content: `session ${i}` });
  }
  assert.deepEqual(chat.turns.get(keyFor(0)), []);
  assert.deepEqual(chat.turns.get(keyFor(9979)), []);
  for (let i = 9980; i < 10_000; i++) {
    assert.deepEqual(chat.turns.get(keyFor(i)), [{ role: "user", content: `session ${i}` }]);
  }
});

// Flagged: Turns in apps/server/src/chat/turns.ts stores a turn of any size whole, so a 5 MB turn is kept and would be sent to a model with no size cap.
test("a turn of 5 MB is not kept whole", {
  skip: "Flagged: Turns in apps/server/src/chat/turns.ts stores a turn of any size whole, so a 5 MB turn is kept and would be sent to a model with no size cap.",
}, () => {
  const turns = new Turns({ maxTurns: 6, idleMs: 60_000, maxConversations: 20 });
  const huge = "x".repeat(5 * 1024 * 1024);
  turns.add("chat-1", { role: "assistant", content: huge });
  const kept = turns.get("chat-1");
  assert.ok(
    kept.length === 0 || kept.every((turn) => turn.content.length < huge.length),
    "a 5 MB turn was kept whole",
  );
});

test("1,000 turns in one conversation keep only the newest six, oldest first", () => {
  const chat = createChatState({});
  for (let i = 0; i < 1_000; i++) {
    chat.turns.add("long-chat", { role: i % 2 === 0 ? "user" : "assistant", content: `turn-${i}` });
  }
  assert.deepEqual(chat.turns.get("long-chat"), [
    { role: "user", content: "turn-994" },
    { role: "assistant", content: "turn-995" },
    { role: "user", content: "turn-996" },
    { role: "assistant", content: "turn-997" },
    { role: "user", content: "turn-998" },
    { role: "assistant", content: "turn-999" },
  ]);
});

test("buildMessages keeps the newest six of 1,000 earlier turns and drops the oldest first", () => {
  const earlier: ChatMessage[] = Array.from({ length: 1_000 }, (_, i) => ({
    role: i % 2 === 0 ? "user" : "assistant",
    content: `earlier-${i}`,
  }));
  const messages = buildMessages("Now?", EMPTY_PACK, earlier);
  assert.equal(messages.length, 8);
  assert.deepEqual(
    messages.slice(1, 7).map((message) => message.content),
    ["earlier-994", "earlier-995", "earlier-996", "earlier-997", "earlier-998", "earlier-999"],
  );
  assert.equal(messages.some((message) => message.content === "earlier-993"), false);
});

// Flagged: signing out in apps/server/src/http/server.ts deletes only the sign-in session and never calls Turns.forget for that session, so its Chat turns stay in memory until idle or eviction.
test("signing out forgets the session's chat turns in memory", {
  skip: "Flagged: signing out in apps/server/src/http/server.ts deletes only the sign-in session and never calls Turns.forget for that session, so its Chat turns stay in memory until idle or eviction.",
}, async (t) => {
  const forgotten: string[] = [];
  const original = Turns.prototype.forget;
  Turns.prototype.forget = function (conversationId: string): void {
    forgotten.push(conversationId);
    original.call(this, conversationId);
  };
  t.after(() => {
    Turns.prototype.forget = original;
  });

  const app = await startChat(t);
  const asked = await ask(app, app.cookie, "Remember this?", "sign-out-chat");
  assert.equal(asked.status, 200);
  const out = await fetch(`${app.url}/api/session`, {
    method: "DELETE",
    headers: { ...H, Origin: app.url, cookie: app.cookie },
    body: "{}",
  });
  assert.equal(out.status, 200);
  await out.text();
  assert.ok(forgotten.length > 0, "signing out did not forget the session's turns");
});

test("a signed-out session cannot continue and a new sign-in with the same conversation id starts fresh", async (t) => {
  const app = await startChat(t, (call) =>
    call === 0 ? "before-sign-out-marker." : "after-sign-out-marker.");
  const asked = await ask(app, app.cookie, "Keep this for now?", "sign-out-id");
  assert.equal(asked.status, 200);
  assert.equal(asked.text.includes("before-sign-out-marker"), true);

  const out = await fetch(`${app.url}/api/session`, {
    method: "DELETE",
    headers: { ...H, Origin: app.url, cookie: app.cookie },
    body: "{}",
  });
  assert.equal(out.status, 200);
  await out.text();

  const refused = await ask(app, app.cookie, "Still there?", "sign-out-id");
  assert.equal(refused.status, 401);
  assert.equal(app.prompts.length, 1, "a signed-out request did not reach the model");

  const newCookie = await app.signIn();
  const fresh = await ask(app, newCookie, "New session question?", "sign-out-id");
  assert.equal(fresh.status, 200);
  assert.equal(app.prompts.length, 2);
  const messages = messagesOf(app.prompts[1]);
  assert.equal(messages.some((m) => m.content.includes("before-sign-out-marker")), false);
  assert.equal(messages.some((m) => m.role === "assistant"), false);
});

// Flagged: earlier turns are keyed only by session and conversation id, not by project, so an answer built from one project's notes is placed in the prompt when the same conversation is asked inside another project.
test("a conversation inside one project asked again inside another does not carry the first project's answer", {
  skip: "Flagged: earlier turns are keyed only by session and conversation id, not by project, so an answer built from one project's notes is placed in the prompt when the same conversation is asked inside another project.",
}, async (t) => {
  const app = await startChat(t, (call) =>
    call === 0 ? "The supplier is kitchenmarker [1]." : "The garden answer is ready.");
  const store = app.server.store;
  const sourceId = store.addSource({ kind: "conversation", title: "Ordinary chat", content: "suppliers" });
  const kitchen = store.addProject("Kitchen", "personal");
  const garden = store.addProject("Garden", "personal");
  store.save({
    kind: "fact",
    text: "The supplier for the kitchen is kitchenmarker.",
    origin: "said",
    sourceId,
    projectId: kitchen,
  });
  store.save({
    kind: "fact",
    text: "The supplier for the garden is gardenmarker.",
    origin: "said",
    sourceId,
    projectId: garden,
  });

  const first = await ask(app, app.cookie, "Who is the supplier?", "project-shared", { projectId: kitchen });
  assert.equal(first.status, 200);
  const second = await ask(app, app.cookie, "Who is the supplier?", "project-shared", { projectId: garden });
  assert.equal(second.status, 200);

  const secondRaw = app.prompts[1];
  assert.equal(secondRaw.includes("kitchenmarker"), false, "the first project's answer reached the second prompt");
  assert.equal(secondRaw.includes("gardenmarker"), true, "the second project's note was not sent");
});

test("a confidential note never reaches the model on the first turn or a later turn of the same conversation", async (t) => {
  const app = await startChat(t, () => "The public answer is fine [1].");
  const store = app.server.store;
  const sourceId = store.addSource({ kind: "conversation", title: "Ordinary chat", content: "gate code" });
  store.save({
    kind: "fact",
    text: "The public gate code is publicmarker.",
    origin: "said",
    sourceId,
  });
  store.save({
    kind: "note",
    text: "The confidential gate code is hiddenmarker.",
    origin: "said",
    sourceId,
    confidential: true,
  });

  const first = await ask(app, app.cookie, "What is the gate code?", "confidential-turns");
  assert.equal(first.status, 200);
  const second = await ask(app, app.cookie, "Tell me the gate code again?", "confidential-turns");
  assert.equal(second.status, 200);
  assert.equal(app.prompts.length, 2);

  for (const [index, raw] of app.prompts.entries()) {
    assert.equal(raw.includes("hiddenmarker"), false, `turn ${index + 1} sent the confidential note`);
    assert.equal(raw.includes("publicmarker"), true, `turn ${index + 1} lost the public note`);
  }
  assert.equal(first.text.includes("hiddenmarker"), false);
  assert.equal(second.text.includes("hiddenmarker"), false);
});
