import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chatSettings } from "../src/chat/settings.ts";
import { chatOnce, streamChat, ModelError } from "../src/model/client.ts";
import type { ChatMessage, ModelSettings } from "../src/model/client.ts";
import { startServer } from "../src/index.ts";
import type { Running } from "../src/index.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
const messages: ChatMessage[] = [{ role: "user", content: "Say hello." }];

function tmpRoot(t: { after(fn: () => void): void }): string {
  const root = mkdtempSync(join(tmpdir(), "agnti-model-key-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

function keyFile(root: string, name: string, text: string, mode = 0o600): string {
  const file = join(root, name);
  writeFileSync(file, text, { mode });
  chmodSync(file, mode);
  return file;
}

function settings(baseUrl: string, extra: Partial<ModelSettings> = {}): ModelSettings {
  return { baseUrl, model: "local-test", timeoutMs: 2000, maxTokens: 32, ...extra };
}

async function listen(handler: (req: IncomingMessage, res: ServerResponse) => void | Promise<void>) {
  const sockets = new Set<any>();
  const server = createServer((req, res) => {
    void Promise.resolve(handler(req, res)).catch(() => {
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
  if (!address || typeof address === "string") throw new Error("server has no port");
  return {
    url: `http://127.0.0.1:${address.port}`,
    close: () =>
      new Promise<void>((resolve, reject) => {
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

async function bodyOf(req: IncomingMessage): Promise<any> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(Buffer.from(chunk));
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function streamReply(text: string): string {
  return (
    `data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n` +
    "data: [DONE]\n\n"
  );
}

function wholeReply(text: string): string {
  return JSON.stringify({ choices: [{ message: { content: text } }] });
}

async function collect(gen: AsyncGenerator<string>): Promise<string[]> {
  const pieces: string[] = [];
  for await (const piece of gen) pieces.push(piece);
  return pieces;
}

function withEnv(extra: Record<string, string> = {}): () => void {
  const saved = new Map<string, string | undefined>();
  for (const key of Object.keys(process.env)) {
    if (key.startsWith("AGNTI_")) {
      saved.set(key, process.env[key]);
      delete process.env[key];
    }
  }
  for (const [key, value] of Object.entries(extra)) {
    if (!saved.has(key)) saved.set(key, process.env[key]);
    process.env[key] = value;
  }
  return () => {
    for (const key of Object.keys(process.env)) {
      if (key.startsWith("AGNTI_")) delete process.env[key];
    }
    for (const [key, value] of saved) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  };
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

function isModelError(kind: ModelError["kind"]) {
  return (err: unknown) => {
    assert.ok(err instanceof ModelError, `expected ModelError, got ${String(err)}`);
    assert.equal(err.kind, kind);
    return true;
  };
}

async function closedUrl(): Promise<string> {
  const server = createServer();
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("server has no port");
  const port = address.port;
  await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  return `http://127.0.0.1:${port}`;
}

test("the key file is trimmed and sent as a bearer header by chatOnce and streamChat", async (t) => {
  const root = tmpRoot(t);
  const fakeKey = "agk_" + "k".repeat(32);
  const path = keyFile(root, "model-key", `\n  ${fakeKey} \t\n`);
  const seen: Array<Record<string, unknown>> = [];
  const fake = await listen(async (req, res) => {
    seen.push(req.headers);
    const body = await bodyOf(req);
    if (body.stream) {
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.end(streamReply("hi"));
    } else {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(wholeReply("hi"));
    }
  });
  try {
    const configured = chatSettings({
      AGNTI_MODEL: "local-test",
      AGNTI_MODEL_URL: fake.url,
      AGNTI_MODEL_KEY_PATH: path,
    });
    assert.ok(configured);
    assert.equal(configured.apiKey, fakeKey);
    assert.equal(await chatOnce(configured, messages), "hi");
    assert.deepEqual(await collect(streamChat(configured, messages)), ["hi"]);
    assert.equal(seen.length, 2);
    for (const headers of seen) {
      assert.equal(headers.authorization, `Bearer ${fakeKey}`);
      assert.equal(headers["content-type"], "application/json");
    }
  } finally {
    await fake.close();
  }
});

test("extra headers are parsed from semicolon pairs and sent as given", async (t) => {
  const root = tmpRoot(t);
  const fakeKey = "agk_" + "h".repeat(32);
  const path = keyFile(root, "model-key", fakeKey);
  const seen: Array<Record<string, unknown>> = [];
  const fake = await listen(async (req, res) => {
    seen.push(req.headers);
    const body = await bodyOf(req);
    if (body.stream) {
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.end(streamReply("ok"));
    } else {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(wholeReply("ok"));
    }
  });
  try {
    const configured = chatSettings({
      AGNTI_MODEL: "local-test",
      AGNTI_MODEL_URL: fake.url,
      AGNTI_MODEL_KEY_PATH: path,
      AGNTI_MODEL_HEADERS: " X-One: alpha ; X-Two: a:b c ; ",
    });
    assert.ok(configured);
    assert.equal(await chatOnce(configured, messages), "ok");
    assert.deepEqual(await collect(streamChat(configured, messages)), ["ok"]);
    assert.equal(seen.length, 2);
    for (const headers of seen) {
      assert.equal(headers["x-one"], "alpha");
      assert.equal(headers["x-two"], "a:b c");
      assert.equal(headers["content-type"], "application/json");
      assert.equal(headers.authorization, `Bearer ${fakeKey}`);
    }
  } finally {
    await fake.close();
  }
});

test("no key or extra header is sent when neither setting is set", async (t) => {
  const seen: Array<Record<string, unknown>> = [];
  const fake = await listen(async (req, res) => {
    seen.push(req.headers);
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(wholeReply("ok"));
  });
  try {
    const configured = chatSettings({ AGNTI_MODEL: "local-test", AGNTI_MODEL_URL: fake.url });
    assert.ok(configured);
    assert.deepEqual(configured, {
      baseUrl: fake.url,
      model: "local-test",
      timeoutMs: 60_000,
      maxTokens: 800,
      contextWords: 600,
    });
    assert.equal(await chatOnce(configured, messages), "ok");
    assert.equal(seen[0].authorization, undefined);
    assert.equal(seen[0]["content-type"], "application/json");
  } finally {
    await fake.close();
  }
});

test("a missing or empty key file is refused plainly", (t) => {
  const root = tmpRoot(t);
  const missing = join(root, "not-there");
  assert.throws(
    () => chatSettings({ AGNTI_MODEL: "m", AGNTI_MODEL_KEY_PATH: missing }),
    (err: unknown) => {
      assert.ok(err instanceof Error);
      assert.match(err.message, /model key file/);
      assert.match(err.message, /missing|cannot be read/);
      return true;
    },
  );
  for (const [name, text] of [["empty", ""], ["spaces", " \n\t \n"]] as const) {
    const path = keyFile(root, name, text);
    assert.throws(
      () => chatSettings({ AGNTI_MODEL: "m", AGNTI_MODEL_KEY_PATH: path }),
      (err: unknown) => {
        assert.ok(err instanceof Error);
        assert.match(err.message, /model key file is empty/);
        return true;
      },
    );
  }
  const oneLine = keyFile(root, "two-lines", `agk_${"x".repeat(32)}\nsecond`);
  assert.throws(
    () => chatSettings({ AGNTI_MODEL: "m", AGNTI_MODEL_KEY_PATH: oneLine }),
    (err: unknown) => {
      assert.ok(err instanceof Error);
      assert.match(err.message, /one line/);
      assert.equal(err.message.includes("agk_"), false);
      return true;
    },
  );
});

test("a key file with group or other permissions is refused", (t) => {
  const root = tmpRoot(t);
  for (const [name, mode] of [["group", 0o640], ["other", 0o604], ["open", 0o644], ["exec", 0o700]] as const) {
    const path = keyFile(root, name, "agk_" + "p".repeat(32), mode);
    assert.throws(
      () => chatSettings({ AGNTI_MODEL: "m", AGNTI_MODEL_KEY_PATH: path }),
      (err: unknown) => {
        assert.ok(err instanceof Error);
        assert.match(err.message, /readable only by its owner/);
        assert.match(err.message, /600/);
        return true;
      },
    );
  }
  for (const [name, mode] of [["strict", 0o600], ["read-only", 0o400]] as const) {
    const fakeKey = "agk_" + "o".repeat(32);
    const path = keyFile(root, name, fakeKey, mode);
    const configured = chatSettings({ AGNTI_MODEL: "m", AGNTI_MODEL_KEY_PATH: path });
    assert.equal(configured?.apiKey, fakeKey);
  }
});

test("a key file that is a directory or symbolic link is refused", (t) => {
  const root = tmpRoot(t);
  const folder = join(root, "folder");
  mkdirSync(folder);
  assert.throws(
    () => chatSettings({ AGNTI_MODEL: "m", AGNTI_MODEL_KEY_PATH: folder }),
    /plain file/,
  );
  const real = keyFile(root, "real-key", "agk_" + "s".repeat(32));
  const link = join(root, "link-key");
  symlinkSync(real, link);
  assert.throws(
    () => chatSettings({ AGNTI_MODEL: "m", AGNTI_MODEL_KEY_PATH: link }),
    /plain file/,
  );
});

test("a relative or non-text key path is refused", () => {
  assert.throws(
    () => chatSettings({ AGNTI_MODEL: "m", AGNTI_MODEL_KEY_PATH: "relative/key" }),
    /absolute path/,
  );
  for (const bad of [42, true, {}, [], Symbol("x")]) {
    assert.throws(
      () => chatSettings({ AGNTI_MODEL: "m", AGNTI_MODEL_KEY_PATH: bad as unknown as string }),
      /AGNTI_MODEL_KEY_PATH must be text/,
    );
  }
  assert.equal(
    chatSettings({ AGNTI_MODEL: "m", AGNTI_MODEL_KEY_PATH: "   " })?.apiKey,
    undefined,
  );
});

test("the key file is read again at each settings read and each server start", async (t) => {
  const root = tmpRoot(t);
  const firstKey = "agk_" + "a".repeat(32);
  const secondKey = "agk_" + "b".repeat(32);
  const path = keyFile(root, "model-key", firstKey);
  const seen: Array<Record<string, unknown>> = [];
  const fake = await listen(async (req, res) => {
    if (req.method === "GET") {
      res.writeHead(200);
      res.end("ok");
      return;
    }
    seen.push(req.headers);
    await bodyOf(req);
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    res.end(streamReply("hello"));
  });
  try {
    const first = chatSettings({ AGNTI_MODEL: "m", AGNTI_MODEL_KEY_PATH: path });
    assert.equal(first?.apiKey, firstKey);
    writeFileSync(path, secondKey, { mode: 0o600 });
    chmodSync(path, 0o600);
    const second = chatSettings({ AGNTI_MODEL: "m", AGNTI_MODEL_KEY_PATH: path });
    assert.equal(second?.apiKey, secondKey);

    const env = {
      AGNTI_MODEL: "m",
      AGNTI_MODEL_URL: fake.url,
      AGNTI_MODEL_KEY_PATH: path,
    };
    const restore = withEnv(env);
    let server: Running | undefined;
    try {
      server = await startServer({ dataDir: join(root, "data-1"), port: 0 });
      const cookie = await signIn(server.url, join(root, "data-1"));
      const ask = () =>
        fetch(`${server!.url}/api/chat`, {
          method: "POST",
          headers: { ...H, cookie, Origin: server!.url },
          body: JSON.stringify({ question: "Hi?", conversationId: "chat-1" }),
        });
      const firstAnswer = await ask();
      assert.equal(firstAnswer.status, 200);
      await firstAnswer.text();
      assert.equal(seen.at(-1)?.authorization, `Bearer ${secondKey}`);

      writeFileSync(path, firstKey, { mode: 0o600 });
      chmodSync(path, 0o600);
      const stillSecond = await ask();
      assert.equal(stillSecond.status, 200);
      await stillSecond.text();
      assert.equal(seen.at(-1)?.authorization, `Bearer ${secondKey}`);

      await server.close();
      server = await startServer({ dataDir: join(root, "data-2"), port: 0 });
      const cookie2 = await signIn(server.url, join(root, "data-2"));
      const nextAnswer = await fetch(`${server.url}/api/chat`, {
        method: "POST",
        headers: { ...H, cookie: cookie2, Origin: server.url },
        body: JSON.stringify({ question: "Hi again?", conversationId: "chat-2" }),
      });
      assert.equal(nextAnswer.status, 200);
      await nextAnswer.text();
      assert.equal(seen.at(-1)?.authorization, `Bearer ${firstKey}`);
    } finally {
      if (server) await server.close();
      restore();
    }
  } finally {
    await fake.close();
  }
});

test("each reserved header name is refused in any case", () => {
  const reserved = [
    "Authorization: Bearer x",
    "authorization: x",
    "Content-Type: text/plain",
    "content-type: text/plain",
    "Host: example.test",
    "HOST: example.test",
    "Content-Length: 12",
    "content-length: 12",
  ];
  for (const header of reserved) {
    assert.throws(
      () => chatSettings({ AGNTI_MODEL: "m", AGNTI_MODEL_HEADERS: header }),
      (err: unknown) => {
        assert.ok(err instanceof Error);
        assert.match(err.message, /AGNTI_MODEL_HEADERS/);
        assert.match(err.message, /must not set/);
        return true;
      },
    );
  }
});

test("a header without a colon, with a bad name or with a line break is refused", () => {
  const bad = [
    "NoColon",
    ": value",
    "Bad Name: value",
    "X-Test: one\nX-Other: two",
    "X-Test: one\rX-Other: two",
    "X-Test: one\r\nX-Other: two",
    "X-Test: bad\0value",
  ];
  for (const header of bad) {
    assert.throws(
      () => chatSettings({ AGNTI_MODEL: "m", AGNTI_MODEL_HEADERS: header }),
      (err: unknown) => {
        assert.ok(err instanceof Error);
        assert.match(err.message, /AGNTI_MODEL_HEADERS/);
        return true;
      },
    );
  }
});

test("wrong header setting types and an overlong header list are refused", () => {
  for (const bad of [42, true, {}, [], Symbol("x")]) {
    assert.throws(
      () => chatSettings({ AGNTI_MODEL: "m", AGNTI_MODEL_HEADERS: bad as unknown as string }),
      /AGNTI_MODEL_HEADERS must be text/,
    );
  }
  const many = Array.from({ length: 21 }, (_, i) => `X-H${i}: v${i}`).join("; ");
  assert.throws(
    () => chatSettings({ AGNTI_MODEL: "m", AGNTI_MODEL_HEADERS: many }),
    /more than 20/,
  );
  assert.equal(
    chatSettings({ AGNTI_MODEL: "m", AGNTI_MODEL_HEADERS: "  ;  " })?.headers,
    undefined,
  );
});

test("the key never appears in an error when the model answers 401", async (t) => {
  const root = tmpRoot(t);
  const fakeKey = "agk_" + "e".repeat(32);
  const path = keyFile(root, "model-key", fakeKey);
  const fake = await listen((req, res) => {
    req.resume();
    res.writeHead(401, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: `denied for ${fakeKey}` }));
  });
  try {
    const configured = chatSettings({
      AGNTI_MODEL: "m",
      AGNTI_MODEL_URL: fake.url,
      AGNTI_MODEL_KEY_PATH: path,
    });
    assert.ok(configured);
    for (const run of [
      () => chatOnce(configured, messages),
      () => collect(streamChat(configured, messages)),
    ]) {
      await assert.rejects(run(), (err: unknown) => {
        isModelError("refused")(err);
        const message = (err as Error).message;
        assert.match(message, /401/);
        assert.equal(message.includes(fakeKey), false);
        assert.equal(String(err).includes(fakeKey), false);
        return true;
      });
    }
  } finally {
    await fake.close();
  }
});

test("the key never appears in an error when the address is unreachable", async (t) => {
  const root = tmpRoot(t);
  const fakeKey = "agk_" + "u".repeat(32);
  const path = keyFile(root, "model-key", fakeKey);
  const configured = chatSettings({
    AGNTI_MODEL: "m",
    AGNTI_MODEL_URL: await closedUrl(),
    AGNTI_MODEL_KEY_PATH: path,
  });
  assert.ok(configured);
  for (const run of [
    () => chatOnce(configured, messages),
    () => collect(streamChat(configured, messages)),
  ]) {
    await assert.rejects(run(), (err: unknown) => {
      isModelError("unreachable")(err);
      assert.equal((err as Error).message.includes(fakeKey), false);
      assert.equal(String(err).includes(fakeKey), false);
      return true;
    });
  }
});

test("the server sends the key and extra headers and keeps the key out of about, system and logs", async (t) => {
  const root = tmpRoot(t);
  const fakeKey = "agk_" + "l".repeat(32);
  const path = keyFile(root, "model-key", fakeKey);
  const seen: Array<Record<string, unknown>> = [];
  let replyStatus = 200;
  const fake = await listen(async (req, res) => {
    if (req.method === "GET") {
      res.writeHead(200);
      res.end("ok");
      return;
    }
    seen.push(req.headers);
    await bodyOf(req);
    if (replyStatus !== 200) {
      res.writeHead(replyStatus, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: `bad key ${fakeKey}` }));
      return;
    }
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    res.end(streamReply("Ready."));
  });
  const restore = withEnv({
    AGNTI_MODEL: "local-test",
    AGNTI_MODEL_URL: fake.url,
    AGNTI_MODEL_KEY_PATH: path,
    AGNTI_MODEL_HEADERS: "X-Project: demo; X-Region: eu",
  });
  const logs: string[] = [];
  const realError = console.error;
  const realLog = console.log;
  console.error = (...parts: unknown[]) => logs.push(parts.map(String).join(" "));
  console.log = (...parts: unknown[]) => logs.push(parts.map(String).join(" "));
  let server: Running | undefined;
  try {
    server = await startServer({ dataDir: join(root, "data"), port: 0 });
    const cookie = await signIn(server.url, join(root, "data"));

    const ask = () =>
      fetch(`${server!.url}/api/chat`, {
        method: "POST",
        headers: { ...H, cookie, Origin: server!.url },
        body: JSON.stringify({ question: "Hello?", conversationId: "chat-1" }),
      });
    const answer = await ask();
    assert.equal(answer.status, 200);
    const answerText = await answer.text();
    assert.equal(answerText.includes(fakeKey), false);
    assert.equal(seen.at(-1)?.authorization, `Bearer ${fakeKey}`);
    assert.equal(seen.at(-1)?.["x-project"], "demo");
    assert.equal(seen.at(-1)?.["x-region"], "eu");

    const about = await (await fetch(`${server.url}/api/about`, { headers: { cookie } })).text();
    assert.equal(about.includes(fakeKey), false);
    const system = await (await fetch(`${server.url}/api/system`, { headers: { cookie } })).text();
    assert.equal(system.includes(fakeKey), false);
    const settingsList = JSON.parse(system).settings as Array<Record<string, unknown>>;
    const keySetting = settingsList.find((entry) => entry.name === "AGNTI_MODEL_KEY_PATH");
    assert.ok(keySetting);
    assert.equal(keySetting.secret, true);
    assert.equal(keySetting.value, null);
    assert.equal(keySetting.isSet, true);

    replyStatus = 401;
    const refused = await ask();
    const refusedText = await refused.text();
    assert.equal(refusedText.includes(fakeKey), false);
    assert.match(refusedText, /"kind":"refused"/);
    assert.equal(logs.join("\n").includes(fakeKey), false);
  } finally {
    console.error = realError;
    console.log = realLog;
    if (server) await server.close();
    restore();
    await fake.close();
  }
});

test("the server refuses an open key file and keeps the key out of the chat refusal", async (t) => {
  const root = tmpRoot(t);
  const fakeKey = "agk_" + "r".repeat(32);
  const path = keyFile(root, "model-key", fakeKey, 0o644);
  const restore = withEnv({
    AGNTI_MODEL: "local-test",
    AGNTI_MODEL_URL: "http://127.0.0.1:11434",
    AGNTI_MODEL_KEY_PATH: path,
  });
  let server: Running | undefined;
  try {
    server = await startServer({ dataDir: join(root, "data"), port: 0 });
    const health = await fetch(`${server.url}/api/health`);
    assert.equal(health.status, 200);
    await health.text();
    const cookie = await signIn(server.url, join(root, "data"));
    const chat = await fetch(`${server.url}/api/chat`, { headers: { cookie } });
    assert.equal(chat.status, 200);
    const text = await chat.text();
    assert.equal(text.includes(fakeKey), false);
    const body = JSON.parse(text);
    assert.equal(body.on, false);
    assert.match(body.reason, /model key file/);
    assert.match(body.reason, /readable only by its owner/);

    const systemText = await (await fetch(`${server.url}/api/system`, { headers: { cookie } })).text();
    assert.equal(systemText.includes(fakeKey), false);
  } finally {
    if (server) await server.close();
    restore();
  }
});

test("wrong direct client key and header settings give plain unreachable errors", async (t) => {
  const fakeKey = "agk_" + "d".repeat(32);
  const fake = await listen((req, res) => {
    req.resume();
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(wholeReply("ok"));
  });
  try {
    const bad: Array<Partial<ModelSettings>> = [
      { apiKey: `${fakeKey}\nsecond` },
      { apiKey: 42 as unknown as string },
      { headers: { Authorization: `Bearer ${fakeKey}` } },
      { headers: { "Content-Type": "text/plain" } },
      { headers: { Host: "example.test" } },
      { headers: { "X-Test": "one\nsecond" } },
      { headers: { "Bad Name": "value" } },
      { headers: { "X-Test": 42 as unknown as string } },
      { headers: [] as unknown as Record<string, string> },
    ];
    for (const extra of bad) {
      await assert.rejects(chatOnce(settings(fake.url, extra), messages), (err: unknown) => {
        isModelError("unreachable")(err);
        assert.equal(String(err).includes(fakeKey), false);
        return true;
      });
      await assert.rejects(collect(streamChat(settings(fake.url, extra), messages)), (err: unknown) => {
        isModelError("unreachable")(err);
        assert.equal(String(err).includes(fakeKey), false);
        return true;
      });
    }
  } finally {
    await fake.close();
  }
});
