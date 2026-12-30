// What real model servers send that an answer without a word about it would hide: an answer cut off, one held back, text in
// parts, and a setting that a local server refuses.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import { streamChat, ModelError } from "../src/model/client.ts";
import type { ModelSettings } from "../src/model/client.ts";
import { failureWords } from "../src/ais/words.ts";

async function listen(handler: (body: Record<string, unknown>, res: ServerResponse) => void) {
  const server = createServer(async (req: IncomingMessage, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    handler(JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>, res);
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  return { url: `http://127.0.0.1:${(server.address() as { port: number }).port}`, close: () => new Promise<void>((done) => { server.close(() => done()); server.closeAllConnections(); }) };
}
const line = (choice: unknown, more: object = {}) => `data: ${JSON.stringify({ choices: [choice], ...more })}\n\n`;
async function read(s: ModelSettings): Promise<{ text: string; error: ModelError | null }> {
  let text = "";
  try { for await (const p of streamChat(s, [{ role: "user", content: "Hello" }])) text += p; return { text, error: null }; } catch (e) { assert.ok(e instanceof ModelError, String(e)); return { text, error: e }; }
}

test("an answer that was cut off or held back says so, keeps its words, and is counted", async () => {
  let lines: string[] = [];
  const s = await listen((_, res) => { res.writeHead(200); res.end(lines.join("")); });
  try {
    for (const root of [undefined, `${s.url}/v1`]) {
      const used: unknown[] = [];
      const ask = () => read({ baseUrl: s.url, model: "m", timeoutMs: 5_000, maxTokens: 32, ...(root === undefined ? {} : { root, used: (u) => used.push(u) }) });
      lines = [line({ delta: { content: "Half an ans" } }), line({ delta: {}, finish_reason: "length" }), ...(root === undefined ? [] : [`data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 3, completion_tokens: 32 } })}\n\n`]), "data: [DONE]\n\n"];
      const cut = await ask();
      assert.deepEqual([cut.text, cut.error?.why, cut.error?.kind], ["Half an ans", "cut", "refused"]);
      assert.match(failureWords(cut.error, "Strong AI"), /^Strong AI stopped before the end/);
      if (root !== undefined) assert.deepEqual(used, [{ in: 3, out: 32 }]);
      lines = [line({ delta: { content: null }, finish_reason: "content_filter" }), "data: [DONE]\n\n"];
      const held = await ask();
      assert.deepEqual([held.text, held.error?.why], ["", "held"]);
      assert.match(failureWords(held.error, "Strong AI"), /own filter held its answer back/);
      lines = [line({ delta: { content: "Whole." } }), line({ delta: {}, finish_reason: "stop" }), "data: [DONE]\n\n"];
      assert.deepEqual(await ask(), { text: "Whole.", error: null });
    }
  } finally { await s.close(); }
});

test("text in parts is read, without the part that is its thinking", async () => {
  const s = await listen((_, res) => {
    res.writeHead(200);
    res.end([line({ delta: { content: [{ type: "thinking", thinking: [{ type: "text", text: "SECRET" }] }] } }), line({ delta: { content: [{ type: "text", text: "The " }, { type: "text", text: "answer." }] } }), "data: [DONE]\n\n"].join(""));
  });
  try { assert.deepEqual(await read({ baseUrl: s.url, model: "m", timeoutMs: 5_000, maxTokens: 32 }), { text: "The answer.", error: null }); } finally { await s.close(); }
});

test("a local server that refuses to be told not to think is asked again without that, once and from then on", async () => {
  const seen: unknown[] = [];
  const s = await listen((body, res) => {
    seen.push(body.reasoning_effort);
    if (body.reasoning_effort !== undefined) { res.writeHead(400); res.end(JSON.stringify({ message: "1 validation error: reasoning_effort: Input should be 'low', 'medium' or 'high'" })); return; }
    res.writeHead(200); res.end(`${line({ delta: { content: "Hello." } })}data: [DONE]\n\n`);
  });
  try {
    const settings = { baseUrl: s.url, model: "m", timeoutMs: 5_000, maxTokens: 32 };
    assert.deepEqual(await read(settings), { text: "Hello.", error: null });
    assert.deepEqual(await read(settings), { text: "Hello.", error: null });
    assert.deepEqual(seen, ["none", undefined, undefined]);
  } finally { await s.close(); }
  const other = await listen((_, res) => { res.writeHead(400); res.end("no such model"); });
  try { assert.equal((await read({ baseUrl: other.url, model: "m", timeoutMs: 5_000, maxTokens: 32 })).error?.status, 400); } finally { await other.close(); }
});
