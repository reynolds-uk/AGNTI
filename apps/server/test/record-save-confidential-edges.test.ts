// T83-09: edges of saving an item as confidential through POST /api/records.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/index.ts";
import type { Running } from "../src/index.ts";
import { exportAll } from "../src/record/export-all.ts";
import { exportPack } from "../src/packs/export.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
const NOW = "2026-12-24T09:00:00.000Z";
const PRIVATE = "zebrafinch4471";
const ORDINARY = "heronwater2208";
const ENV_KEYS = [
  "AGNTI_MODEL",
  "AGNTI_MODEL_URL",
  "AGNTI_MODEL_TIMEOUT_MS",
  "AGNTI_MODEL_MAX_TOKENS",
  "AGNTI_CONTEXT_WORDS",
  "AGNTI_PUSH_URL",
] as const;

type T = { after: (fn: () => void | Promise<void>) => void };

interface Started {
  url: string;
  cookie: string;
  root: string;
  server: Running;
}

interface StartOptions {
  now?: () => string;
  prompts?: unknown[];
}

function readTree(dir: string, prefix = ""): string {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const rel = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(rel, readTree(full, rel));
    else if (entry.isFile()) out.push(rel, readFileSync(full, "utf8"));
  }
  return out.join("\n");
}

async function listenModel(prompts: unknown[]) {
  const server = createServer((req, res) => {
    void (async () => {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(Buffer.from(chunk));
      try {
        prompts.push(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        prompts.push(null);
      }
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.write(
        `data: ${JSON.stringify({
          choices: [{ delta: { content: "The gate notes are in the record [1]." } }],
        })}\n\n`,
      );
      res.end("data: [DONE]\n\n");
    })().catch(() => {
      if (!res.headersSent) res.writeHead(500);
      if (!res.writableEnded) res.end();
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("model stand-in has no port");
  return {
    url: `http://127.0.0.1:${address.port}`,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}

async function start(t: T, options: StartOptions = {}): Promise<Started> {
  const saved = new Map<string, string | undefined>();
  for (const key of ENV_KEYS) {
    saved.set(key, process.env[key]);
    delete process.env[key];
  }
  const model = await listenModel(options.prompts ?? []);
  process.env.AGNTI_MODEL = "stand-in-model";
  process.env.AGNTI_MODEL_URL = model.url;
  const root = mkdtempSync(join(tmpdir(), "agnti-save-confidential-edges-"));
  const data = join(root, "data");
  let server: Running | null = null;
  t.after(async () => {
    if (server) await server.close();
    await model.close();
    for (const [key, value] of saved) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    rmSync(root, { recursive: true, force: true });
  });
  server = await startServer({
    dataDir: data,
    port: 0,
    now: options.now ?? (() => NOW),
  });
  const code = readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();
  const response = await fetch(`${server.url}/api/session`, {
    method: "POST",
    headers: H,
    body: JSON.stringify({ code }),
  });
  assert.equal(response.status, 200);
  await response.text();
  const cookie = (response.headers.get("set-cookie") ?? "").split(";")[0];
  return { url: server.url, cookie, root, server };
}

async function call(url: string, method: string, path: string, cookie: string | null, body?: unknown) {
  const headers: Record<string, string> = { ...H, Origin: url };
  if (cookie !== null) headers.cookie = cookie;
  const response = await fetch(`${url}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let parsed: any = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = null;
  }
  return { status: response.status, body: parsed, text };
}

async function save(url: string, cookie: string, body: object) {
  const reply = await call(url, "POST", "/api/records", cookie, body);
  assert.equal(reply.status, 201, reply.text);
  return reply.body.item as { id: number; confidential: boolean; projectId: number | null };
}

test("confidential true saves the item marked confidential", async (t) => {
  const { url, cookie } = await start(t);
  const reply = await call(url, "POST", "/api/records", cookie, {
    kind: "fact",
    text: `The gate code is ${PRIVATE}.`,
    confidential: true,
  });
  assert.equal(reply.status, 201, reply.text);
  assert.equal(reply.body.item.confidential, true);
  const page = await call(url, "GET", `/api/records/${reply.body.item.id}`, cookie);
  assert.equal(page.status, 200);
  assert.equal(page.body.item.confidential, true);
});

test("confidential false saves the item as ordinary", async (t) => {
  const { url, cookie } = await start(t);
  const reply = await call(url, "POST", "/api/records", cookie, {
    kind: "fact",
    text: `The gate code is ${ORDINARY}.`,
    confidential: false,
  });
  assert.equal(reply.status, 201, reply.text);
  assert.equal(reply.body.item.confidential, false);
  const page = await call(url, "GET", `/api/records/${reply.body.item.id}`, cookie);
  assert.equal(page.status, 200);
  assert.equal(page.body.item.confidential, false);
});

test("leaving confidential out saves the item as ordinary", async (t) => {
  const { url, cookie } = await start(t);
  const reply = await call(url, "POST", "/api/records", cookie, {
    kind: "fact",
    text: `The gate code is ${ORDINARY}.`,
  });
  assert.equal(reply.status, 201, reply.text);
  assert.equal(reply.body.item.confidential, false);
});

test("wrong confidential forms are refused in plain words and save nothing", async (t) => {
  const { url, cookie, server } = await start(t);
  const wrong: [string, unknown][] = [
    ["string", "true"],
    ["one", 1],
    ["zero", 0],
    ["null", null],
    ["list", []],
  ];
  for (const [label, value] of wrong) {
    const marker = `wrongform${label}`;
    const reply = await call(url, "POST", "/api/records", cookie, {
      kind: "note",
      text: `A note for ${marker}.`,
      confidential: value,
    });
    assert.equal(reply.status, 400, label);
    assert.equal(reply.body.error, "confidential must be true or false", label);
    assert.equal(server.store.search(marker, { includeConfidential: true }).length, 0, `${label} saved an item`);
  }
});

test("a confidential item is absent from ordinary search while an ordinary item is found", async (t) => {
  const { url, cookie } = await start(t);
  await save(url, cookie, { kind: "fact", text: `The gate code is ${PRIVATE}.`, confidential: true });
  await save(url, cookie, { kind: "fact", text: `The ordinary gate code is ${ORDINARY}.` });
  const found = await call(url, "GET", "/api/search?q=gate", cookie);
  assert.equal(found.status, 200);
  assert.equal(found.text.includes(PRIVATE), false);
  assert.equal(found.text.includes(ORDINARY), true);
  const exact = await call(url, "GET", `/api/search?q=${encodeURIComponent(PRIVATE)}`, cookie);
  assert.equal(exact.status, 200);
  assert.equal(exact.text.includes(PRIVATE), false);
  assert.deepEqual(exact.body.hits, []);
});

test("a confidential item is absent from the context a model is given", async (t) => {
  const { url, cookie } = await start(t);
  await save(url, cookie, { kind: "fact", text: `The gate code is ${PRIVATE}.`, confidential: true });
  await save(url, cookie, { kind: "fact", text: `The ordinary gate code is ${ORDINARY}.` });
  const context = await call(url, "GET", `/api/context?q=${encodeURIComponent("gate code")}`, cookie);
  assert.equal(context.status, 200);
  assert.equal(context.text.includes(PRIVATE), false);
  assert.equal(context.text.includes(ORDINARY), true);
});

test("a confidential item never reaches the question sent to a model in Chat", async (t) => {
  const prompts: unknown[] = [];
  const { url, cookie } = await start(t, { prompts });
  await save(url, cookie, { kind: "fact", text: `The gate code is ${PRIVATE}.`, confidential: true });
  await save(url, cookie, { kind: "fact", text: `The ordinary gate code is ${ORDINARY}.` });
  const chat = await call(url, "POST", "/api/chat", cookie, {
    question: "What is the gate code?",
    conversationId: "save-confidential-edges",
  });
  assert.equal(chat.status, 200, chat.text.slice(0, 200));
  assert.equal(chat.text.includes(PRIVATE), false);
  assert.equal(prompts.length >= 1, true);
  const sent = JSON.stringify(prompts);
  assert.equal(sent.includes(PRIVATE), false);
  assert.equal(sent.includes(ORDINARY), true);
});

test("a confidential item is absent from the brief's lines", async (t) => {
  const { url, cookie } = await start(t);
  await save(url, cookie, {
    kind: "commitment",
    text: `Pay the confidential invoice ${PRIVATE} today.`,
    confidential: true,
  });
  await save(url, cookie, {
    kind: "commitment",
    text: `Send the ordinary invoice ${ORDINARY} today.`,
  });
  const brief = await call(url, "GET", "/api/brief", cookie);
  assert.equal(brief.status, 200);
  assert.equal(brief.text.includes(PRIVATE), false);
  assert.equal(brief.text.includes(ORDINARY), true);
});

test("the signed-in owner sees a confidential item on its page and in its project's items", async (t) => {
  const { url, cookie, server } = await start(t);
  const project = await call(url, "POST", "/api/projects", cookie, { name: "Garden" });
  assert.equal(project.status, 201, project.text);
  const projectId = project.body.id as number;
  const saved = await save(url, cookie, {
    kind: "note",
    text: `The garden gate code is ${PRIVATE}.`,
    projectId,
    confidential: true,
  });
  assert.equal(saved.projectId, projectId);
  assert.equal(saved.confidential, true);

  const page = await call(url, "GET", `/api/records/${saved.id}`, cookie);
  assert.equal(page.status, 200);
  assert.equal(page.body.item.text.includes(PRIVATE), true);
  assert.equal(page.body.item.confidential, true);

  const listed = server.store.listProjectItems(projectId, { includeConfidential: true });
  const found = listed.find((item) => item.text.includes(PRIVATE));
  assert.ok(found, "the project's items lacked the signed-in owner's confidential item");
  assert.equal(found.confidential, true);
});

test("correcting a confidential item keeps it confidential", async (t) => {
  const { url, cookie } = await start(t);
  const saved = await save(url, cookie, {
    kind: "note",
    text: `The safe word is ${PRIVATE}.`,
    confidential: true,
  });
  const fixed = await call(url, "POST", `/api/records/${saved.id}/replace`, cookie, {
    text: `The safe word is now ${PRIVATE} again.`,
  });
  assert.equal(fixed.status, 201, fixed.text);
  assert.equal(fixed.body.item.confidential, true);
  assert.equal(fixed.body.item.text, `The safe word is now ${PRIVATE} again.`);

  const page = await call(url, "GET", `/api/records/${fixed.body.item.id}`, cookie);
  assert.equal(page.status, 200);
  assert.equal(page.body.item.confidential, true);
  const search = await call(url, "GET", `/api/search?q=${encodeURIComponent(PRIVATE)}`, cookie);
  assert.equal(search.status, 200);
  assert.equal(search.text.includes(PRIVATE), false);
});

test("a correction cannot make a confidential item ordinary with confidential false", async (t) => {
  const { url, cookie, server } = await start(t);
  const text = `The safe word is ${PRIVATE}.`;
  const saved = await save(url, cookie, { kind: "note", text, confidential: true });
  const attempt = await call(url, "POST", `/api/records/${saved.id}/replace`, cookie, {
    text: `The safe word is now ${PRIVATE} changed.`,
    confidential: false,
  });
  if (attempt.status === 201) {
    assert.equal(attempt.body.item.confidential, true, "the correction obeyed confidential false");
  } else {
    assert.equal(attempt.status, 400, attempt.text);
    assert.equal(attempt.body.error, "unexpected field");
  }
  const page = await call(url, "GET", `/api/records/${saved.id}`, cookie);
  assert.equal(page.status, 200);
  assert.equal(page.body.item.confidential, true);
  assert.equal(page.body.item.text, text);
  const current = server.store.get(saved.id);
  assert.ok(current);
  assert.equal(current.confidential, true);
  const search = await call(url, "GET", `/api/search?q=${encodeURIComponent(PRIVATE)}`, cookie);
  assert.equal(search.text.includes(PRIVATE), false);
});

test("taking back a confidential item within five minutes works as for any item", async (t) => {
  let clock = NOW;
  const { url, cookie } = await start(t, { now: () => clock });
  const saved = await save(url, cookie, {
    kind: "note",
    text: `Take back the safe word ${PRIVATE}.`,
    confidential: true,
  });
  clock = "2026-12-24T09:04:59.000Z";
  const undone = await call(url, "POST", `/api/records/${saved.id}/undo`, cookie, {});
  assert.equal(undone.status, 200, undone.text);
  assert.deepEqual(undone.body, { undone: true });
  const page = await call(url, "GET", `/api/records/${saved.id}`, cookie);
  assert.equal(page.status, 200);
  assert.equal(page.body.item.retractedAt, "2026-12-24T09:04:59.000Z");
  assert.equal(page.body.item.confidential, true);
});

test("a whole-record export leaves a confidential item out until asked", async (t) => {
  const { url, cookie, root, server } = await start(t);
  await save(url, cookie, {
    kind: "note",
    text: `The export vault holds ${PRIVATE}.`,
    confidential: true,
  });
  await save(url, cookie, { kind: "note", text: `The export list holds ${ORDINARY}.` });

  const plainDir = join(root, "export-plain");
  const plain = exportAll(server.store, plainDir);
  assert.equal(plain.confidentialLeftOut, 1);
  const plainText = readTree(plainDir);
  assert.equal(plainText.includes(PRIVATE), false);
  assert.equal(plainText.includes(ORDINARY), true);

  const fullDir = join(root, "export-full");
  const full = exportAll(server.store, fullDir, { includeConfidential: true });
  assert.equal(full.confidentialLeftOut, 0);
  const fullText = readTree(fullDir);
  assert.equal(fullText.includes(PRIVATE), true);
  assert.equal(fullText.includes(ORDINARY), true);
});

test("a project pack export leaves a confidential item out until asked", async (t) => {
  const { url, cookie, root, server } = await start(t);
  const project = await call(url, "POST", "/api/projects", cookie, { name: "Garden" });
  assert.equal(project.status, 201, project.text);
  const projectId = project.body.id as number;
  await save(url, cookie, {
    kind: "note",
    text: `The pack vault holds ${PRIVATE}.`,
    projectId,
    confidential: true,
  });
  await save(url, cookie, {
    kind: "note",
    text: `The pack list holds ${ORDINARY}.`,
    projectId,
  });

  const plainDir = join(root, "pack-plain");
  exportPack(server.store, "Garden", plainDir, { includeConfidential: false });
  assert.equal(JSON.parse(readFileSync(join(plainDir, "pack.json"), "utf8")).confidential, false);
  const plainText = readTree(plainDir);
  assert.equal(plainText.includes(PRIVATE), false);
  assert.equal(plainText.includes(ORDINARY), true);

  const fullDir = join(root, "pack-full");
  exportPack(server.store, "Garden", fullDir, { includeConfidential: true });
  assert.equal(JSON.parse(readFileSync(join(fullDir, "pack.json"), "utf8")).confidential, true);
  const fullText = readTree(fullDir);
  assert.equal(fullText.includes(PRIVATE), true);
  assert.equal(fullText.includes(ORDINARY), true);
});

test("saving a record without signing in gives 401 and saves nothing", async (t) => {
  const { url, server } = await start(t);
  const marker = `unsigned${PRIVATE}`;
  const reply = await call(url, "POST", "/api/records", null, {
    kind: "note",
    text: `A note for ${marker}.`,
    confidential: true,
  });
  assert.equal(reply.status, 401, reply.text);
  assert.equal(reply.body.error, "sign in first");
  assert.equal(server.store.search(marker, { includeConfidential: true }).length, 0);
});
