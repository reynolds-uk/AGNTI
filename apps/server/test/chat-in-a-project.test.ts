// T78-01: a question asked inside one project is answered from that project's items alone.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/index.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
const KITCHEN = "alderbrook-1";
const GARDEN = "birchfield-2";
const NOWHERE = "cedarholm-3";
const SHUT = "dovecote-4";
const ENV_KEYS = ["AGNTI_MODEL", "AGNTI_MODEL_URL", "AGNTI_MODEL_TIMEOUT_MS", "AGNTI_MODEL_MAX_TOKENS", "AGNTI_CONTEXT_WORDS"];

type T = { after: (fn: () => void | Promise<void>) => void };

async function listenModel(prompts: string[]) {
  const server = createServer((req, res) => {
    void (async () => {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(Buffer.from(chunk));
      prompts.push(Buffer.concat(chunks).toString("utf8"));
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: "It is in the record [1]." } }] })}\n\n`);
      res.end("data: [DONE]\n\n");
    })().catch(() => { if (!res.writableEnded) res.end(); });
  });
  await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("model stand-in has no port");
  return {
    url: `http://127.0.0.1:${address.port}`,
    close: () => new Promise<void>((resolve) => { server.close(() => resolve()); server.closeAllConnections(); }),
  };
}

async function start(t: T, prompts: string[]) {
  const saved = new Map<string, string | undefined>();
  for (const key of ENV_KEYS) { saved.set(key, process.env[key]); delete process.env[key]; }
  const model = await listenModel(prompts);
  process.env.AGNTI_MODEL = "stand-in-model";
  process.env.AGNTI_MODEL_URL = model.url;
  const root = mkdtempSync(join(tmpdir(), "agnti-chat-project-"));
  const data = join(root, "data");
  const server = await startServer({ dataDir: data, port: 0 });
  t.after(async () => {
    await server.close();
    await model.close();
    for (const [key, value] of saved) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
    rmSync(root, { recursive: true, force: true });
  });
  const code = readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();
  const response = await fetch(`${server.url}/api/session`, { method: "POST", headers: H, body: JSON.stringify({ code }) });
  assert.equal(response.status, 200);
  await response.text();
  return { url: server.url, cookie: (response.headers.get("set-cookie") ?? "").split(";")[0] };
}

async function call(url: string, method: string, path: string, cookie: string, body?: unknown) {
  const response = await fetch(`${url}${path}`, {
    method, headers: { ...H, Origin: url, cookie }, body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let parsed: any = null;
  try { parsed = JSON.parse(text); } catch { parsed = null; }
  return { status: response.status, body: parsed, text };
}

/** Two projects, one item in each, one item in no project, and one confidential item in the first. */
async function seed(url: string, cookie: string) {
  const kitchen = (await call(url, "POST", "/api/projects", cookie, { name: "Kitchen", life: "personal" })).body.id as number;
  const garden = (await call(url, "POST", "/api/projects", cookie, { name: "Garden", life: "personal" })).body.id as number;
  const save = async (text: string, extra: Record<string, unknown>) => {
    const r = await call(url, "POST", "/api/records", cookie, { kind: "fact", text, ...extra });
    assert.equal(r.status, 201, r.text);
  };
  await save(`The supplier for the kitchen is ${KITCHEN}.`, { projectId: kitchen });
  await save(`The supplier for the garden is ${GARDEN}.`, { projectId: garden });
  await save(`The supplier for the office is ${NOWHERE}.`, {});
  await save(`The supplier discount word is ${SHUT}.`, { projectId: kitchen, confidential: true });
  return { kitchen, garden };
}

function sourcesOf(text: string): { text: string }[] {
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    const event = JSON.parse(line) as { type?: string; sources?: { text: string }[] };
    if (event.type === "sources") return event.sources ?? [];
  }
  return [];
}

test("with no project, a question is answered from the whole record", async (t) => {
  const prompts: string[] = [];
  const { url, cookie } = await start(t, prompts);
  await seed(url, cookie);
  const r = await call(url, "POST", "/api/chat", cookie, { question: "Who is the supplier?", conversationId: "all-1" });
  assert.equal(r.status, 200, r.text);
  assert.equal(prompts.length, 1);
  for (const word of [KITCHEN, GARDEN, NOWHERE]) assert.equal(prompts[0].includes(word), true, word);
  assert.equal(prompts[0].includes(SHUT), false, "a confidential item never reaches a model");
  assert.equal(sourcesOf(r.text).length, 3);
});

test("inside a project, only that project's items reach the model and the sources", async (t) => {
  const prompts: string[] = [];
  const { url, cookie } = await start(t, prompts);
  const { kitchen, garden } = await seed(url, cookie);

  const inKitchen = await call(url, "POST", "/api/chat", cookie, { question: "Who is the supplier?", conversationId: "k-1", projectId: kitchen });
  assert.equal(inKitchen.status, 200, inKitchen.text);
  assert.equal(prompts.length, 1);
  assert.equal(prompts[0].includes(KITCHEN), true);
  for (const word of [GARDEN, NOWHERE, SHUT]) assert.equal(prompts[0].includes(word), false, word);
  const kitchenSources = sourcesOf(inKitchen.text);
  assert.equal(kitchenSources.length, 1);
  assert.equal(kitchenSources[0].text.includes(KITCHEN), true);

  const inGarden = await call(url, "POST", "/api/chat", cookie, { question: "Who is the supplier?", conversationId: "g-1", projectId: garden });
  assert.equal(inGarden.status, 200, inGarden.text);
  assert.equal(prompts.length, 2);
  assert.equal(prompts[1].includes(GARDEN), true);
  for (const word of [KITCHEN, NOWHERE, SHUT]) assert.equal(prompts[1].includes(word), false, word);
});

test("a project with nothing on the subject gives the model no items from elsewhere", async (t) => {
  const prompts: string[] = [];
  const { url, cookie } = await start(t, prompts);
  await seed(url, cookie);
  const empty = (await call(url, "POST", "/api/projects", cookie, { name: "Loft", life: "personal" })).body.id as number;
  const r = await call(url, "POST", "/api/chat", cookie, { question: "Who is the supplier?", conversationId: "l-1", projectId: empty });
  assert.equal(r.status, 200, r.text);
  assert.equal(sourcesOf(r.text).length, 0);
  for (const prompt of prompts) {
    for (const word of [KITCHEN, GARDEN, NOWHERE, SHUT]) assert.equal(prompt.includes(word), false, word);
  }
});

test("a project that does not exist is refused before any model is asked", async (t) => {
  const prompts: string[] = [];
  const { url, cookie } = await start(t, prompts);
  const { garden } = await seed(url, cookie);
  const r = await call(url, "POST", "/api/chat", cookie, { question: "Who is the supplier?", conversationId: "x-1", projectId: garden + 50 });
  assert.equal(r.status, 404);
  assert.deepEqual(r.body, { error: "no such project" });
  assert.equal(prompts.length, 0);
});

test("anything but a project's number is refused before any model is asked", async (t) => {
  const prompts: string[] = [];
  const { url, cookie } = await start(t, prompts);
  const { kitchen } = await seed(url, cookie);
  for (const bad of [String(kitchen), null, 0, -2, 1.5, true, [kitchen], { id: kitchen }]) {
    const r = await call(url, "POST", "/api/chat", cookie, { question: "Who is the supplier?", conversationId: "b-1", projectId: bad });
    assert.equal(r.status, 400, JSON.stringify(bad));
    assert.deepEqual(r.body, { error: "project must be a project number" }, JSON.stringify(bad));
  }
  assert.equal(prompts.length, 0);
});
