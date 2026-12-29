import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { chatOnce, streamChat, ModelError } from "../src/model/client.ts";
import type { ChatMessage, ModelSettings } from "../src/model/client.ts";

const messages: ChatMessage[] = [{ role: "user", content: "Say hello." }];
const settings = (baseUrl: string, extra: Partial<ModelSettings> = {}): ModelSettings => ({
  baseUrl,
  model: "local-test",
  timeoutMs: 500,
  maxTokens: 32,
  ...extra,
});

async function listen(handler: (req: any, res: any) => void | Promise<void>) {
  const server = createServer(handler);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("server has no port");
  return {
    url: `http://127.0.0.1:${address.port}`,
    close: () =>
      new Promise<void>((resolve, reject) => {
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

test("streams three pieces split across chunk boundaries, then [DONE]", async () => {
  let seenRequest: (value: { headers: Record<string, unknown>; body: unknown }) => void = () => {};
  const requestSeen = new Promise<{ headers: Record<string, unknown>; body: unknown }>((resolve) => {
    seenRequest = resolve;
  });
  const fake = await listen(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    seenRequest({
      headers: req.headers,
      body: JSON.parse(Buffer.concat(chunks).toString("utf8")),
    });
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    const events = [
      `data: ${JSON.stringify({ choices: [{ delta: { content: "One" } }] })}\n\n`,
      `data: ${JSON.stringify({ choices: [{ delta: { content: " two" } }] })}\n\n`,
      `data: ${JSON.stringify({ choices: [{ delta: { content: " three" } }] })}\n\n`,
      "data: [DONE]\n\n",
    ].join("");
    for (let i = 0; i < events.length; i += 17) {
      res.write(events.slice(i, i + 17));
      await delay(1);
    }
    res.end();
  });
  try {
    const pieces = await collect(streamChat(settings(fake.url), messages));
    assert.deepEqual(pieces, ["One", " two", " three"]);
    assert.equal(pieces.join(""), "One two three");

    const seen = await requestSeen;
    assert.equal(seen.headers["content-type"], "application/json");
    assert.equal(seen.headers.authorization, undefined);
    assert.deepEqual(seen.body, {
      model: "local-test",
      messages,
      stream: true,
      max_tokens: 32,
      reasoning_effort: "none",
    });
  } finally {
    await fake.close();
  }
});

test("chatOnce returns the whole answer at once", async () => {
  const fake = await listen(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    assert.equal(body.stream, false);
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ choices: [{ message: { content: "The whole answer." } }] }));
  });
  try {
    const answer = await chatOnce(settings(fake.url), messages);
    assert.equal(answer, "The whole answer.");
  } finally {
    await fake.close();
  }
});

test("a refused connection is unreachable", async () => {
  const fake = await listen((req, res) => {
    req.resume();
    res.end();
  });
  const url = fake.url;
  await fake.close();
  await assert.rejects(
    chatOnce(settings(url), messages),
    modelError("unreachable"),
  );
});

test("no answer within the timeout is a timeout", async () => {
  const fake = await listen((req) => {
    req.resume();
  });
  try {
    await assert.rejects(
      collect(streamChat(settings(fake.url, { timeoutMs: 60 }), messages)),
      modelError("timeout"),
    );
  } finally {
    await fake.close();
  }
});

test("a 500 reply is refused with its status and no body", async () => {
  const fake = await listen((req, res) => {
    req.resume();
    res.writeHead(500, { "Content-Type": "text/plain" });
    res.end("private internal details");
  });
  try {
    await assert.rejects(
      collect(streamChat(settings(fake.url), messages)),
      (err: unknown) => {
        assert.ok(err instanceof ModelError);
        assert.equal(err.kind, "refused");
        assert.match(err.message, /500/);
        assert.ok(!err.message.includes("private internal details"));
        return true;
      },
    );
  } finally {
    await fake.close();
  }
});

test("a reply of the wrong shape is a bad reply", async () => {
  const fake = await listen((req, res) => {
    req.resume();
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    res.end("data: {}\n\n");
  });
  try {
    await assert.rejects(
      collect(streamChat(settings(fake.url), messages)),
      modelError("bad-reply"),
    );
  } finally {
    await fake.close();
  }
});

test("both streamed and whole-reply calls ask the model to skip reasoning", async () => {
  const bodies: string[] = [];
  const fake = await listen(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    const body = Buffer.concat(chunks).toString("utf8");
    bodies.push(body);
    if (JSON.parse(body).stream) {
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.end(
        `data: ${JSON.stringify({ choices: [{ delta: { content: "hi" } }] })}\n\n` +
          "data: [DONE]\n\n",
      );
    } else {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ choices: [{ message: { content: "hi" } }] }));
    }
  });
  try {
    await collect(streamChat(settings(fake.url), messages));
    await chatOnce(settings(fake.url), messages);
    assert.equal(bodies.length, 2);
    for (const body of bodies) {
      assert.equal(JSON.parse(body).reasoning_effort, "none");
    }
  } finally {
    await fake.close();
  }
});

test("aborting the caller's signal ends the stream without throwing", async () => {
  const fake = await listen((req, res) => {
    req.resume();
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: "first" } }] })}\n\n`);
  });
  try {
    const control = new AbortController();
    const pieces: string[] = [];
    for await (const piece of streamChat(settings(fake.url, { timeoutMs: 2000 }), messages, control.signal)) {
      pieces.push(piece);
      control.abort();
    }
    assert.deepEqual(pieces, ["first"]);
  } finally {
    await fake.close();
  }
});

test("a line that never ends is given up, not held", async () => {
  const s = await listen(async (_req, res) => {
    res.on("error", () => {});
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    const piece = "x".repeat(1_000_000);
    for (let i = 0; i < 50 && !res.destroyed; i++) if (!res.write(piece)) await new Promise<void>((ok) => { res.once("drain", ok); res.once("close", ok); });
  });
  try {
    await assert.rejects(collect(streamChat(settings(s.url, { timeoutMs: 20_000 }), messages)), modelError("bad-reply"));
  } finally { await s.close(); }
});
