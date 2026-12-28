import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { chatOnce, streamChat, ModelError } from "../src/model/client.ts";
import type { ChatMessage, ModelSettings } from "../src/model/client.ts";
import { MAX_NOTES_CHARS, MAX_QUESTION } from "../src/chat/prompt.ts";

type Handler = (req: any, res: any) => void | Promise<void>;

async function listen(handler: Handler) {
  const sockets = new Set<any>();
  const server = createServer(handler);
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

async function closedUrl(): Promise<string> {
  const server = createServer();
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("server has no port");
  const port = address.port;
  await new Promise<void>((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
  return `http://127.0.0.1:${port}`;
}

async function bodyOf(req: any): Promise<any> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(Buffer.from(chunk));
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function settings(baseUrl: string, extra: Partial<ModelSettings> = {}): ModelSettings {
  return { baseUrl, model: "local-test", timeoutMs: 2000, maxTokens: 32, ...extra };
}

async function collect(gen: AsyncGenerator<string>): Promise<string[]> {
  const pieces: string[] = [];
  for await (const piece of gen) pieces.push(piece);
  return pieces;
}

function wasModelError(kind: ModelError["kind"]) {
  return (err: unknown) => {
    assert.ok(err instanceof ModelError, `expected ModelError, got ${String(err)}`);
    assert.equal(err.kind, kind);
    assert.equal(err.name, "ModelError");
    return true;
  };
}

function wholeReply(content: unknown): string {
  return JSON.stringify({ choices: [{ message: { content } }] });
}

function streamChatReply(pieces: string[]): string {
  return (
    pieces
      .map((piece) => `data: ${JSON.stringify({ choices: [{ delta: { content: piece } }] })}\n\n`)
      .join("") + "data: [DONE]\n\n"
  );
}

const messages: ChatMessage[] = [{ role: "user", content: "Say hello." }];

// Fault: ModelError's kind type referred to itself, so the file failed to type-check, and its name was plain Error.
test("ModelError keeps a plain ModelError name and the kind it was given", () => {
  const kinds = ["unreachable", "timeout", "refused", "bad-reply"] as const;
  for (const kind of kinds) {
    const err = new ModelError(kind, "plain words");
    assert.ok(err instanceof Error);
    assert.equal(err.name, "ModelError");
    assert.equal(err.kind, kind);
    assert.equal(err.message, "plain words");
    assert.equal(String(err), "ModelError: plain words");
  }
});

test("an empty reply body and an empty stream are plain bad replies", async () => {
  const fake = await listen(async (req, res) => {
    const body = await bodyOf(req);
    if (body.stream) {
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.end();
    } else {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end();
    }
  });
  try {
    await assert.rejects(
      collect(streamChat(settings(fake.url), messages)),
      wasModelError("bad-reply"),
    );
    await assert.rejects(chatOnce(settings(fake.url), messages), wasModelError("bad-reply"));
  } finally {
    await fake.close();
  }
});

test("empty messages and an empty message are sent as given and an empty answer comes back empty", async () => {
  const seen: unknown[] = [];
  const fake = await listen(async (req, res) => {
    const body = await bodyOf(req);
    seen.push(body.messages);
    if (body.stream) {
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: "" } }] })}\n\ndata: [DONE]\n\n`);
    } else {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(wholeReply(""));
    }
  });
  try {
    assert.equal(await chatOnce(settings(fake.url), []), "");
    const pieces = await collect(
      streamChat(settings(fake.url), [{ role: "user", content: "" }]),
    );
    assert.deepEqual(pieces, [""]);
    assert.equal(pieces.join(""), "");
    assert.deepEqual(seen, [[], [{ role: "user", content: "" }]]);
  } finally {
    await fake.close();
  }
});

test("messages at the record limits and one character past them are sent whole", async () => {
  const seen: string[] = [];
  const fake = await listen(async (req, res) => {
    const body = await bodyOf(req);
    seen.push(body.messages[0].content);
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(wholeReply("ok"));
  });
  const lengths = [MAX_QUESTION, MAX_QUESTION + 1, MAX_NOTES_CHARS, MAX_NOTES_CHARS + 1];
  const contents = lengths.map((n) => "a".repeat(n - 1) + "z");
  try {
    for (const content of contents) {
      const answer = await chatOnce(
        settings(fake.url, { timeoutMs: 5000 }),
        [{ role: "user", content }],
      );
      assert.equal(answer, "ok");
    }
    assert.deepEqual(seen, contents);
    for (let i = 0; i < lengths.length; i += 1) {
      assert.equal(seen[i].length, lengths[i]);
    }
  } finally {
    await fake.close();
  }
});

test("the largest token budget and one past it are sent as given", async () => {
  const seen: number[] = [];
  const fake = await listen(async (req, res) => {
    const body = await bodyOf(req);
    seen.push(body.max_tokens);
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(wholeReply("ok"));
  });
  try {
    await chatOnce(settings(fake.url, { maxTokens: 4000 }), messages);
    await chatOnce(settings(fake.url, { maxTokens: 4001 }), messages);
    assert.deepEqual(seen, [4000, 4001]);
  } finally {
    await fake.close();
  }
});

// Fault: a null or wrongly typed setting threw a raw TypeError before the client could answer with a plain error.
test("wrong settings types, shapes and missing fields give a plain unreachable error", async () => {
  const revoked = Proxy.revocable({}, {});
  revoked.revoke();
  const hostile = {
    get baseUrl(): string {
      throw new Error("setting read failed");
    },
  };
  const bad: unknown[] = [
    null,
    undefined,
    42,
    "settings",
    true,
    [],
    {},
    { baseUrl: 42, model: "m", timeoutMs: 100, maxTokens: 16 },
    { baseUrl: "http://127.0.0.1:1", model: 5, timeoutMs: 100, maxTokens: 16 },
    { baseUrl: "http://127.0.0.1:1", model: "m", timeoutMs: "100", maxTokens: 16 },
    { baseUrl: "http://127.0.0.1:1", model: "m", timeoutMs: -1, maxTokens: 16 },
    { baseUrl: "http://127.0.0.1:1", model: "m", timeoutMs: Infinity, maxTokens: 16 },
    { baseUrl: "http://127.0.0.1:1", model: "m", timeoutMs: 100, maxTokens: null },
    { baseUrl: "http://127.0.0.1:1", model: "m", timeoutMs: 100, maxTokens: 16, gapMs: "fast" },
    hostile,
    revoked.proxy,
  ];
  for (const item of bad) {
    await assert.rejects(
      chatOnce(item as ModelSettings, messages),
      wasModelError("unreachable"),
    );
    await assert.rejects(
      collect(streamChat(item as ModelSettings, messages)),
      wasModelError("unreachable"),
    );
  }
});

test("messages that cannot be turned into JSON give a plain unreachable error", async () => {
  const cyclic: Record<string, unknown> = { role: "user", content: "loop" };
  cyclic.self = cyclic;
  const bad = [cyclic, [{ role: "user", content: 1n }]];
  for (const item of bad) {
    await assert.rejects(
      chatOnce(settings("http://127.0.0.1:1"), item as unknown as ChatMessage[]),
      wasModelError("unreachable"),
    );
    await assert.rejects(
      collect(streamChat(settings("http://127.0.0.1:1"), item as unknown as ChatMessage[])),
      wasModelError("unreachable"),
    );
  }
});

test("wrong reply types, wrong shapes and missing fields are plain bad replies", async () => {
  const bodies = [
    "null",
    "42",
    '"text"',
    "[]",
    "{}",
    JSON.stringify({ choices: null }),
    JSON.stringify({ choices: "no" }),
    JSON.stringify({ choices: {} }),
    JSON.stringify({ choices: [] }),
    JSON.stringify({ choices: [null] }),
    JSON.stringify({ choices: ["text"] }),
    JSON.stringify({ choices: [{}] }),
    JSON.stringify({ choices: [{ message: null }] }),
    JSON.stringify({ choices: [{ message: "text" }] }),
    JSON.stringify({ choices: [{ message: {} }] }),
    JSON.stringify({ choices: [{ message: { content: 42 } }] }),
    JSON.stringify({ choices: [{ message: { content: null } }] }),
    JSON.stringify({ choices: [{ message: { content: ["x"] } }] }),
    JSON.stringify({ choices: [{ message: { content: { text: "x" } } }] }),
  ];
  let index = 0;
  const fake = await listen((req, res) => {
    req.resume();
    const body = bodies[index] ?? "{}";
    index += 1;
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(body);
  });
  try {
    for (let i = 0; i < bodies.length; i += 1) {
      await assert.rejects(
        chatOnce(settings(fake.url), messages),
        wasModelError("bad-reply"),
      );
    }
    assert.equal(index, bodies.length);
  } finally {
    await fake.close();
  }
});

test("wrong stream line shapes and types are plain bad replies", async () => {
  const payloads = [
    "null",
    "42",
    '"text"',
    "[]",
    "{}",
    '{"choices":null}',
    '{"choices":"no"}',
    '{"choices":{}}',
    '{"choices":[]}',
    '{"choices":[null]}',
    '{"choices":["text"]}',
    '{"choices":[{"delta":null}]}',
    '{"choices":[{"delta":"text"}]}',
    '{"choices":[{"delta":[]}]}',
    '{"choices":[{"delta":{"content":42}}]}',
    '{"choices":[{"delta":{"content":{}}}]}',
    '{"choices":[{"delta":{"content":["x"]}}]}',
    '{"choices":[{"delta":{"content":true}}]}',
  ];
  let index = 0;
  const fake = await listen((req, res) => {
    req.resume();
    const payload = payloads[index] ?? "{}";
    index += 1;
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    res.end(`data: ${payload}\n\ndata: [DONE]\n\n`);
  });
  try {
    for (let i = 0; i < payloads.length; i += 1) {
      await assert.rejects(
        collect(streamChat(settings(fake.url), messages)),
        wasModelError("bad-reply"),
      );
    }
    assert.equal(index, payloads.length);
  } finally {
    await fake.close();
  }
});

test("a whole reply that is not JSON and a stream line that is not JSON are plain bad replies", async () => {
  const fake = await listen(async (req, res) => {
    const body = await bodyOf(req);
    if (body.stream) {
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.end("data: this is not json\n\n");
    } else {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end("not json at all");
    }
  });
  try {
    await assert.rejects(
      collect(streamChat(settings(fake.url), messages)),
      wasModelError("bad-reply"),
    );
    await assert.rejects(
      chatOnce(settings(fake.url), messages),
      (err: unknown) => {
        wasModelError("bad-reply")(err);
        assert.ok(!(err as Error).message.includes("not json at all"));
        return true;
      },
    );
  } finally {
    await fake.close();
  }
});

test("a reply with no choices is a plain bad reply for streamed and whole calls", async () => {
  const fake = await listen(async (req, res) => {
    const body = await bodyOf(req);
    if (body.stream) {
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.end('data: {"choices":[]}\n\ndata: [DONE]\n\n');
    } else {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ choices: [] }));
    }
  });
  try {
    await assert.rejects(
      collect(streamChat(settings(fake.url), messages)),
      wasModelError("bad-reply"),
    );
    await assert.rejects(chatOnce(settings(fake.url), messages), wasModelError("bad-reply"));
  } finally {
    await fake.close();
  }
});

test("a stream that ends after a piece without [DONE] is a plain bad reply", async () => {
  const fake = await listen((req, res) => {
    req.resume();
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: "hel" } }] })}\n\n`);
  });
  try {
    const pieces: string[] = [];
    await assert.rejects(
      (async () => {
        for await (const piece of streamChat(settings(fake.url), messages)) pieces.push(piece);
      })(),
      wasModelError("bad-reply"),
    );
    assert.deepEqual(pieces, ["hel"]);
  } finally {
    await fake.close();
  }
});

test("a stream that stops in the middle of a data line is a plain bad reply", async () => {
  const fake = await listen((req, res) => {
    req.resume();
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    res.end('data: {"choices":[{"delta":{"content":"wor');
  });
  try {
    await assert.rejects(
      collect(streamChat(settings(fake.url), messages)),
      wasModelError("bad-reply"),
    );
  } finally {
    await fake.close();
  }
});

test("a stream of 50,000 chunks arrives complete and in order", async () => {
  const total = 50_000;
  const fake = await listen(async (req, res) => {
    req.resume();
    res.on("error", () => {});
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    for (let i = 0; i < total; i += 1) {
      const line = `data: ${JSON.stringify({ choices: [{ delta: { content: String(i % 10) } }] })}\n\n`;
      if (!res.write(line)) {
        await new Promise<void>((resolve) => {
          const done = () => {
            res.off("drain", done);
            res.off("close", done);
            resolve();
          };
          res.once("drain", done);
          res.once("close", done);
        });
      }
    }
    if (!res.destroyed) {
      res.write("data: [DONE]\n\n");
      res.end();
    }
  });
  const expected = Array.from({ length: total }, (_, i) => String(i % 10)).join("");
  try {
    const pieces = await collect(
      streamChat(settings(fake.url, { timeoutMs: 10_000 }), messages),
    );
    assert.equal(pieces.length, total);
    assert.equal(pieces.join(""), expected);
  } finally {
    await fake.close();
  }
});

test("a closed address is unreachable for streamed and whole calls", async () => {
  const url = await closedUrl();
  await assert.rejects(chatOnce(settings(url), messages), wasModelError("unreachable"));
  await assert.rejects(
    collect(streamChat(settings(url), messages)),
    wasModelError("unreachable"),
  );
});

test("a 401, a 429 and a 500 are plain, different refused errors with no body", async () => {
  const fakeValue = "agk_" + "x".repeat(32);
  const queue = [401, 401, 429, 429, 500, 500];
  const fake = await listen((req, res) => {
    req.resume();
    const status = queue.shift() ?? 500;
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: `internal details ${status} ${fakeValue}` }));
  });
  const text = new Set<string>();
  try {
    for (const status of [401, 429, 500]) {
      for (const run of [
        () => chatOnce(settings(fake.url), messages),
        () => collect(streamChat(settings(fake.url), messages)),
      ]) {
        await assert.rejects(run(), (err: unknown) => {
          wasModelError("refused")(err);
          const message = (err as Error).message;
          assert.match(message, new RegExp(String(status)));
          assert.ok(!message.includes("internal details"), message);
          assert.ok(!message.includes(fakeValue), message);
          assert.ok(message.length < 120, message);
          text.add(message);
          return true;
        });
      }
    }
    assert.equal(text.size, 3);
  } finally {
    await fake.close();
  }
});

test("a reply with only reasoning and no content never exposes the reasoning", async () => {
  const fake = await listen(async (req, res) => {
    const body = await bodyOf(req);
    if (body.stream) {
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.write(
        `data: ${JSON.stringify({
          choices: [{ delta: { role: "assistant", content: null, reasoning: "hidden chain" } }],
        })}\n\n`,
      );
      res.write(
        `data: ${JSON.stringify({ choices: [{ delta: { reasoning_content: "more hidden" } }] })}\n\n`,
      );
      res.end("data: [DONE]\n\n");
    } else {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          choices: [{ message: { role: "assistant", content: null, reasoning: "hidden chain" } }],
        }),
      );
    }
  });
  try {
    await assert.rejects(chatOnce(settings(fake.url), messages), (err: unknown) => {
      wasModelError("bad-reply")(err);
      assert.ok(!(err as Error).message.includes("hidden chain"));
      return true;
    });
    const pieces = await collect(streamChat(settings(fake.url), messages));
    assert.deepEqual(pieces, []);
    assert.ok(!pieces.join("").includes("hidden"));
  } finally {
    await fake.close();
  }
});

test("error messages never include a key-like value from the reply, settings or messages", async () => {
  const fakeValue = "agk_" + "y".repeat(32);
  const opts = settings("", { model: fakeValue });
  const asked: ChatMessage[] = [{ role: "user", content: fakeValue }];

  const badReply = await listen((req, res) => {
    req.resume();
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(`not json ${fakeValue}`);
  });
  try {
    const withUrl = { ...opts, baseUrl: badReply.url };
    await assert.rejects(chatOnce(withUrl, asked), (err: unknown) => {
      wasModelError("bad-reply")(err);
      assert.ok(!(err as Error).message.includes(fakeValue));
      return true;
    });
  } finally {
    await badReply.close();
  }

  const refused = await listen((req, res) => {
    req.resume();
    res.writeHead(401, { "Content-Type": "text/plain" });
    res.end(`denied for ${fakeValue}`);
  });
  try {
    await assert.rejects(chatOnce({ ...opts, baseUrl: refused.url }, asked), (err: unknown) => {
      wasModelError("refused")(err);
      assert.ok(!(err as Error).message.includes(fakeValue));
      return true;
    });
  } finally {
    await refused.close();
  }

  const stalled = await listen((req) => {
    req.resume();
  });
  try {
    await assert.rejects(
      chatOnce({ ...opts, baseUrl: stalled.url, timeoutMs: 30 }, asked),
      (err: unknown) => {
        wasModelError("timeout")(err);
        assert.ok(!(err as Error).message.includes(fakeValue));
        return true;
      },
    );
  } finally {
    await stalled.close();
  }

  const url = await closedUrl();
  await assert.rejects(chatOnce({ ...opts, baseUrl: url }, asked), (err: unknown) => {
    wasModelError("unreachable")(err);
    assert.ok(!(err as Error).message.includes(fakeValue));
    return true;
  });
});

test("text with quotes, emoji and non-English letters survives requests and replies in both modes", async () => {
  const askedText = 'He said "café" — 日本語 🙂 Привет \'bye\'';
  const reply = 'Reply "café" — 日本語 🙂 Привет';
  const asked: ChatMessage[] = [{ role: "user", content: askedText }];
  const seen: ChatMessage[][] = [];
  const fake = await listen(async (req, res) => {
    const body = await bodyOf(req);
    seen.push(body.messages);
    if (body.stream) {
      const raw = Buffer.from(streamChatReply([reply]), "utf8");
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      for (let i = 0; i < raw.length; i += 3) {
        await new Promise<void>((resolve) => {
          res.write(raw.subarray(i, i + 3), () => resolve());
        });
      }
      res.end();
    } else {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(wholeReply(reply));
    }
  });
  try {
    assert.equal(await chatOnce(settings(fake.url), asked), reply);
    assert.equal((await collect(streamChat(settings(fake.url), asked))).join(""), reply);
    assert.deepEqual(seen, [asked, asked]);
  } finally {
    await fake.close();
  }
});

test("names such as toString, constructor and __proto__ as keys, roles or model names stay plain", async () => {
  const reply = "toString __proto__ constructor";
  const onceBody =
    '{"__proto__":{"polluted":true},"toString":"x","constructor":"y","choices":[{"message":{"content":' +
    JSON.stringify(reply) +
    "}}]}";
  const streamBody =
    'data: {"__proto__":{"polluted":true},"toString":"x","constructor":"y","choices":[{"delta":{"content":' +
    JSON.stringify(reply) +
    "}}]}\n\ndata: [DONE]\n\n";
  const odd: ChatMessage[] = [
    { role: "toString", content: "__proto__" },
    { role: "__proto__", content: "constructor" },
  ] as unknown as ChatMessage[];
  const seen: any[] = [];
  const fake = await listen(async (req, res) => {
    const body = await bodyOf(req);
    seen.push(body);
    if (body.stream) {
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.end(streamBody);
    } else {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(onceBody);
    }
  });
  try {
    const opts = settings(fake.url, { model: "__proto__" });
    assert.equal(await chatOnce(opts, odd), reply);
    assert.equal((await collect(streamChat(opts, odd))).join(""), reply);
    assert.equal(({} as Record<string, unknown>).polluted, undefined);
    assert.equal(Object.prototype.hasOwnProperty.call(Object.prototype, "polluted"), false);
    assert.equal(seen.length, 2);
    for (const body of seen) {
      assert.equal(body.model, "__proto__");
      assert.deepEqual(body.messages, odd);
    }
  } finally {
    await fake.close();
  }
});

test("repeated calls give the same answer and leave settings and messages unchanged", async () => {
  const fake = await listen(async (req, res) => {
    const body = await bodyOf(req);
    if (body.stream) {
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.end(streamChatReply(["steady"]));
    } else {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(wholeReply("steady"));
    }
  });
  const opts = settings(fake.url);
  const asked: ChatMessage[] = [{ role: "user", content: "Repeat?" }];
  try {
    const whole = [];
    for (let i = 0; i < 3; i += 1) whole.push(await chatOnce(opts, asked));
    const streamed = [];
    for (let i = 0; i < 2; i += 1) {
      streamed.push((await collect(streamChat(opts, asked))).join(""));
    }
    assert.deepEqual(whole, ["steady", "steady", "steady"]);
    assert.deepEqual(streamed, ["steady", "steady"]);
    assert.deepEqual(opts, {
      baseUrl: fake.url,
      model: "local-test",
      timeoutMs: 2000,
      maxTokens: 32,
    });
    assert.deepEqual(asked, [{ role: "user", content: "Repeat?" }]);
  } finally {
    await fake.close();
  }
});

test("a redirection from the model is refused and not followed", async () => {
  let requests = 0;
  const fake = await listen((req, res) => {
    req.resume();
    requests += 1;
    res.writeHead(302, { Location: "/somewhere-else" });
    res.end();
  });
  try {
    await assert.rejects(chatOnce(settings(fake.url), messages), (err: unknown) => {
      wasModelError("refused")(err);
      assert.match((err as Error).message, /302/);
      return true;
    });
    assert.equal(requests, 1);
  } finally {
    await fake.close();
  }
});

test("stream lines with CRLF, comments, an empty data line and no final newline are read correctly", async () => {
  const fake = await listen((req, res) => {
    req.resume();
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    res.end(
      ": keepalive\r\n\r\n" +
        "event: message\r\n" +
        "data:\r\n\r\n" +
        'data:{"choices":[{"delta":{"content":"one"}}]}\r\n\r\n' +
        'data: {"choices":[{"delta":{}}]}\r\n\r\n' +
        `data: ${JSON.stringify({ choices: [{ delta: { content: "two" } }] })}\r\n\r\n` +
        "data: [DONE]",
    );
  });
  try {
    const pieces = await collect(streamChat(settings(fake.url), messages));
    assert.deepEqual(pieces, ["one", "two"]);
  } finally {
    await fake.close();
  }
});

test("a stall after the model starts answering is a plain timeout for both calls", async () => {
  const fake = await listen(async (req, res) => {
    const body = await bodyOf(req);
    if (body.stream) {
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: "start" } }] })}\n\n`);
    } else {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.write('{"choices":');
    }
  });
  try {
    await assert.rejects(
      collect(streamChat(settings(fake.url, { timeoutMs: 5000, gapMs: 40 }), messages)),
      wasModelError("timeout"),
    );
    await assert.rejects(
      chatOnce(settings(fake.url, { timeoutMs: 5000, gapMs: 40 }), messages),
      wasModelError("timeout"),
    );
  } finally {
    await fake.close();
  }
});

test("a model that never answers within the total time is a plain timeout", async () => {
  const fake = await listen((req) => {
    req.resume();
  });
  try {
    await assert.rejects(
      collect(streamChat(settings(fake.url, { timeoutMs: 40 }), messages)),
      wasModelError("timeout"),
    );
    await assert.rejects(
      chatOnce(settings(fake.url, { timeoutMs: 40 }), messages),
      wasModelError("timeout"),
    );
  } finally {
    await fake.close();
  }
});
