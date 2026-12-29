// T68-08: once an item is corrected, every part of the app uses the new words.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/index.ts";
import { exportAll } from "../src/record/export-all.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
const NOW = "2026-12-27T09:00:00.000Z";
const ENV_KEYS = [
  "AGNTI_MODEL",
  "AGNTI_MODEL_URL",
  "AGNTI_MODEL_TIMEOUT_MS",
  "AGNTI_MODEL_MAX_TOKENS",
  "AGNTI_CONTEXT_WORDS",
] as const;

function tmp(label: string) {
  const root = mkdtempSync(join(tmpdir(), `agnti-journey-correct-${label}-`));
  return { root, data: join(root, "data"), done: () => rmSync(root, { recursive: true, force: true }) };
}

function readTree(dir: string): string {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(readTree(full));
    else if (entry.isFile()) out.push(readFileSync(full, "utf8"));
  }
  return out.join("\n");
}

async function signIn(url: string, data: string): Promise<string> {
  const code = readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();
  const response = await fetch(`${url}/api/session`, {
    method: "POST",
    headers: H,
    body: JSON.stringify({ code }),
  });
  assert.equal(response.status, 200);
  await response.text();
  return (response.headers.get("set-cookie") ?? "").split(";")[0];
}

async function call(url: string, method: string, path: string, cookie: string | null, body?: unknown) {
  const headers: Record<string, string> = { ...H };
  if (cookie !== null) headers.cookie = cookie;
  const response = await fetch(`${url}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let parsed: any = null;
  try { parsed = JSON.parse(text); } catch { parsed = null; }
  return { status: response.status, body: parsed, text };
}

async function listenModel(prompts: unknown[], answer: string) {
  const server = createServer((req, res) => {
    void (async () => {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(Buffer.from(chunk));
      let body: unknown = null;
      try {
        body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      } catch {
        body = null;
      }
      prompts.push(body);
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: answer } }] })}\n\n`);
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

function useModelEnv(url: string): () => void {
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

async function ask(url: string, cookie: string, question: string, conversationId: string) {
  const response = await fetch(`${url}/api/chat`, {
    method: "POST",
    headers: { ...H, Origin: url, cookie },
    body: JSON.stringify({ question, conversationId }),
  });
  const text = await response.text();
  const events = text.split("\n").filter((line) => line.trim()).map((line) => JSON.parse(line)).filter((e) => e.type !== "turn");
  return { status: response.status, events };
}

test("a corrected fact is found and listed in its project under the new words, and the old item keeps its history", async () => {
  const dir = tmp("project");
  const server = await startServer({ dataDir: dir.data, port: 0, now: () => NOW });
  try {
    const cookie = await signIn(server.url, dir.data);
    const projectRes = await call(server.url, "POST", "/api/projects", cookie, { name: "Garden room", life: "personal" });
    assert.equal(projectRes.status, 201, projectRes.text);
    const projectId = projectRes.body.id as number;

    const oldText = "The garden room floor is made of walnut.";
    const newText = "The garden room floor is made of granite.";
    const saved = await call(server.url, "POST", "/api/records", cookie, {
      kind: "fact",
      text: oldText,
      projectId,
    });
    assert.equal(saved.status, 201, saved.text);
    const oldId = saved.body.item.id as number;

    const fixed = await call(server.url, "POST", `/api/records/${oldId}/replace`, cookie, { text: newText });
    assert.equal(fixed.status, 201, fixed.text);
    assert.equal(fixed.body.replaced, oldId);
    const newId = fixed.body.item.id as number;
    assert.equal(fixed.body.item.text, newText);
    assert.equal(fixed.body.item.projectId, projectId);

    const foundNew = await call(server.url, "GET", "/api/search?q=granite", cookie);
    assert.equal(foundNew.status, 200);
    assert.ok(foundNew.body.hits.some((hit: any) => hit.item.id === newId));
    assert.equal(foundNew.body.hits.some((hit: any) => hit.item.id === oldId), false);
    const foundOld = await call(server.url, "GET", "/api/search?q=walnut", cookie);
    assert.equal(foundOld.status, 200);
    assert.deepEqual(foundOld.body.hits, []);

    const items = await call(server.url, "GET", `/api/projects/${projectId}/items`, cookie);
    assert.equal(items.status, 200);
    assert.deepEqual(items.body.items.map((item: any) => item.id), [newId]);
    assert.equal(items.body.items[0].text, newText);
    assert.equal(items.body.items[0].supersededBy, null);
    assert.equal(items.body.items.some((item: any) => item.id === oldId), false);

    const old = await call(server.url, "GET", `/api/records/${oldId}`, cookie);
    assert.equal(old.status, 200);
    assert.equal(old.body.item.text, oldText);
    assert.equal(old.body.item.supersededBy, newId);
    assert.equal(old.body.supersededBy.id, newId);
    assert.equal(old.body.supersededBy.text, newText);

    const history = await call(server.url, "GET", `/api/records/${oldId}/history`, cookie);
    assert.equal(history.status, 200);
    assert.deepEqual(history.body.history.map((item: any) => item.id), [oldId, newId]);
    assert.deepEqual(history.body.history.map((item: any) => item.text), [oldText, newText]);
  } finally {
    await server.close();
    dir.done();
  }
});

test("asking about a corrected fact sends only the new words and cites the new item", async () => {
  const dir = tmp("ask");
  const prompts: unknown[] = [];
  const answer = "The garden room floor is made of granite [1].";
  const model = await listenModel(prompts, answer);
  const restoreEnv = useModelEnv(model.url);
  const server = await startServer({ dataDir: dir.data, port: 0, now: () => NOW });
  try {
    const cookie = await signIn(server.url, dir.data);
    const oldText = "The garden room floor is made of walnut.";
    const newText = "The garden room floor is made of granite.";
    const saved = await call(server.url, "POST", "/api/records", cookie, { kind: "fact", text: oldText });
    assert.equal(saved.status, 201, saved.text);
    const fixed = await call(server.url, "POST", `/api/records/${saved.body.item.id}/replace`, cookie, {
      text: newText,
    });
    assert.equal(fixed.status, 201, fixed.text);
    const newId = fixed.body.item.id as number;

    const result = await ask(server.url, cookie, "What is the garden room floor made of?", "ask-correct");
    assert.equal(result.status, 200);
    assert.equal(result.events[0].type, "sources");
    const sources = result.events[0].sources as any[];
    assert.deepEqual(sources.map((source) => source.id), [newId]);
    assert.equal(sources[0].text, newText);
    assert.equal(result.events.at(-1).type, "done");
    assert.deepEqual(result.events.at(-1).used, [1]);

    assert.equal(prompts.length, 1);
    const prompt = JSON.stringify(prompts[0]);
    assert.equal(prompt.includes(newText), true, "the model sees the new words");
    assert.equal(prompt.includes(oldText), false, "the model does not see the old words");
    assert.equal(prompt.includes("walnut"), false);
  } finally {
    await server.close();
    restoreEnv();
    await model.close();
    dir.done();
  }
});

test("a second correction makes three versions and only the newest is current anywhere", async () => {
  const dir = tmp("three");
  const server = await startServer({ dataDir: dir.data, port: 0, now: () => NOW });
  try {
    const cookie = await signIn(server.url, dir.data);
    const projectRes = await call(server.url, "POST", "/api/projects", cookie, { name: "Workshop", life: "work" });
    assert.equal(projectRes.status, 201, projectRes.text);
    const projectId = projectRes.body.id as number;

    const firstText = "The workshop door is crimson.";
    const secondText = "The workshop door is cobalt.";
    const thirdText = "The workshop door is emerald.";
    const saved = await call(server.url, "POST", "/api/records", cookie, {
      kind: "fact",
      text: firstText,
      projectId,
    });
    assert.equal(saved.status, 201, saved.text);
    const firstId = saved.body.item.id as number;
    const second = await call(server.url, "POST", `/api/records/${firstId}/replace`, cookie, { text: secondText });
    assert.equal(second.status, 201, second.text);
    const secondId = second.body.item.id as number;
    const third = await call(server.url, "POST", `/api/records/${secondId}/replace`, cookie, { text: thirdText });
    assert.equal(third.status, 201, third.text);
    const thirdId = third.body.item.id as number;

    const history = await call(server.url, "GET", `/api/records/${firstId}/history`, cookie);
    assert.equal(history.status, 200);
    assert.deepEqual(history.body.history.map((item: any) => item.id), [firstId, secondId, thirdId]);
    assert.deepEqual(history.body.history.map((item: any) => item.text), [firstText, secondText, thirdText]);
    assert.deepEqual(
      history.body.history.map((item: any) => item.supersededBy),
      [secondId, thirdId, null],
    );

    for (const [word, expected] of [["crimson", []], ["cobalt", []], ["emerald", [thirdId]]] as const) {
      const search = await call(server.url, "GET", `/api/search?q=${word}`, cookie);
      assert.equal(search.status, 200);
      assert.deepEqual(search.body.hits.map((hit: any) => hit.item.id), expected, `search for ${word}`);
    }

    const items = await call(server.url, "GET", `/api/projects/${projectId}/items`, cookie);
    assert.equal(items.status, 200);
    assert.deepEqual(items.body.items.map((item: any) => item.id), [thirdId]);
    assert.equal(items.body.items[0].text, thirdText);
    const projects = await call(server.url, "GET", "/api/projects", cookie);
    assert.equal(projects.status, 200);
    const project = projects.body.projects.find((entry: any) => entry.id === projectId);
    assert.equal(project.total, 1);
    assert.deepEqual(project.counts, { fact: 1, decision: 0, commitment: 0, note: 0 });

    const context = await call(server.url, "GET", "/api/context?q=workshop%20door", cookie);
    assert.equal(context.status, 200);
    assert.deepEqual(context.body.sources.map((source: any) => source.id), [thirdId]);
    assert.equal(context.body.sources[0].text, thirdText);
  } finally {
    await server.close();
    dir.done();
  }
});

test("a corrected confidential item stays confidential and out of the model, ordinary search and plain export", async () => {
  const dir = tmp("confidential");
  const prompts: unknown[] = [];
  const answer = "The record does not hold that answer.";
  const model = await listenModel(prompts, answer);
  const restoreEnv = useModelEnv(model.url);
  const server = await startServer({ dataDir: dir.data, port: 0, now: () => NOW });
  const oldMarker = "ALDERWHISK";
  const newMarker = "BIRCHLANTERN";
  try {
    const cookie = await signIn(server.url, dir.data);
    const sourceId = server.store.addSource({ kind: "conversation", title: "Private notes" });
    const projectId = server.store.addProject("Private house", "personal");
    const oldText = `The shed alarm code is ${oldMarker}.`;
    const newText = `The shed alarm code is ${newMarker}.`;
    const old = server.store.save({
      kind: "fact",
      text: oldText,
      origin: "said",
      sourceId,
      projectId,
      confidential: true,
    });
    assert.equal(old.confidential, true);

    const fixed = await call(server.url, "POST", `/api/records/${old.id}/replace`, cookie, { text: newText });
    assert.equal(fixed.status, 201, fixed.text);
    const newId = fixed.body.item.id as number;
    assert.equal(fixed.body.item.text, newText);
    assert.equal(fixed.body.item.confidential, true);

    for (const query of [`q=${oldMarker}`, `q=${newMarker}`, "q=shed%20alarm%20code"]) {
      const search = await call(server.url, "GET", `/api/search?${query}`, cookie);
      assert.equal(search.status, 200);
      assert.deepEqual(search.body.hits, [], `ordinary search ${query}`);
    }

    const chat = await ask(server.url, cookie, "What is the shed alarm code?", "confidential-correct");
    assert.equal(chat.status, 200);
    assert.equal(prompts.length, 1);
    const prompt = JSON.stringify(prompts[0]);
    assert.equal(prompt.includes(oldMarker), false, "the model does not see the old confidential words");
    assert.equal(prompt.includes(newMarker), false, "the model does not see the new confidential words");
    assert.deepEqual(chat.events[0].sources, []);
    assert.equal(JSON.stringify(chat.events).includes(oldMarker), false);
    assert.equal(JSON.stringify(chat.events).includes(newMarker), false);

    const plainDir = join(dir.root, "export-plain");
    const plain = exportAll(server.store, plainDir);
    assert.ok(plain.confidentialLeftOut >= 1);
    const plainText = readTree(plainDir);
    assert.equal(plainText.includes(oldMarker), false, "the plain export leaves out the old confidential words");
    assert.equal(plainText.includes(newMarker), false, "the plain export leaves out the new confidential words");

    const fullDir = join(dir.root, "export-full");
    exportAll(server.store, fullDir, { includeConfidential: true });
    const fullText = readTree(fullDir);
    assert.equal(fullText.includes(oldMarker), true);
    assert.equal(fullText.includes(newMarker), true);

    const read = await call(server.url, "GET", `/api/records/${newId}`, cookie);
    assert.equal(read.status, 200);
    assert.equal(read.body.item.confidential, true);
  } finally {
    await server.close();
    restoreEnv();
    await model.close();
    dir.done();
  }
});

test("the whole-record export holds every version, with the old ones marked as replaced", async () => {
  const dir = tmp("export");
  const server = await startServer({ dataDir: dir.data, port: 0, now: () => NOW });
  try {
    const cookie = await signIn(server.url, dir.data);
    const projectRes = await call(server.url, "POST", "/api/projects", cookie, { name: "Shed", life: "work" });
    assert.equal(projectRes.status, 201, projectRes.text);
    const projectId = projectRes.body.id as number;

    const firstText = "The shed window frame is alder.";
    const secondText = "The shed window frame is birch.";
    const thirdText = "The shed window frame is maple.";
    const saved = await call(server.url, "POST", "/api/records", cookie, {
      kind: "fact",
      text: firstText,
      projectId,
    });
    assert.equal(saved.status, 201, saved.text);
    const firstId = saved.body.item.id as number;
    const second = await call(server.url, "POST", `/api/records/${firstId}/replace`, cookie, { text: secondText });
    assert.equal(second.status, 201, second.text);
    const secondId = second.body.item.id as number;
    const third = await call(server.url, "POST", `/api/records/${secondId}/replace`, cookie, { text: thirdText });
    assert.equal(third.status, 201, third.text);
    const thirdId = third.body.item.id as number;

    const out = join(dir.root, "export");
    exportAll(server.store, out);
    const record = JSON.parse(readFileSync(join(out, "record.json"), "utf8")) as {
      items: { id: number; text: string; supersededBy: number | null }[];
    };
    assert.deepEqual(record.items.map((item) => item.id), [firstId, secondId, thirdId]);
    assert.deepEqual(record.items.map((item) => item.text), [firstText, secondText, thirdText]);
    assert.deepEqual(record.items.map((item) => item.supersededBy), [secondId, thirdId, null]);

    const page = readFileSync(join(out, "Shed.md"), "utf8");
    assert.equal(page.includes(firstText), true);
    assert.equal(page.includes(secondText), true);
    assert.equal(page.includes(thirdText), true);
    assert.equal((page.match(/Status: superseded/g) ?? []).length, 2);
    assert.equal((page.match(/Status: current/g) ?? []).length, 1);
    assert.equal(page.includes(`Superseded by: item ${secondId}`), true);
    assert.equal(page.includes(`Superseded by: item ${thirdId}`), true);
  } finally {
    await server.close();
    dir.done();
  }
});
