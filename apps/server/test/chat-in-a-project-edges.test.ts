// T83-04: edges of asking a question inside one project.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/index.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
const NOW = "2026-12-27T10:00:00.000Z";
const KITCHEN = "alderbrook-1";
const GARDEN = "birchfield-2";
const NOWHERE = "cedarholm-3";
const HIDDEN = "dovecote-4";
const ENV_KEYS = [
  "AGNTI_MODEL", "AGNTI_MODEL_URL", "AGNTI_MODEL_TIMEOUT_MS",
  "AGNTI_MODEL_MAX_TOKENS", "AGNTI_CONTEXT_WORDS",
];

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
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("model stand-in has no port");
  return {
    url: `http://127.0.0.1:${address.port}`,
    close: () => new Promise<void>((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections();
    }),
  };
}

function withModelEnv(url: string) {
  const saved = new Map<string, string | undefined>();
  for (const key of ENV_KEYS) {
    saved.set(key, process.env[key]);
    delete process.env[key];
  }
  process.env.AGNTI_MODEL = "stand-in-model";
  process.env.AGNTI_MODEL_URL = url;
  return () => {
    for (const key of ENV_KEYS) {
      const value = saved.get(key);
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  };
}

async function start(t: T, prompts: string[]) {
  const model = await listenModel(prompts);
  const restoreEnv = withModelEnv(model.url);
  const root = mkdtempSync(join(tmpdir(), "agnti-chat-project-edges-"));
  const data = join(root, "data");
  let server: Awaited<ReturnType<typeof startServer>>;
  try {
    server = await startServer({ dataDir: data, port: 0, now: () => NOW, undoSeconds: 600 });
  } catch (e) {
    await model.close();
    restoreEnv();
    rmSync(root, { recursive: true, force: true });
    throw e;
  }
  t.after(async () => {
    await server.close();
    await model.close();
    restoreEnv();
    rmSync(root, { recursive: true, force: true });
  });
  const code = readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();
  const response = await fetch(`${server.url}/api/session`, {
    method: "POST", headers: H, body: JSON.stringify({ code }),
  });
  assert.equal(response.status, 200);
  await response.text();
  const cookie = (response.headers.get("set-cookie") ?? "").split(";")[0];
  return { url: server.url, cookie };
}

async function call(url: string, method: string, path: string, cookie: string | null, body?: unknown) {
  const headers: Record<string, string> = { ...H, Origin: url };
  if (cookie !== null) headers.cookie = cookie;
  const response = await fetch(`${url}${path}`, {
    method, headers, body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let parsed: any = null;
  try { parsed = JSON.parse(text); } catch { parsed = null; }
  return { status: response.status, body: parsed, text };
}

async function addProject(url: string, cookie: string, name: string) {
  const r = await call(url, "POST", "/api/projects", cookie, { name, life: "personal" });
  assert.equal(r.status, 201, r.text);
  return r.body.id as number;
}

async function saveRecord(url: string, cookie: string, body: Record<string, unknown>) {
  const r = await call(url, "POST", "/api/records", cookie, body);
  assert.equal(r.status, 201, r.text);
  return r.body.item as { id: number; text: string; projectId: number | null };
}

function eventsOf(text: string): Array<Record<string, any>> {
  return text
    .split("\n")
    .filter((line) => line.trim().length > 0)
    .map((line) => JSON.parse(line) as Record<string, any>);
}

function sourcesOf(text: string): Array<{ text: string }> {
  const event = eventsOf(text).find((entry) => entry.type === "sources");
  return (event?.sources ?? []) as Array<{ text: string }>;
}

async function askInProject(
  url: string, cookie: string, question: string, conversationId: string, projectId?: unknown,
) {
  const body: Record<string, unknown> = { question, conversationId };
  if (projectId !== undefined) body.projectId = projectId;
  return call(url, "POST", "/api/chat", cookie, body);
}

async function seedSuppliers(url: string, cookie: string) {
  const kitchen = await addProject(url, cookie, "Kitchen");
  const garden = await addProject(url, cookie, "Garden");
  await saveRecord(url, cookie, {
    kind: "fact", text: `The supplier for the kitchen is ${KITCHEN}.`, projectId: kitchen,
  });
  await saveRecord(url, cookie, {
    kind: "fact", text: `The supplier for the garden is ${GARDEN}.`, projectId: garden,
  });
  await saveRecord(url, cookie, {
    kind: "fact", text: `The supplier for the office is ${NOWHERE}.`,
  });
  await saveRecord(url, cookie, {
    kind: "fact", text: `The supplier discount word is ${HIDDEN}.`,
    projectId: kitchen, confidential: true,
  });
  return { kitchen, garden };
}

test("projectId values that are not a project's number are refused before the model is called", async (t) => {
  const prompts: string[] = [];
  const { url, cookie } = await start(t, prompts);
  const { kitchen } = await seedSuppliers(url, cookie);
  let n = 0;
  for (const bad of [0, -1, 1.5, "3", null, [kitchen]]) {
    const r = await askInProject(url, cookie, "Who is the supplier?", `bad-${++n}`, bad);
    assert.equal(r.status, 400, JSON.stringify(bad));
    assert.deepEqual(r.body, { error: "project must be a project number" }, JSON.stringify(bad));
  }
  assert.equal(prompts.length, 0);
});

test("the number of a project that does not exist is refused before the model is called", async (t) => {
  const prompts: string[] = [];
  const { url, cookie } = await start(t, prompts);
  const { kitchen } = await seedSuppliers(url, cookie);
  const r = await askInProject(url, cookie, "Who is the supplier?", "missing-1", kitchen + 99);
  assert.equal(r.status, 404);
  assert.deepEqual(r.body, { error: "no such project" });
  assert.equal(prompts.length, 0);
});

test("a named project keeps out another project's item even when it matches the question word for word", async (t) => {
  const prompts: string[] = [];
  const { url, cookie } = await start(t, prompts);
  const kitchen = await addProject(url, cookie, "Kitchen");
  const garden = await addProject(url, cookie, "Garden");
  const question = "Where is the spare key kept?";
  await saveRecord(url, cookie, {
    kind: "fact", text: `The spare key is kept in the ${KITCHEN} cupboard.`, projectId: kitchen,
  });
  await saveRecord(url, cookie, {
    kind: "fact", text: `${question} It is kept in the ${GARDEN} cupboard.`, projectId: garden,
  });

  const r = await askInProject(url, cookie, question, "exact-1", kitchen);
  assert.equal(r.status, 200, r.text);
  assert.equal(prompts.length, 1);
  assert.equal(prompts[0].includes(KITCHEN), true);
  assert.equal(prompts[0].includes(GARDEN), false);
  const sources = sourcesOf(r.text);
  assert.equal(sources.length, 1);
  assert.equal(sources[0].text.includes(KITCHEN), true);
  assert.equal(r.text.includes(GARDEN), false);
});

test("a confidential item in the named project never reaches the model or the sources", async (t) => {
  const prompts: string[] = [];
  const { url, cookie } = await start(t, prompts);
  const { kitchen } = await seedSuppliers(url, cookie);
  const r = await askInProject(url, cookie, "Who is the supplier?", "conf-1", kitchen);
  assert.equal(r.status, 200, r.text);
  assert.equal(prompts.length, 1);
  assert.equal(prompts[0].includes(KITCHEN), true);
  assert.equal(prompts[0].includes(HIDDEN), false);
  assert.equal(r.text.includes(HIDDEN), false);
  const sources = sourcesOf(r.text);
  assert.equal(sources.length, 1);
  assert.equal(sources[0].text.includes(KITCHEN), true);
  assert.equal(sources.some((source) => source.text.includes(HIDDEN)), false);
});

test("a project with no items shows the model no items and the reply still succeeds", async (t) => {
  const prompts: string[] = [];
  const { url, cookie } = await start(t, prompts);
  await seedSuppliers(url, cookie);
  const empty = await addProject(url, cookie, "Loft");
  const r = await askInProject(url, cookie, "Who is the supplier?", "empty-1", empty);
  assert.equal(r.status, 200, r.text);
  assert.equal(prompts.length, 1);
  for (const word of [KITCHEN, GARDEN, NOWHERE, HIDDEN]) {
    assert.equal(prompts[0].includes(word), false, word);
  }
  assert.equal(prompts[0].includes("Notes from the owner's record"), false);
  assert.equal(prompts[0].includes("Who is the supplier?"), true);
  assert.deepEqual(sourcesOf(r.text), []);
  const events = eventsOf(r.text);
  assert.equal(events.some((event) => event.type === "error"), false);
  assert.equal(events.at(-1)?.type, "done");
});

test("an item taken back never reaches the model", async (t) => {
  const prompts: string[] = [];
  const { url, cookie } = await start(t, prompts);
  const kitchen = await addProject(url, cookie, "Kitchen");
  const item = await saveRecord(url, cookie, {
    kind: "fact", text: `The supplier for the kitchen is ${KITCHEN}.`, projectId: kitchen,
  });
  const undone = await call(url, "POST", `/api/records/${item.id}/undo`, cookie, {});
  assert.equal(undone.status, 200, undone.text);

  const r = await askInProject(url, cookie, "Who is the supplier?", "undone-1", kitchen);
  assert.equal(r.status, 200, r.text);
  assert.equal(prompts.length, 1);
  assert.equal(prompts[0].includes(KITCHEN), false);
  assert.deepEqual(sourcesOf(r.text), []);
});

test("the older version of a corrected item never reaches the model", async (t) => {
  const prompts: string[] = [];
  const { url, cookie } = await start(t, prompts);
  const kitchen = await addProject(url, cookie, "Kitchen");
  const oldItem = await saveRecord(url, cookie, {
    kind: "fact", text: `The supplier for the kitchen is ${KITCHEN}.`, projectId: kitchen,
  });
  const fixed = await call(url, "POST", `/api/records/${oldItem.id}/replace`, cookie, {
    text: `The supplier for the kitchen is ${GARDEN}.`,
  });
  assert.equal(fixed.status, 201, fixed.text);

  const r = await askInProject(url, cookie, "Who is the supplier?", "corrected-1", kitchen);
  assert.equal(r.status, 200, r.text);
  assert.equal(prompts.length, 1);
  assert.equal(prompts[0].includes(GARDEN), true);
  assert.equal(prompts[0].includes(KITCHEN), false);
  const sources = sourcesOf(r.text);
  assert.equal(sources.length, 1);
  assert.equal(sources[0].text.includes(GARDEN), true);
  assert.equal(sources.some((source) => source.text.includes(KITCHEN)), false);
});

test("a second turn naming another project is narrowed by that turn's projectId only", async (t) => {
  const prompts: string[] = [];
  const { url, cookie } = await start(t, prompts);
  const { kitchen, garden } = await seedSuppliers(url, cookie);

  const first = await askInProject(url, cookie, "Who is the supplier?", "turns-other", kitchen);
  assert.equal(first.status, 200, first.text);
  const second = await askInProject(url, cookie, "Who is the supplier?", "turns-other", garden);
  assert.equal(second.status, 200, second.text);

  assert.equal(prompts.length, 2);
  assert.equal(prompts[0].includes(KITCHEN), true);
  for (const word of [GARDEN, NOWHERE, HIDDEN]) assert.equal(prompts[0].includes(word), false, word);
  assert.equal(prompts[1].includes(GARDEN), true);
  for (const word of [KITCHEN, NOWHERE, HIDDEN]) assert.equal(prompts[1].includes(word), false, word);
  const secondSources = sourcesOf(second.text);
  assert.equal(secondSources.length, 1);
  assert.equal(secondSources[0].text.includes(GARDEN), true);
});

test("a second turn naming no project searches the whole record rather than the first turn's project", async (t) => {
  const prompts: string[] = [];
  const { url, cookie } = await start(t, prompts);
  const { kitchen } = await seedSuppliers(url, cookie);

  const first = await askInProject(url, cookie, "Who is the supplier?", "turns-none", kitchen);
  assert.equal(first.status, 200, first.text);
  const second = await askInProject(url, cookie, "Who is the supplier?", "turns-none");
  assert.equal(second.status, 200, second.text);

  assert.equal(prompts.length, 2);
  assert.equal(prompts[0].includes(KITCHEN), true);
  for (const word of [GARDEN, NOWHERE, HIDDEN]) assert.equal(prompts[0].includes(word), false, word);
  for (const word of [KITCHEN, GARDEN, NOWHERE]) assert.equal(prompts[1].includes(word), true, word);
  assert.equal(prompts[1].includes(HIDDEN), false);
  const secondSources = sourcesOf(second.text);
  assert.equal(secondSources.length, 3);
});

test("an extra key in the body is refused before the model is called", async (t) => {
  const prompts: string[] = [];
  const { url, cookie } = await start(t, prompts);
  const { kitchen } = await seedSuppliers(url, cookie);
  const r = await call(url, "POST", "/api/chat", cookie, {
    question: "Who is the supplier?",
    conversationId: "extra-1",
    projectId: kitchen,
    extra: true,
  });
  assert.equal(r.status, 400);
  assert.deepEqual(r.body, { error: "unexpected field" });
  assert.equal(prompts.length, 0);
});

test("no sign-in gives 401 before the model is called", async (t) => {
  const prompts: string[] = [];
  const { url } = await start(t, prompts);
  const r = await call(url, "POST", "/api/chat", null, {
    question: "Who is the supplier?",
    conversationId: "signed-out-1",
  });
  assert.equal(r.status, 401);
  assert.equal(prompts.length, 0);
});
