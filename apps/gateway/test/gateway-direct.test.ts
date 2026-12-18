// Direct tests for apps/gateway/src/gateway.ts itself, without main.ts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { Server } from "node:http";
import { startGateway } from "../src/gateway.ts";

type Mode = "ok" | "no-usage" | "fail";

// A fake model server on loopback. In "ok" mode it answers 10 prompt tokens
// and 5 completion tokens.
function fakeUpstream(): Promise<{ url: string; mode: { m: Mode }; seen: { n: number }; close: () => void }> {
  const mode = { m: "ok" as Mode };
  const seen = { n: 0 };
  const s: Server = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      seen.n++;
      if (mode.m === "fail") {
        res.writeHead(500, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: { message: "boom" } }));
        return;
      }
      const reply = { id: "reply-1", choices: [{ message: { role: "assistant", content: "hello" } }] };
      if (mode.m === "no-usage") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(reply));
        return;
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ...reply, usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } }));
    });
  });
  return new Promise((ok) => s.listen(0, "127.0.0.1", () => {
    const a = s.address() as { port: number };
    ok({ url: `http://127.0.0.1:${a.port}`, mode, seen, close: () => { s.closeAllConnections(); s.close(); } });
  }));
}

// Built at run time rather than written out as a whole.
const adminValue = "admin-" + "test-value";
// 1 penny per token, in and out.
const prices = {
  "model-alpha": { inPerMillion: 1_000_000, outPerMillion: 1_000_000 },
  "model-beta": { inPerMillion: 1_000_000, outPerMillion: 1_000_000 },
};

async function setup() {
  const upstream = await fakeUpstream();
  const logs: Record<string, unknown>[] = [];
  const gw = await startGateway({
    prices,
    upstream: { baseUrl: upstream.url },
    adminToken: adminValue,
    port: 0,
    adminPort: 0,
    log: (line) => logs.push(line),
  });
  const adminHeaders = { Authorization: "Bearer " + adminValue, "Content-Type": "application/json" };
  const mint = async (over: Record<string, unknown> = {}) => {
    const r = await fetch(`${gw.adminUrl}/keys`, {
      method: "POST",
      headers: adminHeaders,
      body: JSON.stringify({
        jobId: "job-test-0001",
        budget: 1000,
        models: ["model-alpha"],
        expiresAt: "2099-01-01T00:00:00Z",
        maxTokensPerRequest: 100,
        ...over,
      }),
    });
    assert.equal(r.status, 201);
    const made = await r.json() as { id: string; token: string };
    return { id: made.id, bearer: "Bearer " + made.token };
  };
  const chat = (body: unknown, bearer?: string) => fetch(`${gw.url}/v1/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(bearer ? { Authorization: bearer } : {}),
    },
    body: JSON.stringify(body),
  });
  const done = async () => {
    await gw.close();
    upstream.close();
  };
  return { gw, upstream, logs, adminHeaders, mint, chat, done };
}

function refusalBody(res: Response) {
  assert.equal(res.headers.get("content-type"), "application/json");
  return res.json() as Promise<{ error?: { message?: string; type?: string } }>;
}

test("startGateway forwards a good request and settles it at the real usage", async () => {
  const env = await setup();
  try {
    const key = await env.mint();
    const res = await env.chat({
      model: "model-alpha",
      messages: [{ role: "user", content: "hello there" }],
      max_tokens: 100,
    }, key.bearer);
    assert.equal(res.status, 200);
    const reply = await res.json() as { choices?: { message?: { content?: string } }[] };
    assert.equal(reply.choices?.[0]?.message?.content, "hello");
    assert.equal(env.upstream.seen.n, 1);

    const viewRes = await fetch(`${env.gw.adminUrl}/keys/${key.id}`, { headers: env.adminHeaders });
    assert.equal(viewRes.status, 200);
    const view = await viewRes.json() as {
      id?: string;
      budget?: number;
      spent?: number;
      reserved?: number;
      requests?: number;
      closed?: boolean;
    };
    assert.equal(view.id, key.id);
    assert.equal(view.budget, 1000);
    assert.equal(view.spent, 15);
    assert.equal(view.reserved, 0);
    assert.equal(view.requests, 1);
    assert.equal(view.closed, false);

    assert.equal(env.logs.length, 1);
    const line = env.logs[0] as {
      key?: string;
      model?: string;
      inTokens?: number;
      outTokens?: number;
      cost?: number;
      result?: string;
    };
    assert.equal(line.key, key.id);
    assert.equal(line.model, "model-alpha");
    assert.equal(line.inTokens, 10);
    assert.equal(line.outTokens, 5);
    assert.equal(line.cost, 15);
    assert.equal(line.result, "ok");
  } finally {
    await env.done();
  }
});

test("startGateway refuses a request with no key", async () => {
  const env = await setup();
  try {
    const res = await env.chat({
      model: "model-alpha",
      messages: [{ role: "user", content: "hello" }],
      max_tokens: 100,
    });
    assert.equal(res.status, 401);
    const body = await refusalBody(res);
    assert.equal(body.error?.type, "agnti_refused");
    assert.equal(env.upstream.seen.n, 0);
  } finally {
    await env.done();
  }
});

test("startGateway refuses an unknown key", async () => {
  const env = await setup();
  try {
    const unknownBearer = "Bearer " + "agk_" + "a".repeat(32);
    const res = await env.chat({
      model: "model-alpha",
      messages: [{ role: "user", content: "hello" }],
      max_tokens: 100,
    }, unknownBearer);
    assert.equal(res.status, 401);
    const body = await refusalBody(res);
    assert.equal(body.error?.type, "agnti_refused");
    assert.equal(env.upstream.seen.n, 0);
  } finally {
    await env.done();
  }
});

test("startGateway refuses a model not allowed for the key and a model with no price", async () => {
  const env = await setup();
  try {
    const key = await env.mint({ models: ["model-alpha", "model-unpriced"] });

    const notAllowed = await env.chat({
      model: "model-beta",
      messages: [{ role: "user", content: "hello" }],
      max_tokens: 100,
    }, key.bearer);
    assert.equal(notAllowed.status, 403);
    const first = await refusalBody(notAllowed);
    assert.equal(first.error?.type, "agnti_refused");
    assert.equal(first.error?.message, "model not allowed for this key");

    const unpriced = await env.chat({
      model: "model-unpriced",
      messages: [{ role: "user", content: "hello" }],
      max_tokens: 100,
    }, key.bearer);
    assert.equal(unpriced.status, 403);
    const second = await refusalBody(unpriced);
    assert.equal(second.error?.type, "agnti_refused");
    assert.equal(second.error?.message, "no price for this model");
    assert.equal(env.upstream.seen.n, 0);
  } finally {
    await env.done();
  }
});

test("startGateway refuses max_tokens above the key's limit", async () => {
  const env = await setup();
  try {
    const key = await env.mint({ maxTokensPerRequest: 100 });
    const res = await env.chat({
      model: "model-alpha",
      messages: [{ role: "user", content: "hello" }],
      max_tokens: 101,
    }, key.bearer);
    assert.equal(res.status, 400);
    const body = await refusalBody(res);
    assert.equal(body.error?.type, "agnti_refused");
    assert.equal(body.error?.message, "max_tokens above this key's limit");
    assert.equal(env.upstream.seen.n, 0);
  } finally {
    await env.done();
  }
});

test("startGateway refuses a hold over the budget and charges nothing", async () => {
  const env = await setup();
  try {
    const key = await env.mint({ budget: 10 });
    const res = await env.chat({
      model: "model-alpha",
      messages: [{ role: "user", content: "hello there" }],
      max_tokens: 100,
    }, key.bearer);
    assert.equal(res.status, 402);
    const body = await refusalBody(res);
    assert.equal(body.error?.type, "agnti_refused");
    assert.equal(body.error?.message, "over budget");
    assert.equal(env.upstream.seen.n, 0);

    const viewRes = await fetch(`${env.gw.adminUrl}/keys/${key.id}`, { headers: env.adminHeaders });
    assert.equal(viewRes.status, 200);
    const view = await viewRes.json() as { spent?: number; reserved?: number };
    assert.equal(view.spent, 0);
    assert.equal(view.reserved, 0);
  } finally {
    await env.done();
  }
});

test("startGateway refuses the wrong route and wrong admin token", async () => {
  const env = await setup();
  try {
    const wrongRoute = await fetch(`${env.gw.url}/v1/chat/completions`);
    assert.equal(wrongRoute.status, 404);
    const routeBody = await refusalBody(wrongRoute);
    assert.equal(routeBody.error?.message, "only the chat route is open");

    const wrongAdmin = await fetch(`${env.gw.adminUrl}/keys/k_000000000000`, {
      headers: { Authorization: "Bearer " + "wrong-admin" },
    });
    assert.equal(wrongAdmin.status, 401);
    const adminBody = await refusalBody(wrongAdmin);
    assert.equal(adminBody.error?.message, "admin token required");

    const noSuchKey = await fetch(`${env.gw.adminUrl}/keys/k_000000000000`, { headers: env.adminHeaders });
    assert.equal(noSuchKey.status, 404);
    const keyBody = await refusalBody(noSuchKey);
    assert.equal(keyBody.error?.message, "no such key");
  } finally {
    await env.done();
  }
});
