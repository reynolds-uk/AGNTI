// A thinking model on the owner's own machine used its whole reply on thinking and gave no answer (28th December).
// With the owner's setting on, the gateway itself asks every model to answer without thinking first.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { startGateway, checkPrices } from "../src/index.ts";

const ADMIN = "test-admin-token-not-real";

async function setup(noThinking: boolean | undefined, budget = 100_000) {
  const bodies: string[] = [];
  const model = createServer((req, res) => {
    let text = "";
    req.on("data", (c) => { text += c; });
    req.on("end", () => {
      bodies.push(text);
      res.setHeader("Content-Type", "application/json");
      res.end('{"choices":[{"message":{"content":"hello"}}],"usage":{"prompt_tokens":1,"completion_tokens":1}}');
    });
  });
  await new Promise<void>((r) => model.listen(0, "127.0.0.1", () => r()));
  const gw = await startGateway({
    prices: checkPrices({ m: { inPerMillion: 1_000_000, outPerMillion: 1_000_000 } }), adminToken: ADMIN, port: 0, adminPort: 0, log: () => {},
    upstream: { baseUrl: `http://127.0.0.1:${(model.address() as AddressInfo).port}`, noThinking },
  });
  const key = (await (await fetch(`${gw.adminUrl}/keys`, {
    method: "POST", headers: { Authorization: `Bearer ${ADMIN}` },
    body: JSON.stringify({ jobId: "job-test-0001", budget, models: ["m"], expiresAt: "2099-01-01T00:00:00Z", maxTokensPerRequest: 10 }),
  })).json()) as { token: string };
  const ask = (extra: Record<string, unknown> = {}) => fetch(`${gw.url}/v1/chat/completions`, {
    method: "POST", headers: { Authorization: `Bearer ${key.token}` },
    body: JSON.stringify({ model: "m", max_tokens: 10, messages: [{ role: "user", content: "hi" }], ...extra }),
  });
  return { bodies, ask, done: async () => { await gw.close(); model.closeAllConnections(); model.close(); } };
}

test("with the setting on, every request asks for no thinking", async () => {
  const s = await setup(true);
  try {
    assert.equal((await s.ask()).status, 200);
    assert.equal((JSON.parse(s.bodies[0]) as { reasoning_effort?: string }).reasoning_effort, "none");
  } finally { await s.done(); }
});

test("with it off or left out, nothing is added", async () => {
  for (const off of [false, undefined]) {
    const s = await setup(off);
    try {
      assert.equal((await s.ask()).status, 200);
      assert.ok(!s.bodies[0].includes("reasoning"));
    } finally { await s.done(); }
  }
});

test("a job cannot set it, on or off", async () => {
  for (const on of [true, false]) {
    const s = await setup(on);
    try {
      assert.equal((await s.ask({ reasoning_effort: "high" })).status, 400);
      assert.equal(s.bodies.length, 0);
    } finally { await s.done(); }
  }
});

test("what is added counts in the worst case, like every other byte sent", async () => {
  const probe = await setup(true);
  await probe.ask();
  const sent = Buffer.byteLength(probe.bodies[0]);
  await probe.done();
  for (const [budget, status] of [[sent + 10, 200], [sent + 9, 402]] as const) {
    const s = await setup(true, budget);
    try { assert.equal((await s.ask()).status, status); } finally { await s.done(); }
  }
});
