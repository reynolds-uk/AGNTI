import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import { EventEmitter } from "node:events";
import { encodeEvent, ERROR_WORDS } from "../src/chat/events.ts";
import type { ChatEvent } from "../src/chat/events.ts";
import { handleChat, createChatState } from "../src/chat/route.ts";
import { LOCAL_MAX_QUESTION as MAX_QUESTION } from "../src/chat/prompt.ts";
import { RecordStore } from "../src/record/record.ts";
import { askChat } from "../../web/src/chat-stream.ts";
import type { ChatEvent as ClientEvent } from "../../web/src/chat-stream.ts";

const FALLBACK: ChatEvent = {
  type: "error",
  kind: "bad-reply",
  message: ERROR_WORDS["bad-reply"],
};

function modelLine(text: string): string {
  return `data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`;
}

function parseLines(text: string): Array<Record<string, unknown>> {
  return text
    .split("\n")
    .filter((line) => line.length > 0)
    .map((line) => JSON.parse(line) as Record<string, unknown>)
    // The question's own number comes first; chat-conversations.test.ts looks at it.
    .filter((event) => event.type !== "turn");
}

async function listen(
  handler: (req: IncomingMessage, res: ServerResponse) => void | Promise<void>,
) {
  const server = createServer((req, res) => {
    void handler(req, res);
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

async function startRoute(modelUrl: string) {
  const store = new RecordStore({ path: ":memory:" });
  const chat = createChatState({
    AGNTI_MODEL: "edge-test-model",
    AGNTI_MODEL_URL: modelUrl,
    AGNTI_MODEL_TIMEOUT_MS: "2000",
  });
  const route = await listen(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    let body: Record<string, unknown> = {};
    try {
      const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
        body = parsed as Record<string, unknown>;
      }
    } catch {
      body = {};
    }
    await handleChat({ req, store, chat }, body, res);
  });
  return {
    store,
    url: route.url,
    close: async () => {
      await route.close();
      store.close();
    },
  };
}

async function post(url: string, body: Record<string, unknown>) {
  const res = await fetch(`${url}/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: res.status, text: await res.text() };
}

function captureResponse() {
  const out = { status: 0, body: "" };
  const res = {
    headersSent: false,
    writableEnded: false,
    destroyed: false,
    writeHead(status: number, headers?: Record<string, string>) {
      out.status = status;
      this.headersSent = true;
      void headers;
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

function chunkedResponse(chunks: Uint8Array[]): Response {
  let next = 0;
  return new Response(
    new ReadableStream<Uint8Array>({
      pull(controller) {
        if (next >= chunks.length) {
          controller.close();
          return;
        }
        controller.enqueue(chunks[next]);
        next += 1;
      },
    }),
    { status: 200 },
  );
}

async function collectAsk(make: () => Response): Promise<ClientEvent[]> {
  const realFetch = globalThis.fetch;
  const events: ClientEvent[] = [];
  globalThis.fetch = async () => make();
  try {
    await askChat("question", "chat-1", (event) => events.push(event));
    return events;
  } finally {
    globalThis.fetch = realFetch;
  }
}

test("empty text, empty lists and empty messages encode as one plain line each", () => {
  const events: ChatEvent[] = [
    { type: "delta", text: "" },
    { type: "sources", sources: [] },
    { type: "done", used: [] },
    { type: "error", kind: "off", message: "" },
  ];
  for (const event of events) {
    const line = encodeEvent(event);
    assert.equal(line.endsWith("\n"), true);
    assert.equal(line.split("\n").length, 2);
    assert.deepEqual(JSON.parse(line), event);
  }
});

test("quotes, emoji and non-English letters in event text round trip exactly", () => {
  const text = 'He said "hi" and \'bye\' — café 日本語 Привет 🙂 and \\ backslash';
  const line = encodeEvent({ type: "delta", text });
  assert.equal(line.split("\n").length, 2);
  assert.equal(JSON.parse(line).text, text);
});

test("newlines, carriage returns and event-ending characters stay inside one line", () => {
  const text = 'first\nsecond\r\nthird\r{"type":"done","used":[1]}\nfourth\u0000\u2028\u2029';
  const line = encodeEvent({ type: "delta", text });
  assert.equal(line.endsWith("\n"), true);
  assert.equal(line.split("\n").length, 2);
  assert.equal(line.includes("\r"), false);
  assert.deepEqual(JSON.parse(line), { type: "delta", text });
});

// Fault: wrong types, hostile getters and revoked proxies made JSON.stringify throw or give non-JSON text.
test("wrong types, hostile getters and revoked proxies give a plain error event", () => {
  const hostile = {
    get type(): never {
      throw new Error("type read");
    },
  };
  const { proxy, revoke } = Proxy.revocable({ type: "delta", text: "gone" }, {});
  revoke();
  const badInputs: unknown[] = [
    undefined,
    null,
    42,
    true,
    "delta",
    [],
    () => "delta",
    Symbol("event"),
    1n,
    new Date(),
    new String("delta"),
    hostile,
    proxy,
  ];
  for (const input of badInputs) {
    let line = "";
    assert.doesNotThrow(() => {
      line = encodeEvent(input as ChatEvent);
    });
    assert.ok(line.endsWith("\n"));
    assert.equal(line.split("\n").length, 2);
    assert.deepEqual(JSON.parse(line), FALLBACK);
  }
});

// Fault: wrong event shapes and missing fields were encoded as events instead of a plain error.
test("wrong event shapes, missing fields and unknown kinds give the plain error event", () => {
  const badEvents: unknown[] = [
    {},
    { type: "delta" },
    { type: "delta", text: 42 },
    { type: "delta", text: null },
    { type: "delta", text: ["text"] },
    { type: "sources" },
    { type: "sources", sources: {} },
    { type: "sources", sources: "no" },
    { type: "sources", sources: null },
    { type: "done" },
    { type: "done", used: "1,2" },
    { type: "done", used: [1, "2"] },
    { type: "done", used: [NaN] },
    { type: "done", used: [Infinity] },
    { type: "done", used: [1n] },
    { type: "error" },
    { type: "error", kind: "off" },
    { type: "error", message: "plain" },
    { type: "error", kind: 42, message: "plain" },
    { type: "error", kind: "off", message: 42 },
    { type: "ping" },
    { type: "toString" },
    { type: "__proto__" },
    { type: "constructor" },
  ];
  for (const input of badEvents) {
    const line = encodeEvent(input as ChatEvent);
    assert.equal(line.split("\n").length, 2);
    assert.deepEqual(JSON.parse(line), FALLBACK);
  }
});

// Fault: cyclic data, big integers and hostile source values made encodeEvent throw.
test("cyclic data, big integers and hostile source values give a plain error event", () => {
  const cyclic: Record<string, unknown> = { n: 1, text: "loop" };
  cyclic.self = cyclic;
  const badSources: unknown[] = [
    cyclic,
    { n: 1, size: 1n },
    { get text(): never { throw new Error("text read"); } },
    { toJSON(): never { throw new Error("toJSON read"); } },
  ];
  for (const source of badSources) {
    let line = "";
    assert.doesNotThrow(() => {
      line = encodeEvent({ type: "sources", sources: [source] });
    });
    assert.equal(line.split("\n").length, 2);
    assert.deepEqual(JSON.parse(line), FALLBACK);
  }
});

// Fault: ERROR_WORDS inherited toString and __proto__, so those names read as words.
test("names such as toString and __proto__ are not error words", () => {
  const kinds = ["off", "unreachable", "timeout", "refused", "bad-reply", "busy"] as const;
  assert.deepEqual(Object.keys(ERROR_WORDS).sort(), [...kinds].sort());
  assert.equal(Object.getPrototypeOf(ERROR_WORDS), null);
  for (const kind of kinds) {
    const words = ERROR_WORDS[kind];
    assert.equal(typeof words, "string", kind);
    assert.ok(words.length > 0, kind);
    assert.match(words, /^[A-Z]/, kind);
    assert.match(words, /[.!]$/, kind);
    assert.deepEqual(JSON.parse(encodeEvent({ type: "error", kind, message: words })), {
      type: "error",
      kind,
      message: words,
    });
  }
  for (const key of ["toString", "__proto__", "constructor", "hasOwnProperty"]) {
    assert.equal((ERROR_WORDS as Record<string, unknown>)[key], undefined, key);
    assert.equal(Object.hasOwn(ERROR_WORDS, key), false, key);
    assert.deepEqual(
      JSON.parse(encodeEvent({ type: "error", kind: key, message: "plain" } as ChatEvent)),
      FALLBACK,
    );
  }
});

test("names such as toString and __proto__ in source data stay plain data", () => {
  const sources = JSON.parse(
    '[{"n":1,"id":"__proto__","text":"toString \\"__proto__\\"",' +
      '"constructor":"constructor","__proto__":{"polluted":true}}]',
  ) as unknown[];
  const line = encodeEvent({ type: "sources", sources });
  assert.equal(line.split("\n").length, 2);
  const parsed = JSON.parse(line) as ChatEvent;
  assert.deepEqual(parsed, { type: "sources", sources });
  assert.equal(({} as Record<string, unknown>).polluted, undefined);
  assert.equal(Object.hasOwn((parsed as { sources: Array<Record<string, unknown>> }).sources[0], "__proto__"), true);
});

test("repeated calls encode the same event identically and leave the input alone", () => {
  const input: ChatEvent = {
    type: "sources",
    sources: [{ n: 1, text: "say __proto__", tags: ["a", "b"] }],
  };
  const snapshot = JSON.stringify(input);
  const first = encodeEvent(input);
  const second = encodeEvent(input);
  assert.equal(first, second);
  assert.equal(JSON.stringify(input), snapshot);
  const parsed = JSON.parse(first) as { sources: Array<{ text: string }> };
  parsed.sources[0].text = "changed";
  assert.equal(encodeEvent(input), first);
});

test("empty questions, wrong field types and missing fields are refused with a plain 400", async () => {
  const store = new RecordStore({ path: ":memory:" });
  const chat = createChatState({});
  try {
    const badBodies: Record<string, unknown>[] = [
      {},
      { question: "", conversationId: "chat-1" },
      { question: "   ", conversationId: "chat-1" },
      { question: null, conversationId: "chat-1" },
      { question: 42, conversationId: "chat-1" },
      { question: { text: "hi" }, conversationId: "chat-1" },
      { question: ["hi"], conversationId: "chat-1" },
      { question: true, conversationId: "chat-1" },
      { question: "hi" },
      { question: "hi", conversationId: 42 },
      { question: "hi", conversationId: null },
      { question: "hi", conversationId: "" },
      { question: "hi", conversationId: "has space" },
      { question: "hi", conversationId: "x".repeat(65) },
    ];
    for (const body of badBodies) {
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
  } finally {
    store.close();
  }
});

test("the largest allowed question streams events and one character past is refused", async (t) => {
  const model = await listen(async (req, res) => {
    for await (const _ of req) {
      // Drain the request body before answering.
    }
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    res.end(modelLine("Ready.") + "data: [DONE]\n\n");
  });
  t.after(() => model.close());
  const route = await startRoute(model.url);
  t.after(() => route.close());

  const atLimit = await post(route.url, {
    question: "q".repeat(MAX_QUESTION),
    conversationId: "chat-limit",
  });
  assert.equal(atLimit.status, 200);
  const events = parseLines(atLimit.text);
  assert.equal(events[0].type, "sources");
  assert.deepEqual(events[1], { type: "delta", text: "Ready." });
  assert.deepEqual(events.at(-1), { type: "done", used: [] });

  const past = await post(route.url, {
    question: "q".repeat(MAX_QUESTION + 1),
    conversationId: "chat-past",
  });
  assert.equal(past.status, 400);
  const body = JSON.parse(past.text) as { error?: string };
  assert.match(body.error ?? "", /8,000 characters, or choose another AI/);
});

test("streamed text with quotes, newlines, emoji and record notes stays one line per event", async (t) => {
  const answer = 'He said "hi"\nSecond line\r\nThird 🙂 café 日本語 Привет';
  const noteText = 'Keep "kestrel" — 日本語 🙂\nand __proto__ with toString';
  const response = new TextEncoder().encode(modelLine(answer) + "data: [DONE]\n\n");
  const emojiAt = response.indexOf(0xf0);
  const model = await listen(async (req, res) => {
    for await (const _ of req) {
      // Drain the request body before answering.
    }
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    res.write(Buffer.from(response.slice(0, emojiAt + 1)));
    res.write(Buffer.from(response.slice(emojiAt + 1, emojiAt + 3)));
    res.write(Buffer.from(response.slice(emojiAt + 3)));
    res.end();
  });
  t.after(() => model.close());
  const route = await startRoute(model.url);
  t.after(() => route.close());

  const sourceId = route.store.addSource({
    kind: "conversation",
    title: "Edge chat",
    content: "kestrel note",
  });
  route.store.save({ kind: "note", text: noteText, origin: "said", sourceId });

  const result = await post(route.url, {
    question: "What about kestrel?",
    conversationId: "chat-lines",
  });
  assert.equal(result.status, 200);
  const lines = result.text.split("\n").filter((line) => line.length > 0);
  const events = lines.map((line) => JSON.parse(line) as Record<string, unknown>).slice(1);
  const deltaText = events
    .filter((event) => event.type === "delta")
    .map((event) => String(event.text))
    .join("");
  assert.equal(deltaText, answer);
  assert.equal(events[0].type, "sources");
  assert.ok(Array.isArray(events[0].sources));
  assert.ok(
    (events[0].sources as Array<{ text?: string }>).some((source) => source.text === noteText),
    "record note text is kept exact in sources",
  );
  assert.equal(events.at(-1)?.type, "done");
});

test("a malformed model line after text adds a plain error event after the deltas", async (t) => {
  const model = await listen(async (req, res) => {
    for await (const _ of req) {
      // Drain the request body before answering.
    }
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    res.write(modelLine("Partial answer."));
    res.end("data: {not json\n\n");
  });
  t.after(() => model.close());
  const route = await startRoute(model.url);
  t.after(() => route.close());

  const result = await post(route.url, {
    question: "Answer?",
    conversationId: "chat-bad",
  });
  assert.equal(result.status, 200);
  const events = parseLines(result.text);
  assert.equal(events[0].type, "sources");
  assert.deepEqual(events[1], { type: "delta", text: "Partial answer." });
  assert.deepEqual(events.at(-1), FALLBACK);
  assert.equal(events.some((event) => event.type === "done"), false);
});

test("a client going away halfway is written to no more, and the answer goes on to its end", async (t) => {
  const model = await listen(async (req, res) => {
    for await (const _ of req) {
      // Drain the request body before answering.
    }
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    res.write(modelLine("First piece. "));
    res.end("data: [DONE]\n\n");
  });
  t.after(() => model.close());
  const store = new RecordStore({ path: ":memory:" });
  t.after(() => store.close());
  const chat = createChatState({
    AGNTI_MODEL: "edge-test-model",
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
    status: 0,
    writeHead(status: number) {
      this.status = status;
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

  assert.equal(chat.busy.size, 0);
  assert.equal(writesAfterGone, 0);
  assert.ok(writes.length >= 2);
  const types = writes.map((line) => {
    assert.equal(line.endsWith("\n"), true);
    return (JSON.parse(line) as { type?: string }).type;
  });
  assert.deepEqual(types, ["turn", "sources", "delta"]);
  assert.equal(chat.kept!.turns("chat-gone")[0].state, "done");
});

test("an empty response chunk before, between and after events is ignored", async () => {
  const encoder = new TextEncoder();
  const chunks = [
    new Uint8Array(0),
    encoder.encode('{"type":"delta","text":"one"}\n'),
    new Uint8Array(0),
    encoder.encode('{"type":"delta","text":" two"}\n{"type":"done","used":[1]}\n'),
    new Uint8Array(0),
  ];
  const events = await collectAsk(() => chunkedResponse(chunks));
  assert.deepEqual(events, [
    { type: "delta", text: "one" },
    { type: "delta", text: " two" },
    { type: "done", used: [1] },
  ]);
});

test("an emoji split across response chunks is decoded and kept whole", async () => {
  const bytes = new TextEncoder().encode(
    '{"type":"delta","text":"🙂 café 日本語 Привет"}\n{"type":"done","used":[]}\n',
  );
  const emojiAt = bytes.indexOf(0xf0);
  const chunks = [
    bytes.slice(0, emojiAt + 1),
    bytes.slice(emojiAt + 1, emojiAt + 3),
    bytes.slice(emojiAt + 3),
  ];
  const events = await collectAsk(() => chunkedResponse(chunks));
  assert.deepEqual(events, [
    { type: "delta", text: "🙂 café 日本語 Привет" },
    { type: "done", used: [] },
  ]);
});

test("a read error after text has been sent reports the delta, then that the line was lost", async () => {
  const encoder = new TextEncoder();
  let pulls = 0;
  const events = await collectAsk(
    () =>
      new Response(
        new ReadableStream<Uint8Array>({
          pull(controller) {
            if (pulls === 0) {
              pulls += 1;
              controller.enqueue(encoder.encode('{"type":"delta","text":"part"}\n'));
              return;
            }
            controller.error(new Error("stream broke"));
          },
        }),
        { status: 200 },
      ),
  );
  assert.deepEqual(events, [
    { type: "delta", text: "part" },
    { type: "error", kind: "lost", message: "Can't reach AGNTI. Check you're on your private network and try again." },
  ]);
});

test("a stream arriving in 10,000 chunks keeps every byte in order", async () => {
  const text = "x".repeat(12_000);
  const input =
    JSON.stringify({ type: "delta", text }) +
    "\n" +
    JSON.stringify({ type: "done", used: [2] }) +
    "\n";
  const bytes = new TextEncoder().encode(input);
  const count = 10_000;
  const chunks: Uint8Array[] = [];
  let start = 0;
  for (let i = 0; i < count; i++) {
    const end = i === count - 1 ? bytes.length : Math.floor(((i + 1) * bytes.length) / count);
    chunks.push(bytes.slice(start, end));
    start = end;
  }
  assert.equal(chunks.reduce((total, chunk) => total + chunk.length, 0), bytes.length);
  assert.ok(chunks.every((chunk) => chunk.length > 0));

  const events = await collectAsk(() => chunkedResponse(chunks));
  assert.equal(events.length, 2);
  assert.deepEqual(events[0], { type: "delta", text });
  assert.deepEqual(events[1], { type: "done", used: [2] });
});
