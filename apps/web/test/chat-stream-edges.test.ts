import { test } from "node:test";
import assert from "node:assert/strict";
import { askChat, setQuiet, takeEvents } from "../src/chat-stream.ts";
import type { ChatEvent } from "../src/chat-stream.ts";

test("empty input and newline-only input give no events and no rest", () => {
  assert.deepEqual(takeEvents(""), { events: [], rest: "" });
  assert.deepEqual(takeEvents("\n\n\n"), { events: [], rest: "" });
});

test("blank, malformed and unknown-type lines are skipped while valid lines survive", () => {
  const input =
    '\n   \nnot json\n{"type":"ping"}\n{"type":"delta","text":"ok"}\n';
  assert.deepEqual(takeEvents(input), {
    events: [{ type: "delta", text: "ok" }],
    rest: "",
  });
});

test("non-object JSON lines are skipped", () => {
  const input = '[1,2]\n"text"\nnull\n42\ntrue\n';
  assert.deepEqual(takeEvents(input), { events: [], rest: "" });
});

test("delta with a non-string or missing text is skipped", () => {
  const input =
    '{"type":"delta","text":42}\n{"type":"delta","text":null}\n{"type":"delta","text":["a"]}\n{"type":"delta"}\n';
  assert.deepEqual(takeEvents(input), { events: [], rest: "" });
});

test("sources, done and error events with wrong field types are skipped", () => {
  const input =
    '{"type":"sources","sources":null}\n{"type":"sources","sources":{}}\n{"type":"sources"}\n' +
    '{"type":"done","used":"1,2"}\n{"type":"done","used":null}\n{"type":"done"}\n' +
    '{"type":"error","kind":"x"}\n{"type":"error","message":"m"}\n{"type":"error","kind":1,"message":2}\n';
  assert.deepEqual(takeEvents(input), { events: [], rest: "" });
});

test("a line ending in CR-LF and padded with spaces is parsed", () => {
  const input = '  {"type":"delta","text":"hi"}  \r\n';
  assert.deepEqual(takeEvents(input), {
    events: [{ type: "delta", text: "hi" }],
    rest: "",
  });
});

test("text with spaces, quotes, emoji and non-English letters is kept verbatim", () => {
  const text = 'héllo "world" 🌍 日本語 \'quote\' \\ backslash';
  const input = JSON.stringify({ type: "delta", text }) + "\n";
  assert.deepEqual(takeEvents(input), {
    events: [{ type: "delta", text }],
    rest: "",
  });
});

test("very long text is parsed in full", () => {
  const text = "a".repeat(100000);
  const input = JSON.stringify({ type: "delta", text }) + "\n";
  const { events } = takeEvents(input);
  assert.equal(events.length, 1);
  assert.equal(events[0].type, "delta");
  if (events[0].type === "delta") assert.equal(events[0].text.length, 100000);
});

test("unfinished rest keeps its leading whitespace and lacks a newline", () => {
  const tail = '  {"type":"delta","te';
  const { events, rest } = takeEvents(
    '{"type":"delta","text":"a"}\n' + tail,
  );
  assert.deepEqual(events, [{ type: "delta", text: "a" }]);
  assert.equal(rest, tail);
});

test("a very long line without a newline stays entirely in rest", () => {
  const input = "x".repeat(50000);
  assert.deepEqual(takeEvents(input), { events: [], rest: input });
});

test("repeated and out-of-order events are kept in arrival order with duplicates", () => {
  const source = {
    n: 1,
    id: 7,
    kind: "note",
    text: "A note",
    origin: "note",
    source: { title: "Title", locator: null, kind: "note" },
    passage: null,
  };
  const input =
    '{"type":"done","used":[2,1,2]}\n' +
    '{"type":"delta","text":"x"}\n' +
    '{"type":"delta","text":"x"}\n' +
    JSON.stringify({ type: "sources", sources: [source] }) +
    "\n";
  assert.deepEqual(takeEvents(input).events, [
    { type: "done", used: [2, 1, 2] },
    { type: "delta", text: "x" },
    { type: "delta", text: "x" },
    { type: "sources", sources: [source] },
  ]);
});

test("the same call twice gives the same answer", () => {
  const input =
    '{"type":"sources","sources":[]}\n{"type":"delta","text":"same"}\n{"type":"done","used":[]}\npartial';
  assert.deepEqual(takeEvents(input), takeEvents(input));
});

test("askChat posts the question and emits events including a final line without newline", async () => {
  const realFetch = globalThis.fetch;
  let seenInput: RequestInfo | URL | undefined;
  let seenInit: RequestInit | undefined;
  globalThis.fetch = async (input, init) => {
    seenInput = input;
    seenInit = init;
    return new Response(
      '{"type":"delta","text":"hi"}\n{"type":"done","used":[1]}\n{"type":"delta","text":"tail"}',
      { status: 200 },
    );
  };
  try {
    const events: ChatEvent[] = [];
    await askChat("what?", "conv-1", (e) => events.push(e));
    assert.equal(seenInput, "/api/chat");
    assert.equal(seenInit?.method, "POST");
    assert.equal(
      (seenInit?.headers as Record<string, string>)["X-AGNTI"],
      "1",
    );
    assert.deepEqual(seenInit?.body, JSON.stringify({ question: "what?", conversationId: "conv-1" }));
    assert.deepEqual(events, [
      { type: "delta", text: "hi" },
      { type: "done", used: [1] },
      { type: "delta", text: "tail" },
    ]);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("askChat decodes a multi-byte character split across chunks", async () => {
  const realFetch = globalThis.fetch;
  const bytes = new TextEncoder().encode(
    '{"type":"delta","text":"🌍"}\n{"type":"done","used":[]}\n',
  );
  const emojiStart = bytes.indexOf(0xf0);
  const chunks = [
    bytes.slice(0, emojiStart + 2),
    bytes.slice(emojiStart + 2, emojiStart + 3),
    bytes.slice(emojiStart + 3),
  ];
  globalThis.fetch = async () =>
    new Response(
      new ReadableStream({
        start(controller) {
          for (const chunk of chunks) controller.enqueue(chunk);
          controller.close();
        },
      }),
      { status: 200 },
    );
  try {
    const events: ChatEvent[] = [];
    await askChat("q", "c", (e) => events.push(e));
    assert.deepEqual(events, [
      { type: "delta", text: "🌍" },
      { type: "done", used: [] },
    ]);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("askChat reports an unreachable error when fetch rejects", async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    throw new Error("offline");
  };
  try {
    const events: ChatEvent[] = [];
    await askChat("q", "c", (e) => events.push(e));
    assert.deepEqual(events, [
      { type: "error", kind: "unreachable", message: "Can't reach AGNTI. Check you're on your private network and try again." },
    ]);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("askChat emits nothing when an AbortError is thrown and no signal is given", async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    const err = new Error("stopped");
    err.name = "AbortError";
    throw err;
  };
  try {
    const events: ChatEvent[] = [];
    await askChat("q", "c", (e) => events.push(e));
    assert.deepEqual(events, []);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("askChat emits nothing when the given signal is already aborted", async () => {
  const realFetch = globalThis.fetch;
  const controller = new AbortController();
  controller.abort();
  globalThis.fetch = async () => {
    throw new Error("stopped");
  };
  try {
    const events: ChatEvent[] = [];
    await askChat("q", "c", (e) => events.push(e), controller.signal);
    assert.deepEqual(events, []);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("askChat uses the JSON error field of a refused reply", async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(JSON.stringify({ error: "No such conversation" }), {
      status: 404,
    });
  try {
    const events: ChatEvent[] = [];
    await askChat("q", "missing", (e) => events.push(e));
    assert.deepEqual(events, [
      { type: "error", kind: "refused", message: "No such conversation" },
    ]);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("askChat never shows the page of something that stands in between", async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response("<html><h1>500</h1></html>", { status: 500 });
  try {
    const events: ChatEvent[] = [];
    await askChat("q", "c", (e) => events.push(e));
    assert.deepEqual(events, [
      { type: "error", kind: "refused", message: "Something went wrong in AGNTI. Try again in a moment." },
    ]);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("askChat uses the status message when a refused reply has an empty body", async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response("", { status: 503 });
  try {
    const events: ChatEvent[] = [];
    await askChat("q", "c", (e) => events.push(e));
    assert.deepEqual(events, [
      { type: "error", kind: "refused", message: "AGNTI is not answering just now. Its computer may be starting. Try again in a minute." },
    ]);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("askChat reports an unreadable reply when an ok response has no body", async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(null, { status: 200 });
  try {
    const events: ChatEvent[] = [];
    await askChat("q", "c", (e) => events.push(e));
    assert.deepEqual(events, [
      {
        type: "error",
        kind: "unreachable",
        message: "The answer from AGNTI could not be read. Try again.",
      },
    ]);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("askChat reports a mid-stream read failure after earlier events", async () => {
  const realFetch = globalThis.fetch;
  const encoder = new TextEncoder();
  let pulls = 0;
  globalThis.fetch = async () =>
    new Response(
      new ReadableStream({
        pull(controller) {
          if (pulls === 0) {
            pulls += 1;
            controller.enqueue(
              encoder.encode('{"type":"delta","text":"part"}\n'),
            );
            return;
          }
          controller.error(new Error("stream broke"));
        },
      }),
      { status: 200 },
    );
  try {
    const events: ChatEvent[] = [];
    await askChat("q", "c", (e) => events.push(e));
    assert.deepEqual(events, [
      { type: "delta", text: "part" },
      { type: "error", kind: "lost", message: "Can't reach AGNTI. Check you're on your private network and try again." },
    ]);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("a line that goes quiet without closing is given up, and the answer is asked for afresh", async () => {
  const realFetch = globalThis.fetch;
  let closed = false;
  globalThis.fetch = async () => new Response(new ReadableStream({
    start(controller) { controller.enqueue(new TextEncoder().encode('{"type":"delta","text":"part"}\n')); },
    cancel() { closed = true; },
  }), { status: 200 });
  setQuiet(20);
  try {
    const events: ChatEvent[] = [];
    await askChat("q", "c", (e) => events.push(e));
    assert.deepEqual(events.map((e) => (e.type === "error" ? e.kind : e.type)), ["delta", "lost"]);
    assert.equal(closed, true);
  } finally {
    setQuiet(null);
    globalThis.fetch = realFetch;
  }
});
