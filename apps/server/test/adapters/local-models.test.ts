import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { LocalModels } from "../../src/ais/adapters/local-models.ts";
import { clearModelListCache } from "../../src/model/list.ts";
import type { ModelSettings } from "../../src/model/client.ts";

afterEach(clearModelListCache);
const settings = { baseUrl: "http://127.0.0.1:1", model: "", timeoutMs: 1000, maxTokens: 100 } as ModelSettings;

/** A model server that is not there, or has these models and sends these lines when one is fetched. */
function server(o: { models?: string[]; own?: boolean; lines?: AsyncIterable<string> | string[]; status?: number }) {
  const asked: string[] = [];
  const fetchFn = (async (url: string, init?: RequestInit) => {
    asked.push(`${init?.method ?? "GET"} ${new URL(url).pathname} ${typeof init?.body === "string" ? init.body : ""}`.trim());
    if (o.models === undefined) throw new TypeError("fetch failed");
    if (url.endsWith("/v1/models")) return Response.json({ data: o.models.map((id) => ({ id })) });
    if (o.own === false) return new Response("", { status: 404 });
    if (url.endsWith("/api/version")) return Response.json({ version: "1" });
    if ((o.status ?? 200) !== 200) return new Response("", { status: o.status });
    const enc = new TextEncoder();
    return new Response(new ReadableStream({
      async start(c) {
        init?.signal?.addEventListener("abort", () => { try { c.error(init.signal!.reason); } catch { /* over */ } });
        try { for await (const l of o.lines ?? []) c.enqueue(enc.encode(l)); c.close(); } catch { /* stopped */ }
      },
    }));
  }) as typeof fetch;
  const chosen: string[] = [];
  return { asked, chosen, local: new LocalModels({ server: () => settings, choose: (m) => { chosen.push(m); }, fetchFn, memory: 16 }) };
}
const settled = async (l: LocalModels) => { for (let i = 0; i < 200; i++) { const v = await l.view(); if (v.fetching === null) return v; await new Promise((ok) => setTimeout(ok, 5)); } throw new Error("it never ended"); };

test("without a model server the program is named, and nothing is offered", async () => {
  const v = await server({}).local.view();
  assert.deepEqual([v.running, v.models, v.offers], [false, [], []]);
  assert.match(v.page, /^https:/);
});

test("what fits the computer's memory is offered, without what is there already; another kind of server is offered nothing", async () => {
  const v = await server({ models: ["qwen3.5:4b", "some-embedder", "large:120b-cloud"] }).local.view();
  assert.deepEqual(v.models, ["qwen3.5:4b"], "one that can't answer, and one that runs elsewhere, are left out");
  assert.deepEqual(v.offers.map((x) => x.model), ["qwen3.5:9b"]);
  clearModelListCache();
  const other = await server({ models: ["a-model"], own: false }).local.view();
  assert.deepEqual([other.running, other.offers], [true, []]);
});

test("a model is fetched, how far it is can be seen, and it is chosen once it is whole", async () => {
  let go: () => void = () => {};
  const half = new Promise<void>((ok) => { go = ok; });
  async function* lines() {
    yield '{"status":"pulling manifest"}\n{"status":"pulling a","digest":"a","total":100,"compl'; yield 'eted":40}\n';
    await half;
    yield '{"status":"pulling a","digest":"a","total":100,"completed":100}\n{"status":"success"}\n';
  }
  const { local, chosen, asked } = server({ models: [], lines: lines() });
  assert.deepEqual(local.fetch("qwen3.5:4b"), { ok: true });
  for (let i = 0; i < 100 && (await local.view()).fetching?.done !== 40; i++) await new Promise((ok) => setTimeout(ok, 5));
  assert.deepEqual((await local.view()).fetching, { model: "qwen3.5:4b", done: 40 });
  assert.equal(local.fetch("another").ok, false, "one at a time");
  assert.equal(local.fetch("qwen3.5:4b").ok, true, "the same one, pressed twice, is one");
  assert.deepEqual(chosen, []);
  go();
  assert.equal((await settled(local)).wrong, null);
  assert.deepEqual(chosen, ["qwen3.5:4b"]);
  assert.equal(asked.filter((a) => a.startsWith("POST")).length, 1);
});

test("one that ends early, is not known or finds no room is not chosen, and says why", async () => {
  for (const [lines, words] of [
    [['{"status":"pulling a","digest":"a","total":100,"completed":60}\n'], /before it was whole/], [['{"error":"pull model manifest: file does not exist"}\n'], /no model of that name/], [['{"error":"write: no space left on device"}\n'], /room on the disk/],
  ] as const) {
    clearModelListCache();
    const { local, chosen } = server({ models: [], lines: [...lines] });
    local.fetch("a-model");
    assert.match((await settled(local)).wrong ?? "", words);
    assert.deepEqual(chosen, []);
  }
});

test("a stopped one says nothing is wrong, and a name that leads elsewhere is refused", async () => {
  async function* never() { yield '{"status":"pulling manifest"}\n'; await new Promise(() => {}); }
  const { local, chosen } = server({ models: [], lines: never() });
  for (const name of ["", "../up", "a b", "large:120b-cloud", "http://x"]) assert.equal(local.fetch(name).ok, false, name);
  local.fetch("a-model");
  local.stop();
  assert.equal((await settled(local)).wrong, null);
  assert.deepEqual(chosen, []);
  assert.deepEqual(await local.choose("not-here"), { ok: false, error: "That model is not on this computer." });
});

test("a model the owner chose meanwhile is not replaced by one that arrives", async () => {
  const { chosen } = server({}), { local: other } = server({ models: ["other"], lines: ['{"status":"success"}\n'] });
  let now = "first";
  const local = new LocalModels({ server: () => settings, choose: (m) => { chosen.push(m); }, chosen: () => now, fetchFn: ((...a: Parameters<typeof fetch>) => (other as unknown as { ask: typeof fetch }).ask(...a)) as typeof fetch, memory: 16 });
  local.fetch("a-model");
  now = "second";
  await settled(local);
  assert.deepEqual(chosen, []);
});

test("a model that is there under a longer name is not offered again", async () => {
  const v = await server({ models: ["qwen3.5:4b-q4_K_M", "qwen3.5:9bx"] }).local.view();
  assert.deepEqual(v.offers.map((o) => o.model), ["qwen3.5:9b"]);
});
