// Tests for the chat-compatible request adapter.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { Server } from "node:http";
import { forward, usageOf } from "../src/adapters/chat-compatible.ts";

function fakeUpstream(
  handler: (req: { method?: string; url?: string; headers: Record<string, unknown>; body: string }) => void,
): Promise<{ url: string; close: () => void }> {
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

test("forward posts JSON to /v1/chat/completions without a key", async () => {
  let seen: { method?: string; url?: string; headers: Record<string, unknown>; body: string } | undefined;
  const up = await fakeUpstream((req) => { seen = req; });
  try {
    const body = { model: "small-model", messages: [{ role: "user", content: "hello" }] };
    const res = await forward({ baseUrl: up.url }, body);
    assert.equal(res.status, 200);
    await res.text();
    assert.equal(seen?.method, "POST");
    assert.equal(seen?.url, "/v1/chat/completions");
    assert.equal(seen?.headers["content-type"], "application/json");
    assert.equal(seen?.headers.authorization, undefined);
    assert.deepEqual(JSON.parse(seen?.body ?? ""), body);
  } finally {
    up.close();
  }
});

test("forward sends the api key as a bearer header when set", async () => {
  const apiKey = "agk_" + "x".repeat(32);
  let seen: { headers: Record<string, unknown> } | undefined;
  const up = await fakeUpstream((req) => { seen = req; });
  try {
    const res = await forward({ baseUrl: up.url, apiKey }, { model: "small-model", messages: [] });
    assert.equal(res.status, 200);
    await res.text();
    assert.equal(seen?.headers.authorization, `Bearer ${apiKey}`);
  } finally {
    up.close();
  }
});

test("forward ignores an empty api key", async () => {
  let seen: { headers: Record<string, unknown> } | undefined;
  const up = await fakeUpstream((req) => { seen = req; });
  try {
    const res = await forward({ baseUrl: up.url, apiKey: "" }, { model: "small-model", messages: [] });
    assert.equal(res.status, 200);
    await res.text();
    assert.equal(seen?.headers.authorization, undefined);
  } finally {
    up.close();
  }
});

test("forward rejects when the caller's signal is already aborted", async () => {
  let called = false;
  const up = await fakeUpstream(() => { called = true; });
  try {
    const c = new AbortController();
    c.abort(new Error("cancelled"));
    await assert.rejects(() => forward({ baseUrl: up.url }, { model: "small-model", messages: [] }, c.signal));
    assert.equal(called, false);
  } finally {
    up.close();
  }
});

test("forward rejects an invalid base address", () => {
  assert.throws(() => forward({ baseUrl: "not a url" }, { model: "small-model", messages: [] }));
});

test("usageOf reads prompt and completion token counts", () => {
  assert.deepEqual(
    usageOf({ usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } }),
    { inTokens: 10, outTokens: 5 },
  );
  assert.deepEqual(
    usageOf({ usage: { prompt_tokens: 0, completion_tokens: 0 } }),
    { inTokens: 0, outTokens: 0 },
  );
});

test("usageOf returns undefined for missing or malformed usage", () => {
  assert.equal(usageOf(null), undefined);
  assert.equal(usageOf(undefined), undefined);
  assert.equal(usageOf({}), undefined);
  assert.equal(usageOf({ usage: null }), undefined);
  assert.equal(usageOf({ usage: { prompt_tokens: 10 } }), undefined);
  assert.equal(usageOf({ usage: { completion_tokens: 5 } }), undefined);
  assert.equal(usageOf({ usage: { prompt_tokens: "10", completion_tokens: 5 } }), undefined);
  assert.equal(usageOf({ usage: { prompt_tokens: 10, completion_tokens: 5.5 } }), undefined);
});
