// Edge cases for the chat-compatible request adapter.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { Server } from "node:http";
import { forward, usageOf } from "../src/adapters/chat-compatible.ts";

type Captured = { method?: string; url?: string; headers: Record<string, unknown>; body: string };

function fakeUpstream(handler: (req: Captured) => void): Promise<{ url: string; close: () => void }> {
  const s: Server = createServer((req, res) => {
    let body = "";
    req.setEncoding("utf8");
    req.on("data", (chunk) => { body += chunk; });
    req.on("end", () => {
      handler({ method: req.method, url: req.url, headers: req.headers, body });
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
    });
  });
  return new Promise((ok) => s.listen(0, "127.0.0.1", () => {
    const a = s.address() as { port: number };
    ok({ url: `http://127.0.0.1:${a.port}`, close: () => { s.closeAllConnections(); s.close(); } });
  }));
}

test("usageOf returns undefined for an empty list", () => {
  assert.equal(usageOf([]), undefined);
});

test("usageOf returns undefined for an empty string", () => {
  assert.equal(usageOf(""), undefined);
});

test("usageOf returns undefined for a number where an object is expected", () => {
  assert.equal(usageOf(42), undefined);
});

test("usageOf returns undefined for a boolean where an object is expected", () => {
  assert.equal(usageOf(true), undefined);
});

test("usageOf returns undefined when usage is an array instead of an object", () => {
  assert.equal(usageOf({ usage: [] }), undefined);
});

test("usageOf accepts negative integer counts", () => {
  assert.deepEqual(
    usageOf({ usage: { prompt_tokens: -1, completion_tokens: -2 } }),
    { inTokens: -1, outTokens: -2 },
  );
});

test("usageOf accepts very large integer counts", () => {
  const big = Number.MAX_SAFE_INTEGER;
  const huge = 2 ** 53;
  assert.deepEqual(
    usageOf({ usage: { prompt_tokens: big, completion_tokens: huge } }),
    { inTokens: big, outTokens: huge },
  );
});

test("usageOf returns undefined for NaN counts", () => {
  assert.equal(usageOf({ usage: { prompt_tokens: Number.NaN, completion_tokens: 5 } }), undefined);
});

test("usageOf returns undefined for infinite counts", () => {
  assert.equal(usageOf({ usage: { prompt_tokens: Infinity, completion_tokens: 5 } }), undefined);
});

test("usageOf returns undefined for a boolean token count", () => {
  assert.equal(usageOf({ usage: { prompt_tokens: true, completion_tokens: 5 } }), undefined);
});

test("usageOf returns undefined for a null token count", () => {
  assert.equal(usageOf({ usage: { prompt_tokens: null, completion_tokens: 5 } }), undefined);
});

test("usageOf ignores extra fields and field order", () => {
  assert.deepEqual(
    usageOf({ usage: { completion_tokens: 5, prompt_tokens: 10, total_tokens: 999 } }),
    { inTokens: 10, outTokens: 5 },
  );
});

test("usageOf gives the same answer on repeated calls", () => {
  const reply = { usage: { prompt_tokens: 7, completion_tokens: 3 } };
  assert.deepEqual(usageOf(reply), usageOf(reply));
});

test("forward round-trips content with spaces, quotes, emoji and non-English letters", async () => {
  let seen: Captured | undefined;
  const up = await fakeUpstream((req) => { seen = req; });
  try {
    const body = { model: "m", messages: [{ role: "user", content: 'héllo "world" 日本語 😀 — ok' }] };
    const res = await forward({ baseUrl: up.url }, body);
    await res.text();
    assert.deepEqual(JSON.parse(seen?.body ?? ""), body);
  } finally {
    up.close();
  }
});

test("forward round-trips very long content", async () => {
  let seen: Captured | undefined;
  const up = await fakeUpstream((req) => { seen = req; });
  try {
    const body = { model: "m", messages: [{ role: "user", content: "x".repeat(10000) }] };
    const res = await forward({ baseUrl: up.url }, body);
    await res.text();
    assert.equal((JSON.parse(seen?.body ?? "") as { messages: { content: string }[] }).messages[0].content.length, 10000);
  } finally {
    up.close();
  }
});

test("forward round-trips an empty messages list", async () => {
  let seen: Captured | undefined;
  const up = await fakeUpstream((req) => { seen = req; });
  try {
    const body = { model: "m", messages: [] };
    const res = await forward({ baseUrl: up.url }, body);
    await res.text();
    assert.deepEqual(JSON.parse(seen?.body ?? ""), body);
  } finally {
    up.close();
  }
});

test("forward round-trips an empty content string", async () => {
  let seen: Captured | undefined;
  const up = await fakeUpstream((req) => { seen = req; });
  try {
    const body = { model: "m", messages: [{ role: "user", content: "" }] };
    const res = await forward({ baseUrl: up.url }, body);
    await res.text();
    assert.deepEqual(JSON.parse(seen?.body ?? ""), body);
  } finally {
    up.close();
  }
});

test("forward serializes null fields and numbers where text is expected", async () => {
  let seen: Captured | undefined;
  const up = await fakeUpstream((req) => { seen = req; });
  try {
    const body = { model: "m", messages: null, temperature: 0, stream: false };
    const res = await forward({ baseUrl: up.url }, body);
    await res.text();
    assert.deepEqual(JSON.parse(seen?.body ?? ""), body);
  } finally {
    up.close();
  }
});

test("forward sends the same body on repeated calls", async () => {
  const bodies: unknown[] = [];
  const up = await fakeUpstream((req) => { bodies.push(JSON.parse(req.body)); });
  try {
    const body = { model: "m", messages: [{ role: "user", content: "again" }] };
    const first = await forward({ baseUrl: up.url }, body);
    await first.text();
    const second = await forward({ baseUrl: up.url }, body);
    await second.text();
    assert.deepEqual(bodies[0], bodies[1]);
  } finally {
    up.close();
  }
});
