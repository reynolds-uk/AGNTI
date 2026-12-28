// A key may use tools only if it was minted with `tools: true`. Every other key, and so every key
// agnti-priv mints today, sends the model no tools and hands the engine no tool call.
import { test } from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { startGateway, checkPrices } from "../src/index.ts";
import { TOOL_FIELDS, dropOffer, dropToolCalls, usesTools } from "../src/tools.ts";

type Json = Record<string, any>;
const T = { timeout: 15_000 };
const ADMIN = "test-admin-token-not-real";
const PRICES = checkPrices({ "small-model": { inPerMillion: 1_000_000, outPerMillion: 1_000_000 } });
const USAGE = { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 };
const HELLO = JSON.stringify({ id: "x", choices: [{ message: { role: "assistant", content: "hello" }, finish_reason: "stop" }], usage: USAGE });

async function setup(t: TestContext) {
  const bodies: Json[] = [];
  /** What the fake model answers: whole text, or the pieces of a stream. */
  const answer: { status: number; whole: string; pieces: (string | Uint8Array)[] } = { status: 200, whole: HELLO, pieces: [] };
  const model = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", async () => {
      const b = JSON.parse(raw) as Json;
      bodies.push(b);
      if (b.stream !== true) { res.writeHead(answer.status, { "Content-Type": "application/json" }); res.end(answer.whole); return; }
      res.writeHead(answer.status, { "Content-Type": "text/event-stream" });
      for (const p of answer.pieces) { res.write(p); await new Promise((r) => setTimeout(r, 5)); }
      res.end();
    });
  });
  await new Promise<void>((ok) => model.listen(0, "127.0.0.1", ok));
  const logs: Json[] = [];
  const gw = await startGateway({
    prices: PRICES, upstream: { baseUrl: `http://127.0.0.1:${(model.address() as { port: number }).port}` },
    adminToken: ADMIN, port: 0, adminPort: 0, log: (l) => logs.push(l),
  });
  t.after(async () => { await gw.close(); model.closeAllConnections(); model.close(); });
  const admin = { Authorization: `Bearer ${ADMIN}` };
  const mintRaw = (over: Json) => fetch(`${gw.adminUrl}/keys`, {
    method: "POST", headers: admin,
    // Exactly the five fields agnti-priv sends (apps/helper/priv/mint.ts), and whatever the test adds.
    body: JSON.stringify({ jobId: "job-test-0001", budget: 1_000_000, models: ["small-model"], expiresAt: "2099-01-01T00:00:00Z", maxTokensPerRequest: 100, ...over }),
  });
  const mint = async (over: Json = {}) => {
    const r = await mintRaw(over);
    assert.equal(r.status, 201);
    const k = (await r.json()) as { id: string; token: string };
    return {
      ...k,
      ask: async (body: Json | string) => {
        const res = await fetch(`${gw.url}/v1/chat/completions`, {
          method: "POST", headers: { Authorization: `Bearer ${k.token}`, "Content-Type": "application/json" },
          body: typeof body === "string" ? body : JSON.stringify(body),
        });
        return { status: res.status, text: await res.text() };
      },
      view: async () => (await (await fetch(`${gw.adminUrl}/keys/${k.id}`, { headers: admin })).json()) as Json,
    };
  };
  return { bodies, answer, logs, mint, mintRaw };
}

const msg = { model: "small-model", max_tokens: 50, messages: [{ role: "user", content: "hi" }] };
const tool = (name: unknown) => ({ type: "function", function: { name, description: "SECRET-DESCRIPTION", parameters: { type: "object" } } });
const call = (name = "shell") => ({ id: "call_1", type: "function", function: { name, arguments: "{\"command\":\"SECRET-ARGUMENT\"}" } });
const events = (...list: unknown[]) => list.map((e) => `data: ${typeof e === "string" ? e : JSON.stringify(e)}\n\n`);
/** What an engine would read from a stream. */
const read = (text: string) => text.split("\n").filter((l) => l.startsWith("data: ") && l !== "data: [DONE]").map((l) => JSON.parse(l.slice(6)) as Json);

test("a key minted as agnti-priv mints it forwards no tools, and the rest of the request is unchanged", T, async (t) => {
  const s = await setup(t);
  const k = await s.mint();
  const rest = { ...msg, temperature: 0.2, seed: 7 };
  const r = await k.ask({ ...rest, tools: [tool("load_skill")], tool_choice: "auto" });
  assert.equal(r.status, 200);
  assert.equal(r.text, HELLO, "a reply with no tool call reaches the engine byte for byte");
  assert.deepEqual(s.bodies, [rest]);
  assert.deepEqual(s.logs, [{
    key: k.id, model: "small-model", inTokens: 10, outTokens: 5, cost: 15, result: "ok",
    dropped: ["tools", "tool_choice"], toolsDropped: 1, toolNames: ["load_skill"],
  }]);
  const v = await k.view();
  assert.deepEqual([v.tools, v.toolsDropped, v.toolCallsDropped, v.spent, v.reserved, v.requests, v.closed], [false, 1, 0, 15, 0, 1, false]);
});

test("a key minted with tools: true forwards the tool fields unchanged, and the reply's tool calls too", T, async (t) => {
  const s = await setup(t);
  const k = await s.mint({ tools: true });
  const body = { ...msg, tools: [tool("load_skill"), tool("shell")], tool_choice: { type: "function", function: { name: "shell" } } };
  s.answer.whole = JSON.stringify({ choices: [{ message: { role: "assistant", content: null, tool_calls: [call()] }, finish_reason: "tool_calls" }], usage: USAGE });
  assert.equal((await k.ask(body)).text, s.answer.whole);
  assert.deepEqual(s.bodies[0], body);
  s.answer.pieces = [": hello\n", "event: x\n", ...events({ choices: [{ delta: { tool_calls: [{ index: 0, ...call() }] } }] }, "not json", { choices: [], usage: USAGE }, "[DONE]")];
  assert.equal((await k.ask({ ...body, stream: true })).text, s.answer.pieces.join(""), "a stream passes byte for byte");
  assert.deepEqual(s.logs.map((l) => Object.keys(l)), [0, 1].map(() => ["key", "model", "inTokens", "outTokens", "cost", "result"]));
  const v = await k.view();
  assert.deepEqual([v.tools, v.toolsDropped, v.toolCallsDropped, v.spent], [true, 0, 0, 30]);
});

test("only the value true allows tools: false and a misspelt field do not, and any other value mints no key", T, async (t) => {
  const s = await setup(t);
  for (const over of [{ tools: false }, { Tools: true }, { allowTools: true }, { toolsDropped: -5, toolCallsDropped: -5 }]) {
    const k = await s.mint(over);
    await k.ask({ ...msg, tools: [tool("a")] });
    assert.equal("tools" in s.bodies.at(-1)!, false, JSON.stringify(over));
    const v = await k.view();
    assert.deepEqual([v.tools, v.toolsDropped, v.toolCallsDropped], [false, 1, 0]);
  }
  for (const tools of ["true", "false", 1, 0, null, [], {}]) {
    const r = await s.mintRaw({ tools });
    assert.equal(r.status, 400, JSON.stringify(tools));
    assert.match(await r.text(), /tools must be true or false/);
  }
});

test("odd shapes in the tool fields are dropped whole, never forwarded and never written out", T, async (t) => {
  const s = await setup(t);
  const k = await s.mint();
  const deep = `${"{\"a\":".repeat(20_000)}1${"}".repeat(20_000)}`;
  const rows: [string, number, string[]][] = [
    ["\"SECRET-TEXT\"", 1, ["(no name)"]],
    ["null", 0, []],
    ["true", 1, ["(no name)"]],
    ["[]", 0, []],
    ["[null, 3, \"SECRET-TEXT\", [], {}, {\"function\": null}, {\"function\": {\"name\": {\"x\": 1}}}]", 7, Array(7).fill("(no name)")],
    ["{\"name\": \"lone\"}", 1, ["lone"]],
    [deep, 1, ["(no name)"]],
    [`[${deep}]`, 1, ["(no name)"]],
  ];
  for (const [value, count, names] of rows) {
    const what = value.slice(0, 60);
    const r = await k.ask(`${JSON.stringify(msg).slice(0, -1)},"tools":${value},"tool_choice":${value}}`);
    assert.equal(r.status, 200, what);
    assert.deepEqual(s.bodies.at(-1), msg, what);
    const line = s.logs.at(-1)!;
    assert.deepEqual([line.dropped, line.toolsDropped, line.toolNames], [["tools", "tool_choice"], count, names], what);
  }
  assert.ok(!JSON.stringify(s.logs).includes("SECRET"));
  assert.equal((await k.view()).toolsDropped, rows.reduce((n, r) => n + r[1], 0));
});

test("the older and rarer tool fields stay refused for every key, in the same words", T, async (t) => {
  const s = await setup(t);
  for (const k of [await s.mint(), await s.mint({ tools: true })]) {
    for (const f of ["parallel_tool_calls", "functions", "function_call"]) {
      const r = await k.ask({ ...msg, [f]: [] });
      assert.equal(r.status, 400);
      assert.equal(JSON.parse(r.text).error.message, `field not allowed: ${f}`);
    }
  }
  assert.equal(s.bodies.length, 0);
  // Were the allowed list ever longer, a key without tools would still drop all five.
  const body: Json = { model: "m", ...Object.fromEntries(TOOL_FIELDS.map((f) => [f, "x"])) };
  assert.deepEqual(dropOffer(body)?.dropped, [...TOOL_FIELDS]);
  assert.deepEqual(body, { model: "m" });
  assert.equal(dropOffer(body), undefined);
});

test("the log takes tool names only: cleaned, cut to 64 letters, 20 at most, never a key or a description", T, async (t) => {
  const s = await setup(t);
  const k = await s.mint();
  const names = ["a\nb\u001b[31m\u0000\u202e\u2028é z", "n".repeat(10_000), k.token, ...Array.from({ length: 40 }, (_, i) => `t${i}`)];
  await k.ask({ ...msg, messages: [{ role: "user", content: "SECRET-PROMPT" }], tools: names.map(tool) });
  const line = s.logs[0];
  assert.equal(line.toolsDropped, 43);
  assert.equal(line.toolNames.length, 20);
  assert.deepEqual(line.toolNames.slice(0, 4), ["a?b??31m?????z", "n".repeat(64), "(hidden)", "t0"]);
  for (const n of line.toolNames) assert.match(n, /^[A-Za-z0-9_.:/?()-]{1,64}$/);
  const text = JSON.stringify(s.logs);
  assert.ok(!text.includes("SECRET") && !text.includes(k.token));
  assert.ok(text.length < 2000);
});

test("the hold, the cap and the refusal words are as before; the hold is for the request as forwarded", T, async (t) => {
  const s = await setup(t);
  const worst = Buffer.byteLength(JSON.stringify(msg)) + 50; // 1p a token, in and out
  const big = { ...msg, tools: [{ ...tool("t"), x: "y".repeat(20_000) }] };
  const enough = await s.mint({ budget: worst });
  assert.equal((await enough.ask(big)).status, 200, "dropped tools cost nothing");
  const over = await enough.ask(big);
  assert.deepEqual([over.status, JSON.parse(over.text).error.message], [402, "over budget"]);
  const short = await s.mint({ budget: worst - 1 });
  assert.equal((await short.ask(big)).status, 402);
  const v = await short.view();
  assert.deepEqual([v.spent, v.reserved, v.requests, v.toolsDropped], [0, 0, 0, 0], "nothing forwarded, so nothing counted");
  for (const [change, status, words] of [
    [{ model: "other" }, 403, "model not allowed for this key"],
    [{ max_tokens: 101 }, 400, "max_tokens above this key's limit"],
    [{ max_tokens: undefined }, 400, "set max_tokens"],
    [{ messages: "x" }, 400, "messages required"],
    [{ messages: [{ role: "tool", content: null }] }, 400, "text messages only"],
    [{ n: 2 }, 400, "field not allowed: n"],
  ] as const) {
    const r = await short.ask({ ...big, ...change });
    assert.deepEqual([r.status, JSON.parse(r.text).error.message], [status, words]);
  }
  // A failing model is still charged the whole hold, and what was dropped is still on the line.
  s.answer.status = 500;
  const failing = await s.mint({ budget: worst });
  assert.equal((await failing.ask(big)).status, 502);
  assert.equal((await failing.view()).spent, worst);
  assert.deepEqual([s.logs.at(-1)!.result, s.logs.at(-1)!.toolsDropped], ["upstream 500: charged in full", 1]);
});

test("a conversation that already holds a tool call or a tool's answer is refused on a key without tools", T, async (t) => {
  const s = await setup(t);
  const no = await s.mint();
  const yes = await s.mint({ tools: true });
  const user = { role: "user", content: "hi" };
  for (const m of [
    { role: "assistant", content: null, tool_calls: [call()] },
    { role: "assistant", content: "x", tool_calls: "odd" },
    { role: "assistant", content: "x", function_call: { name: "shell", arguments: "{}" } },
    { role: "tool", content: "SECRET-RESULT", tool_call_id: "call_1" },
    { role: " Tool", content: "x" },
    { role: "function", name: "shell", content: "x" },
    { role: "user", content: "x", tool_call_id: "call_1" },
    { role: "system", content: "x", tools: [tool("shell")] },
  ]) {
    const body = { ...msg, messages: [user, m, user] };
    const r = await no.ask(body);
    assert.equal(r.status, 400, JSON.stringify(m));
    assert.equal(JSON.parse(r.text).error.message, "this key has no tools: a message holds a tool call or a tool's answer");
    assert.equal((await yes.ask(body)).status, 200, JSON.stringify(m));
    assert.deepEqual(s.bodies.at(-1), body);
  }
  assert.equal(s.bodies.length, 8, "only the key with tools reached the model");
  assert.ok(!JSON.stringify(s.logs).includes("SECRET"));
  const v = await no.view();
  assert.deepEqual([v.spent, v.reserved, v.requests], [0, 0, 0]);
  const plain = { ...msg, messages: [user, { role: "assistant", content: "hello", tool_calls: [], function_call: null }, user] };
  assert.equal((await no.ask(plain)).status, 200, "an empty list or null is no tool call");
  assert.deepEqual([usesTools(null), usesTools("tool"), usesTools([])], [false, false, false]);
});

test("a whole reply that asks for a tool reaches the engine without the call, charged and counted", T, async (t) => {
  const s = await setup(t);
  const k = await s.mint();
  s.answer.whole = JSON.stringify({
    id: "x",
    choices: [{ index: 0, message: { role: "assistant", content: "I will look", tool_calls: [call(), call()], function_call: { name: "old", arguments: "" } }, finish_reason: "tool_calls" }],
    usage: USAGE,
  });
  const r = await k.ask(msg);
  assert.equal(r.status, 200);
  assert.deepEqual(JSON.parse(r.text), { id: "x", choices: [{ index: 0, message: { role: "assistant", content: "I will look" }, finish_reason: "stop" }], usage: USAGE });
  assert.deepEqual(s.logs, [{ key: k.id, model: "small-model", inTokens: 10, outTokens: 5, cost: 15, result: "ok", toolCallsDropped: 3 }]);
  const v = await k.view();
  assert.deepEqual([v.toolCallsDropped, v.spent, v.reserved], [3, 15, 0]);
});

test("a streamed reply that asks for a tool reaches the engine without the call, however the bytes are cut", T, async (t) => {
  const s = await setup(t);
  const k = await s.mint();
  const delta = (d: Json, finish: string | null = null) => ({ id: "x", choices: [{ index: 0, delta: d, finish_reason: finish }] });
  const text = [
    ": SECRET-COMMENT\n\n",
    ...events(
      delta({ role: "assistant", content: "caf\u00e9 " }),
      delta({ tool_calls: [{ index: 0, ...call() }] }),
      delta({ tool_calls: [{ index: 0, function: { arguments: "SECRET-MORE" } }] }),
      delta({ content: "done", tool_calls: [{ index: 1, ...call() }] }),
      delta({}, "tool_calls"),
      { choices: [], usage: USAGE },
      "[DONE]",
    ),
  ].join("");
  const bytes = Buffer.from(text);
  const cuts = [bytes.length, 1000, 97, 13];
  for (const size of cuts) {
    s.answer.pieces = [];
    for (let i = 0; i < bytes.length; i += size) s.answer.pieces.push(bytes.subarray(i, i + size));
    const r = await k.ask({ ...msg, stream: true, tools: [tool("load_skill")] });
    assert.equal(r.status, 200);
    assert.ok(!r.text.includes("SECRET") && !r.text.includes("tool_calls") && !r.text.includes("shell"), r.text);
    assert.deepEqual(read(r.text), [
      delta({ role: "assistant", content: "caf\u00e9 " }), delta({}), delta({}), delta({ content: "done" }), delta({}, "stop"), { choices: [], usage: USAGE },
    ]);
    assert.ok(r.text.startsWith(":\n\n") && r.text.endsWith("data: [DONE]\n\n"));
    assert.deepEqual(s.bodies.at(-1), { ...msg, stream: true, stream_options: { include_usage: true } });
    const line = s.logs.at(-1)!;
    assert.deepEqual([line.cost, line.result, line.toolsDropped, line.toolCallsDropped], [15, "ok", 1, 2]);
  }
  const v = await k.view();
  assert.deepEqual([v.spent, v.reserved, v.toolCallsDropped], [15 * cuts.length, 0, 2 * cuts.length]);
});

test("on a key without tools, a stream line the gateway cannot read is not passed on; a cut stream is still charged in full", T, async (t) => {
  const s = await setup(t);
  const k = await s.mint();
  const bad = JSON.stringify({ choices: [{ delta: { tool_calls: [call()] } }] });
  s.answer.pieces = [
    "event: x\n", `: a\rdata: ${bad}\n\n`, `data: {}\rdata: ${bad}\n\n`, `data: ${bad.slice(0, 20)}\ndata: ${bad.slice(20)}\n\n`,
    ...events({ choices: [{ delta: { content: "ok" } }] }, { choices: [], usage: USAGE }, "[DONE]"), `data: ${bad}`,
  ];
  const r = await k.ask({ ...msg, stream: true });
  assert.ok(!r.text.includes("tool_calls") && !r.text.includes("SECRET") && !r.text.includes("event:"), r.text);
  assert.deepEqual(read(r.text), [{ choices: [{ delta: { content: "ok" } }] }, { choices: [], usage: USAGE }]);
  assert.equal(s.logs.at(-1)!.result, "ok");
  s.answer.pieces = events({ choices: [{ delta: { content: "ok" } }] });
  await k.ask({ ...msg, stream: true });
  assert.equal(s.logs.at(-1)!.result, "stream cut: charged in full");
  const full = Buffer.byteLength(JSON.stringify({ ...msg, stream: true, stream_options: { include_usage: true } })) + 50;
  assert.equal((await k.view()).spent, 15 + full);
});

test("dropToolCalls leaves alone what it does not know, and an empty tool_calls list", () => {
  for (const v of [null, 3, "x", [], {}, { choices: "x" }, { choices: [null, 3, {}, { message: "x", delta: null }] }, { choices: [{ message: { content: "a", tool_calls: [] }, finish_reason: "length" }] }]) {
    const seen = new Set<string>();
    const before = JSON.stringify(v);
    assert.equal(dropToolCalls(v, seen), false, before);
    assert.equal(JSON.stringify(v), before);
    assert.equal(seen.size, 0);
  }
});
