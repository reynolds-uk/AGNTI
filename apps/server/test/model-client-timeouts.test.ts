import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { chatOnce, streamChat, ModelError } from "../src/model/client.ts";
import type { ChatMessage, ModelSettings } from "../src/model/client.ts";

const messages: ChatMessage[] = [{ role: "user", content: "Say hello." }];

const settings = (baseUrl: string, extra: Partial<ModelSettings> = {}): ModelSettings => ({
  baseUrl,
  model: "local-test",
  timeoutMs: 5000,
  maxTokens: 32,
  ...extra,
});

async function listen(handler: (req: any, res: any) => void | Promise<void>) {
  const sockets = new Set<any>();
  const server = createServer(handler);
  server.on("connection", (socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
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

async function collect(gen: AsyncGenerator<string>): Promise<string[]> {
  const pieces: string[] = [];
  for await (const piece of gen) pieces.push(piece);
  return pieces;
}

function modelError(kind: ModelError["kind"]) {
  return (err: unknown) => {
    assert.ok(err instanceof ModelError, `expected ModelError, got ${String(err)}`);
    assert.equal(err.kind, kind);
    return true;
  };
}

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

test("a stream that stalls after headers and one chunk times out on the gap", async () => {
  const fake = await listen((req, res) => {
    req.resume();
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: "one" } }] })}\n\n`);
  });
  try {
    const started = Date.now();
    await assert.rejects(
      collect(streamChat(settings(fake.url, { timeoutMs: 5000, gapMs: 200 }), messages)),
      modelError("timeout"),
    );
    assert.ok(Date.now() - started < 2000);
  } finally {
    await fake.close();
  }
});

test("chatOnce times out on the gap when the body stalls after headers and one chunk", async () => {
  const fake = await listen((req, res) => {
    req.resume();
    res.writeHead(200, { "Content-Type": "application/json" });
    res.write('{"choices":');
  });
  try {
    const started = Date.now();
    await assert.rejects(
      chatOnce(settings(fake.url, { timeoutMs: 5000, gapMs: 200 }), messages),
      modelError("timeout"),
    );
    assert.ok(Date.now() - started < 2000);
  } finally {
    await fake.close();
  }
});

test("a stream that keeps sending chunks for ever times out on the total time", async () => {
  const fake = await listen((req, res) => {
    req.resume();
    res.on("error", () => {});
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    const event = `data: ${JSON.stringify({ choices: [{ delta: { content: "x" } }] })}\n\n`;
    res.write(event);
    const timer = setInterval(() => {
      if (!res.destroyed) res.write(event);
    }, 100);
    res.on("close", () => clearInterval(timer));
  });
  try {
    const started = Date.now();
    await assert.rejects(
      collect(streamChat(settings(fake.url, { timeoutMs: 500, gapMs: 5000 }), messages)),
      modelError("timeout"),
    );
    assert.ok(Date.now() - started < 2000);
  } finally {
    await fake.close();
  }
});

test("chatOnce times out on the total time when the body keeps sending chunks", async () => {
  const fake = await listen((req, res) => {
    req.resume();
    res.on("error", () => {});
    res.writeHead(200, { "Content-Type": "application/json" });
    res.write(" ");
    const timer = setInterval(() => {
      if (!res.destroyed) res.write(" ");
    }, 100);
    res.on("close", () => clearInterval(timer));
  });
  try {
    const started = Date.now();
    await assert.rejects(
      chatOnce(settings(fake.url, { timeoutMs: 500, gapMs: 5000 }), messages),
      modelError("timeout"),
    );
    assert.ok(Date.now() - started < 2000);
  } finally {
    await fake.close();
  }
});

test("a normal answer still works for streamChat and chatOnce", async () => {
  const fake = await listen(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (body.stream) {
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: "Hello" } }] })}\n\n`);
      res.write("data: [DONE]\n\n");
      res.end();
    } else {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ choices: [{ message: { content: "Hello" } }] }));
    }
  });
  try {
    const pieces = await collect(streamChat(settings(fake.url), messages));
    assert.deepEqual(pieces, ["Hello"]);
    assert.equal(await chatOnce(settings(fake.url), messages), "Hello");
  } finally {
    await fake.close();
  }
});

test("aborting the caller's signal still ends a stream quietly", async () => {
  const fake = await listen((req, res) => {
    req.resume();
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: "first" } }] })}\n\n`);
  });
  try {
    const control = new AbortController();
    const pieces: string[] = [];
    for await (const piece of streamChat(
      settings(fake.url, { timeoutMs: 5000, gapMs: 5000 }),
      messages,
      control.signal,
    )) {
      pieces.push(piece);
      control.abort();
    }
    assert.deepEqual(pieces, ["first"]);
  } finally {
    await fake.close();
  }
});

test("aborting the caller's signal still ends chatOnce quietly", async () => {
  let headersSent: () => void = () => {};
  const started = new Promise<void>((resolve) => {
    headersSent = resolve;
  });
  const fake = await listen((req, res) => {
    req.resume();
    res.writeHead(200, { "Content-Type": "application/json" });
    res.write('{"choices":');
    headersSent();
  });
  try {
    const control = new AbortController();
    const pending = chatOnce(
      settings(fake.url, { timeoutMs: 5000, gapMs: 5000 }),
      messages,
      control.signal,
    );
    await started;
    await delay(50);
    control.abort();
    assert.equal(await pending, "");
  } finally {
    await fake.close();
  }
});
