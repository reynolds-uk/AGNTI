// R6 (the cap holds) and the parts of R5 that live in code: loopback only, an admin door
// jobs cannot use, and logs with no prompt and no key. Against a fake model server.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { Server } from "node:http";
import { startGateway, checkPrices } from "../src/index.ts";
import type { Gateway } from "../src/index.ts";

type Mode = "ok" | "no-usage" | "stream" | "stream-cut" | "fail" | "slow";

// A fake model server. It answers 10 prompt tokens and 5 completion tokens.
function fakeModel(): Promise<{ url: string; mode: { m: Mode }; seen: { n: number }; close: () => void }> {
  const mode = { m: "ok" as Mode };
  const seen = { n: 0 };
  const s: Server = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", async () => {
      seen.n++;
      const usage = { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 };
      const reply = { id: "x", choices: [{ message: { role: "assistant", content: "hello" } }] };
      if (mode.m === "fail") { res.writeHead(500); res.end("boom"); return; }
      if (mode.m === "slow") await new Promise((r) => setTimeout(r, 150));
      if (mode.m === "ok" || mode.m === "slow") { res.writeHead(200, { "Content-Type": "application/json" }); res.end(JSON.stringify({ ...reply, usage })); return; }
      if (mode.m === "no-usage") { res.writeHead(200, { "Content-Type": "application/json" }); res.end(JSON.stringify(reply)); return; }
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: "hel" } }] })}\n\n`);
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: "lo" } }] })}\n\n`);
      if (mode.m === "stream-cut") { res.destroy(); return; }
      res.write(`data: ${JSON.stringify({ choices: [], usage })}\n\n`);
      res.end("data: [DONE]\n\n");
    });
  });
  return new Promise((ok) => s.listen(0, "127.0.0.1", () => {
    const a = s.address() as { port: number };
    ok({ url: `http://127.0.0.1:${a.port}`, mode, seen, close: () => { s.closeAllConnections(); s.close(); } });
  }));
}

const ADMIN = "test-admin-token-not-real";
// 1 penny per token, in and out, so worst cases are easy to count.
const PRICES = checkPrices({ "small-model": { inPerMillion: 1_000_000, outPerMillion: 1_000_000 }, "unpriced-ok": { inPerMillion: 0, outPerMillion: 0 } });

async function setup(now?: () => number) {
  const model = await fakeModel();
  const logs: Record<string, unknown>[] = [];
  const gw = await startGateway({
    prices: PRICES, upstream: { baseUrl: model.url }, adminToken: ADMIN, port: 0, adminPort: 0, now, log: (l) => logs.push(l),
  });
  const mint = async (over: Partial<Record<string, unknown>> = {}) => {
    const r = await fetch(`${gw.adminUrl}/keys`, {
      method: "POST", headers: { Authorization: `Bearer ${ADMIN}` },
      body: JSON.stringify({ jobId: "job-test-0001", budget: 1000, models: ["small-model"], expiresAt: "2099-01-01T00:00:00Z", maxTokensPerRequest: 100, ...over }),
    });
    assert.equal(r.status, 201);
    return (await r.json()) as { id: string; token: string };
  };
  const done = async () => { await gw.close(); model.close(); };
  return { gw, model, logs, mint, done };
}

const ask = (gw: Gateway, token: string | null, body: Record<string, unknown>) =>
  fetch(`${gw.url}/v1/chat/completions`, {
    method: "POST",
    headers: token ? { Authorization: `Bearer ${token}`, "Content-Type": "application/json" } : { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
const msg = (text = "hi") => ({ model: "small-model", max_tokens: 50, messages: [{ role: "user", content: text }] });
// What the gateway holds for a request: the whole request as sent, plus max_tokens (1p a token at these prices).
const held = (body: Record<string, unknown>) => {
  const out: Record<string, unknown> = { ...body, max_tokens: body.max_tokens };
  if (body.stream) out.stream_options = { include_usage: true };
  return Buffer.byteLength(JSON.stringify(out)) + (body.max_tokens as number);
};
const spent = async (gw: Gateway, id: string) =>
  (await (await fetch(`${gw.adminUrl}/keys/${id}`, { headers: { Authorization: `Bearer ${ADMIN}` } })).json()) as { spent: number; reserved: number; budget: number };

test("R6: no key, an unknown key, an expired key and a closed key are all refused", async () => {
  let t = Date.parse("2026-12-15T15:00:00Z");
  const s = await setup(() => t);
  const k = await s.mint({ expiresAt: "2026-12-15T15:30:00Z" });
  assert.equal((await ask(s.gw, null, msg())).status, 401);
  assert.equal((await ask(s.gw, "agk_madeup", msg())).status, 401);
  assert.equal((await ask(s.gw, k.token, msg())).status, 200);
  t = Date.parse("2026-12-15T15:30:00Z");
  const expired = await ask(s.gw, k.token, msg());
  assert.equal(expired.status, 401);
  assert.match(JSON.stringify(await expired.json()), /expired/);
  t = Date.parse("2026-12-15T15:00:00Z");
  await fetch(`${s.gw.adminUrl}/keys/${k.id}`, { method: "DELETE", headers: { Authorization: `Bearer ${ADMIN}` } });
  assert.equal((await ask(s.gw, k.token, msg())).status, 401);
  assert.equal(s.model.seen.n, 1, "only the one good request reached the model");
  await s.done();
});

test("R6: a model not allowed, or with no price, is refused", async () => {
  const s = await setup();
  const k = await s.mint({ models: ["small-model", "no-price-model"] });
  assert.equal((await ask(s.gw, k.token, { ...msg(), model: "big-model" })).status, 403);
  assert.equal((await ask(s.gw, k.token, { ...msg(), model: "no-price-model" })).status, 403);
  assert.equal(s.model.seen.n, 0);
  await s.done();
});

test("R6: no size limit, or one above the key's limit, is refused; so is an oversized body", async () => {
  const s = await setup();
  const k = await s.mint();
  const { max_tokens: _drop, ...noLimit } = msg();
  assert.equal((await ask(s.gw, k.token, noLimit)).status, 400);
  assert.equal((await ask(s.gw, k.token, { ...msg(), max_tokens: 101 })).status, 400);
  assert.equal((await ask(s.gw, k.token, { ...msg(), max_tokens: 0 })).status, 400);
  assert.equal((await ask(s.gw, k.token, msg("x".repeat(1_100_000)))).status, 413);
  assert.equal(s.model.seen.n, 0);
  await s.done();
});

test("R6: a request that would pass the budget is refused before it reaches the model", async () => {
  const s = await setup();
  const k = await s.mint({ budget: 40 });
  const r = await ask(s.gw, k.token, msg());  // worst case is well over 40p
  assert.equal(r.status, 402);
  assert.equal(s.model.seen.n, 0);
  assert.equal((await spent(s.gw, k.id)).spent, 0);
  await s.done();
});

test("a normal reply is charged what it cost, and the hold is released", async () => {
  const s = await setup();
  const k = await s.mint();
  const r = await ask(s.gw, k.token, msg());
  assert.equal(r.status, 200);
  assert.equal(((await r.json()) as { choices: unknown[] }).choices.length, 1);
  const st = await spent(s.gw, k.id);
  assert.equal(st.spent, 15);  // 10 in + 5 out at 1p each
  assert.equal(st.reserved, 0);
  await s.done();
});

test("R6: a reply with no usage is charged the full reservation", async () => {
  const s = await setup();
  const k = await s.mint();
  s.model.mode.m = "no-usage";
  await (await ask(s.gw, k.token, msg())).text();
  const worst = held(msg());
  assert.equal((await spent(s.gw, k.id)).spent, worst);
  await s.done();
});

test("a streamed reply passes through and is charged from its usage", async () => {
  const s = await setup();
  const k = await s.mint();
  s.model.mode.m = "stream";
  const text = await (await ask(s.gw, k.token, { ...msg(), stream: true })).text();
  assert.match(text, /hel/);
  assert.match(text, /\[DONE\]/);
  assert.equal((await spent(s.gw, k.id)).spent, 15);
  await s.done();
});

test("R6: a cut stream is charged the full reservation", async () => {
  const s = await setup();
  const k = await s.mint();
  s.model.mode.m = "stream-cut";
  await ask(s.gw, k.token, { ...msg(), stream: true }).then((r) => r.text()).catch(() => "");
  await new Promise((r) => setTimeout(r, 50));
  const worst = held({ ...msg(), stream: true });
  const st = await spent(s.gw, k.id);
  assert.equal(st.spent, worst);
  assert.equal(st.reserved, 0);
  await s.done();
});

test("R6: a failing model is reported as a failure and charged in full (fail closed)", async () => {
  const s = await setup();
  const k = await s.mint();
  s.model.mode.m = "fail";
  assert.equal((await ask(s.gw, k.token, msg())).status, 502);
  const worst = held(msg());
  assert.equal((await spent(s.gw, k.id)).spent, worst);
  await s.done();
});

test("R6 PASS MARK: three jobs at once cannot pass the cap", async () => {
  const s = await setup();
  const worst = held(msg());
  const k = await s.mint({ budget: worst * 2 + 1 });  // room for two worst cases, not three
  s.model.mode.m = "slow";                            // all three are in flight together
  const codes = (await Promise.all([1, 2, 3].map(() => ask(s.gw, k.token, msg()).then(async (r) => { await r.text(); return r.status; })))).sort();
  assert.deepEqual(codes, [200, 200, 402]);
  const st = await spent(s.gw, k.id);
  assert.ok(st.spent <= st.budget, `${st.spent} > ${st.budget}`);
  assert.equal(st.reserved, 0);
  await s.done();
});

test("R6: twenty at once, three runs in a row, total charged never above the cap", async () => {
  for (let run = 0; run < 3; run++) {
    const s = await setup();
    const worst = held(msg());
    const k = await s.mint({ budget: worst * 5 + 3 });
    s.model.mode.m = run === 1 ? "no-usage" : "slow";
    const codes = await Promise.all(Array.from({ length: 20 }, () => ask(s.gw, k.token, msg()).then(async (r) => { await r.text(); return r.status; })));
    const st = await spent(s.gw, k.id);
    assert.equal(codes.filter((c) => c === 200).length, 5, `run ${run}`);
    assert.ok(st.spent <= st.budget, `run ${run}: ${st.spent} > ${st.budget}`);
    assert.equal(st.reserved, 0);
    await s.done();
  }
});

test("R5: the admin door needs its own token; a job's key does not open it", async () => {
  const s = await setup();
  const k = await s.mint();
  assert.equal((await fetch(`${s.gw.adminUrl}/keys`, { method: "POST", body: "{}" })).status, 401);
  assert.equal((await fetch(`${s.gw.adminUrl}/keys/${k.id}`, { headers: { Authorization: `Bearer ${k.token}` } })).status, 401);
  assert.equal((await fetch(`${s.gw.url}/keys`, { method: "POST", headers: { Authorization: `Bearer ${ADMIN}` }, body: "{}" })).status, 404, "the jobs' door has only the chat route");
  await s.done();
});

test("R5: logs hold no prompt text and no key; both doors are on loopback", async () => {
  const s = await setup();
  const k = await s.mint();
  const canary = "CANARY-7f3e9-do-not-log";
  await (await ask(s.gw, k.token, msg(canary))).text();
  s.model.mode.m = "fail";
  await (await ask(s.gw, k.token, msg(canary))).text();
  await (await ask(s.gw, "agk_wrong", msg(canary))).text();
  const all = JSON.stringify(s.logs);
  assert.ok(s.logs.length >= 2);
  assert.ok(!all.includes(canary), "no prompt text in logs");
  assert.ok(!all.includes(k.token), "no key in logs");
  assert.ok(!all.includes(ADMIN), "no admin token in logs");
  assert.match(s.gw.url, /^http:\/\/127\.0\.0\.1:/);
  assert.match(s.gw.adminUrl, /^http:\/\/127\.0\.0\.1:/);
  await s.done();
});

test("keys are stored only as a hash, and minting checks what it is given", async () => {
  const s = await setup();
  const k = await s.mint();
  assert.match(k.token, /^agk_[A-Za-z0-9_-]{43}$/);
  assert.ok(!JSON.stringify([...(s.gw.keys as unknown as { byHash: Map<string, unknown> }).byHash.keys()]).includes(k.token));
  for (const bad of [{ budget: -1 }, { budget: 1.5 }, { models: [] }, { jobId: "X" }, { maxTokensPerRequest: 0 }, { expiresAt: "soon" }]) {
    const r = await fetch(`${s.gw.adminUrl}/keys`, {
      method: "POST", headers: { Authorization: `Bearer ${ADMIN}` },
      body: JSON.stringify({ jobId: "job-test-0001", budget: 10, models: ["small-model"], expiresAt: "2099-01-01T00:00:00Z", maxTokensPerRequest: 10, ...bad }),
    });
    assert.equal(r.status, 400, JSON.stringify(bad));
  }
  assert.throws(() => checkPrices({ m: { inPerMillion: 1.5, outPerMillion: 1 } }));
  await s.done();
});

test("only text messages are accepted, so counting bytes as tokens stays a safe upper bound", async () => {
  const s = await setup();
  const k = await s.mint();
  const image = { model: "small-model", max_tokens: 10, messages: [{ role: "user", content: [{ type: "image_url", image_url: { url: "data:," } }] }] };
  assert.equal((await ask(s.gw, k.token, image)).status, 400);
  const parts = { model: "small-model", max_tokens: 10, messages: [{ role: "user", content: [{ type: "text", text: "hi" }] }] };
  assert.equal((await ask(s.gw, k.token, parts)).status, 200);
  assert.equal(s.model.seen.n, 1);
  await s.done();
});
