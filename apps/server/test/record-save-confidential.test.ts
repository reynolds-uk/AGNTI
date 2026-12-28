// T73-01: an item can be marked confidential as it is saved, and then it never leaves.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/index.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
const SECRET = "zebrafinch-4471";
const OPEN = "heronwater-2208";
const ENV_KEYS = ["AGNTI_MODEL", "AGNTI_MODEL_URL", "AGNTI_MODEL_TIMEOUT_MS", "AGNTI_MODEL_MAX_TOKENS", "AGNTI_CONTEXT_WORDS"];

type T = { after: (fn: () => void | Promise<void>) => void };

async function listenModel(prompts: unknown[]) {
  const server = createServer((req, res) => {
    void (async () => {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(Buffer.from(chunk));
      try { prompts.push(JSON.parse(Buffer.concat(chunks).toString("utf8"))); } catch { prompts.push(null); }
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

async function start(t: T, prompts: unknown[] = []) {
  const saved = new Map<string, string | undefined>();
  for (const key of ENV_KEYS) { saved.set(key, process.env[key]); delete process.env[key]; }
  const model = await listenModel(prompts);
  process.env.AGNTI_MODEL = "stand-in-model";
  process.env.AGNTI_MODEL_URL = model.url;
  const root = mkdtempSync(join(tmpdir(), "agnti-save-confidential-"));
  const data = join(root, "data");
  const server = await startServer({ dataDir: data, port: 0, undoSeconds: 600 });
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
    method,
    headers: { ...H, Origin: url, cookie },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let parsed: any = null;
  try { parsed = JSON.parse(text); } catch { parsed = null; }
  return { status: response.status, body: parsed, text };
}

test("an item saved as confidential is confidential, and one saved without the mark is not", async (t) => {
  const { url, cookie } = await start(t);
  const secret = await call(url, "POST", "/api/records", cookie, { kind: "fact", text: `The alarm word is ${SECRET}.`, confidential: true });
  assert.equal(secret.status, 201, secret.text);
  assert.equal(secret.body.item.confidential, true);
  assert.equal((await call(url, "GET", `/api/records/${secret.body.item.id}`, cookie)).body.item.confidential, true);

  const plain = await call(url, "POST", "/api/records", cookie, { kind: "fact", text: `The gate word is ${OPEN}.` });
  assert.equal(plain.body.item.confidential, false);
  const said = await call(url, "POST", "/api/records", cookie, { kind: "note", text: "An ordinary note.", confidential: false });
  assert.equal(said.body.item.confidential, false);

  for (const value of ["true", "yes", 1, 0, null, [], {}]) {
    const reply = await call(url, "POST", "/api/records", cookie, { kind: "note", text: "A note.", confidential: value });
    assert.equal(reply.status, 400, JSON.stringify(value));
    assert.equal(reply.body.error, "confidential must be true or false");
  }
});

test("a confidential item saved from a screen is in no search, no context and no question sent to a model", async (t) => {
  const prompts: unknown[] = [];
  const { url, cookie } = await start(t, prompts);
  const project = await call(url, "POST", "/api/projects", cookie, { name: "House" });
  const secret = await call(url, "POST", "/api/records", cookie, {
    kind: "fact", text: `The alarm word for the house is ${SECRET}.`, confidential: true, projectId: project.body.id,
  });
  assert.equal(secret.status, 201, secret.text);
  assert.equal(secret.body.item.projectId, project.body.id);
  await call(url, "POST", "/api/records", cookie, { kind: "fact", text: `The gate word for the house is ${OPEN}.`, projectId: project.body.id });

  const found = await call(url, "GET", "/api/search?q=word", cookie);
  assert.equal(found.status, 200);
  assert.equal(found.text.includes(SECRET), false);
  assert.equal(found.text.includes(OPEN), true);

  const context = await call(url, "GET", "/api/context?q=alarm+word+house", cookie);
  assert.equal(context.status, 200);
  assert.equal(context.text.includes(SECRET), false);

  const chat = await call(url, "POST", "/api/chat", cookie, { question: "What is the alarm word for the house?", conversationId: "save-confidential" });
  assert.equal(chat.status, 200, chat.text.slice(0, 200));
  assert.equal(chat.text.includes(SECRET), false);
  assert.equal(prompts.length >= 1, true);
  const sent = JSON.stringify(prompts);
  assert.equal(sent.includes(SECRET), false);
  assert.equal(sent.includes(OPEN), true);
});

test("a confidential item keeps its mark when corrected, and can still be taken back", async (t) => {
  const { url, cookie } = await start(t);
  const secret = await call(url, "POST", "/api/records", cookie, { kind: "note", text: `The safe word is ${SECRET}.`, confidential: true });
  const fixed = await call(url, "POST", `/api/records/${secret.body.item.id}/replace`, cookie, { text: `The safe word is now ${SECRET}-b.` });
  assert.equal(fixed.status, 201, fixed.text);
  assert.equal(fixed.body.item.confidential, true);
  assert.equal((await call(url, "GET", "/api/search?q=safe", cookie)).text.includes(SECRET), false);

  const other = await call(url, "POST", "/api/records", cookie, { kind: "note", text: "Take this back.", confidential: true });
  const undone = await call(url, "POST", `/api/records/${other.body.item.id}/undo`, cookie, {});
  assert.deepEqual(undone.body, { undone: true });
});
