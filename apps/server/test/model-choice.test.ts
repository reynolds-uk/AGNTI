// Choosing the chat model in the app: the registry lists the model server's
// current models plus the current value, PUT accepts only a listed model,
// an empty list refuses plainly, and a change takes effect on the next question.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/index.ts";
import type { Running } from "../src/index.ts";
import { clearModelListCache } from "../src/model/list.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
const NOW = "2026-12-25T09:00:00.000Z";
const noModel = (url: string) =>
  `AGNTI asked for a list of models at ${url} and did not get one. Start a model server on this machine, with at least one model in it, then try again.`;

function tmp(label: string) {
  const root = mkdtempSync(join(tmpdir(), `agnti-model-choice-${label}-`));
  return {
    data: join(root, "data"),
    done: () => rmSync(root, { recursive: true, force: true }),
  };
}

function withEnv(extra: Record<string, string> = {}): () => void {
  const saved = new Map<string, string | undefined>();
  for (const key of Object.keys(process.env)) {
    if (key.startsWith("AGNTI_")) {
      saved.set(key, process.env[key]);
      delete process.env[key];
    }
  }
  for (const [key, value] of Object.entries(extra)) {
    if (!saved.has(key)) saved.set(key, process.env[key]);
    process.env[key] = value;
  }
  return () => {
    for (const key of Object.keys(process.env)) {
      if (key.startsWith("AGNTI_")) delete process.env[key];
    }
    for (const [key, value] of saved) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  };
}

async function signIn(url: string, data: string): Promise<string> {
  const code = readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();
  const response = await fetch(`${url}/api/session`, {
    method: "POST",
    headers: H,
    body: JSON.stringify({ code }),
  });
  assert.equal(response.status, 200);
  const cookie = (response.headers.get("set-cookie") ?? "").split(";")[0];
  await response.text();
  return cookie;
}

type Reply = { status: number; body: any; text: string };

async function call(
  url: string,
  method: string,
  path: string,
  cookie: string | null,
  body?: unknown,
): Promise<Reply> {
  const headers: Record<string, string> = { ...H };
  if (cookie) headers.cookie = cookie;
  const response = await fetch(`${url}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = null;
  }
  return { status: response.status, body: parsed, text };
}

async function ask(url: string, cookie: string, question: string, conversationId: string) {
  const response = await fetch(`${url}/api/chat`, {
    method: "POST",
    headers: { ...H, cookie },
    body: JSON.stringify({ question, conversationId }),
  });
  const text = await response.text();
  assert.equal(response.status, 200, text);
  return text;
}

interface StandIn {
  url: string;
  seen: Array<{ model?: string }>;
  listed: string[];
  close: () => Promise<void>;
}

async function standIn(models: string[] = ["model-a", "model-b"]): Promise<StandIn> {
  const seen: Array<{ model?: string }> = [];
  const listed = [...models];
  const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    const path = req.url ?? "";
    if (req.method === "GET" && path.endsWith("/v1/models")) {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ data: listed.map((id) => ({ id })) }));
      return;
    }
    if (req.method === "POST" && path.endsWith("/v1/chat/completions")) {
      let body: { model?: string } = {};
      try {
        body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as { model?: string };
      } catch {
        body = {};
      }
      seen.push(body);
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: "Ready." } }] })}\n\n`);
      res.write("data: [DONE]\n\n");
      res.end();
      return;
    }
    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "no such address" }));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  return {
    url: `http://127.0.0.1:${port}`,
    seen,
    listed,
    close: () => new Promise<void>((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections();
    }),
  };
}

async function closedUrl(): Promise<string> {
  const probe = createServer();
  await new Promise<void>((resolve) => probe.listen(0, "127.0.0.1", resolve));
  const address = probe.address();
  const port = typeof address === "object" && address ? address.port : 0;
  await new Promise<void>((resolve) => probe.close(() => resolve()));
  return `http://127.0.0.1:${port}`;
}

async function settingFrom(url: string, cookie: string, name: string): Promise<Record<string, any>> {
  const reply = await call(url, "GET", "/api/system", cookie);
  assert.equal(reply.status, 200);
  const found = (reply.body.settings as Array<Record<string, any>>)
    .find((setting) => setting.name === name);
  assert.ok(found, name);
  return found;
}

test("GET /api/system reports the chat model as an app choice with the live list and current value", async () => {
  clearModelListCache();
  const model = await standIn(["model-a", "model-b"]);
  const restoreEnv = withEnv({ AGNTI_MODEL: "old-model", AGNTI_MODEL_URL: model.url });
  const t = tmp("choices");
  let server: Running | null = null;
  try {
    server = await startServer({ dataDir: t.data, port: 0, now: () => NOW });
    const cookie = await signIn(server.url, t.data);
    const setting = await settingFrom(server.url, cookie, "AGNTI_MODEL");
    assert.equal(setting.type, "choice");
    assert.equal(setting.editable, true);
    assert.equal(setting.livesIn, "app");
    assert.equal(setting.needsRestart, false);
    assert.equal(setting.secret, false);
    assert.equal(setting.value, "old-model");
    assert.equal(setting.isSet, true);
    assert.deepEqual(setting.choices, ["model-a", "model-b", "old-model"]);
  } finally {
    if (server) await server.close();
    await model.close();
    clearModelListCache();
    restoreEnv();
    t.done();
  }
});

test("PUT a listed model makes the next chat request name it with no restart", async () => {
  clearModelListCache();
  const model = await standIn(["model-a", "model-b"]);
  const restoreEnv = withEnv({ AGNTI_MODEL: "model-a", AGNTI_MODEL_URL: model.url });
  const t = tmp("next-question");
  let server: Running | null = null;
  try {
    server = await startServer({ dataDir: t.data, port: 0, now: () => NOW });
    const cookie = await signIn(server.url, t.data);

    await ask(server.url, cookie, "First question.", "chat-1");
    assert.deepEqual(model.seen.map((entry) => entry.model), ["model-a"]);

    const put = await call(
      server.url,
      "PUT",
      "/api/system/settings/AGNTI_MODEL",
      cookie,
      { value: "model-b" },
    );
    assert.equal(put.status, 200);
    assert.equal(put.body.name, "AGNTI_MODEL");
    assert.equal(put.body.value, "model-b");
    assert.equal(put.body.isSet, true);
    assert.equal(put.body.type, "choice");
    assert.equal(put.body.editable, true);
    assert.deepEqual(put.body.choices, ["model-a", "model-b"]);

    const chat = await call(server.url, "GET", "/api/chat", cookie);
    assert.equal(chat.status, 200);
    const { ais, ...chatBody } = chat.body; assert.deepEqual([chatBody, ais.length], [{ on: true, id: "local", model: "model-b", limit: 8000, words: 8000, pictures: true }, 1]);

    await ask(server.url, cookie, "Second question.", "chat-2");
    assert.deepEqual(model.seen.map((entry) => entry.model), ["model-a", "model-b"]);
  } finally {
    if (server) await server.close();
    await model.close();
    clearModelListCache();
    restoreEnv();
    t.done();
  }
});

test("PUT refuses a model the model server does not list and changes nothing", async () => {
  clearModelListCache();
  const model = await standIn(["model-a", "model-b"]);
  const restoreEnv = withEnv({ AGNTI_MODEL: "model-a", AGNTI_MODEL_URL: model.url });
  const t = tmp("unlisted");
  let server: Running | null = null;
  try {
    server = await startServer({ dataDir: t.data, port: 0, now: () => NOW });
    const cookie = await signIn(server.url, t.data);
    const put = await call(
      server.url,
      "PUT",
      "/api/system/settings/AGNTI_MODEL",
      cookie,
      { value: "ghost-model" },
    );
    assert.equal(put.status, 400);
    assert.equal(typeof put.body.error, "string");
    assert.match(put.body.error, /AGNTI_MODEL/);
    assert.match(put.body.error, /model-a/);
    assert.match(put.body.error, /model-b/);

    const rows = server.store.db.prepare("SELECT count(*) AS n FROM settings").get() as { n: number };
    assert.equal(Number(rows.n), 0);
    const setting = await settingFrom(server.url, cookie, "AGNTI_MODEL");
    assert.equal(setting.value, "model-a");
    assert.equal(setting.isSet, true);
  } finally {
    if (server) await server.close();
    await model.close();
    clearModelListCache();
    restoreEnv();
    t.done();
  }
});

test("an empty model list refuses a change with the plain message and changes nothing", async () => {
  clearModelListCache();
  const model = await standIn([]);
  const restoreEnv = withEnv({ AGNTI_MODEL: "model-a", AGNTI_MODEL_URL: model.url });
  const t = tmp("empty-list");
  let server: Running | null = null;
  try {
    server = await startServer({ dataDir: t.data, port: 0, now: () => NOW });
    const cookie = await signIn(server.url, t.data);
    const put = await call(
      server.url,
      "PUT",
      "/api/system/settings/AGNTI_MODEL",
      cookie,
      { value: "model-b" },
    );
    assert.equal(put.status, 400);
    assert.deepEqual(put.body, { error: noModel(model.url) });

    const rows = server.store.db.prepare("SELECT count(*) AS n FROM settings").get() as { n: number };
    assert.equal(Number(rows.n), 0);
    const setting = await settingFrom(server.url, cookie, "AGNTI_MODEL");
    assert.equal(setting.value, "model-a");
    assert.deepEqual(setting.choices, ["model-a"]);
  } finally {
    if (server) await server.close();
    await model.close();
    clearModelListCache();
    restoreEnv();
    t.done();
  }
});

test("an unreachable model server refuses a change with the same plain message", async () => {
  clearModelListCache();
  const dead = await closedUrl();
  const restoreEnv = withEnv({ AGNTI_MODEL: "model-a", AGNTI_MODEL_URL: dead });
  const t = tmp("unreachable");
  let server: Running | null = null;
  try {
    server = await startServer({ dataDir: t.data, port: 0, now: () => NOW });
    const cookie = await signIn(server.url, t.data);
    const put = await call(
      server.url,
      "PUT",
      "/api/system/settings/AGNTI_MODEL",
      cookie,
      { value: "model-b" },
    );
    assert.equal(put.status, 400);
    assert.deepEqual(put.body, { error: noModel(dead) });
    const rows = server.store.db.prepare("SELECT count(*) AS n FROM settings").get() as { n: number };
    assert.equal(Number(rows.n), 0);
  } finally {
    if (server) await server.close();
    clearModelListCache();
    restoreEnv();
    t.done();
  }
});

test("a model server started after a refused change is found within about a second", async () => {
  clearModelListCache();
  const probe = await standIn(["model-a"]);
  const port = Number(new URL(probe.url).port);
  await probe.close();
  const restoreEnv = withEnv({ AGNTI_MODEL_URL: probe.url });
  const t = tmp("late-start");
  let server: Running | null = null;
  let late: ReturnType<typeof createServer> | null = null;
  try {
    server = await startServer({ dataDir: t.data, port: 0, now: () => NOW });
    const cookie = await signIn(server.url, t.data);
    const change = () => call(server!.url, "PUT", "/api/system/settings/AGNTI_MODEL", cookie, { value: "model-a" });
    const refused = await change();
    assert.equal(refused.status, 400);
    assert.deepEqual(refused.body, { error: noModel(probe.url) });

    late = createServer((_req, res) => {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ data: [{ id: "model-a" }] }));
    });
    await new Promise<void>((resolve) => late!.listen(port, "127.0.0.1", resolve));
    await new Promise((resolve) => setTimeout(resolve, 1_100));
    const taken = await change();
    assert.equal(taken.status, 200, taken.text);
    const chat = await call(server.url, "GET", "/api/chat", cookie);
    const { ais, ...chatBody } = chat.body; assert.deepEqual([chatBody, ais.length], [{ on: true, id: "local", model: "model-a", limit: 8000, words: 8000, pictures: true }, 1]);
  } finally {
    if (server) await server.close();
    if (late) {
      late.closeAllConnections();
      await new Promise<void>((resolve) => late!.close(() => resolve()));
    }
    clearModelListCache();
    restoreEnv();
    t.done();
  }
});

test("an address that names a user and a password is never repeated in a reply", async () => {
  const marker = "made-up-word";
  const who = ["person", marker].join(":");
  for (const address of [
    `http://${who}@127.0.0.1:11434`,
    `https://${who}@127.0.0.1:11434`,
    `http://${who}/more@127.0.0.1:11434`,
    `${who}@127.0.0.1`,
  ]) {
    for (const named of [{}, { AGNTI_MODEL: "model-a" }]) {
      clearModelListCache();
      const restoreEnv = withEnv({ ...named, AGNTI_MODEL_URL: address });
      const t = tmp("credentials");
      let server: Running | null = null;
      try {
        server = await startServer({ dataDir: t.data, port: 0, now: () => NOW });
        const cookie = await signIn(server.url, t.data);
        const put = await call(server.url, "PUT", "/api/system/settings/AGNTI_MODEL", cookie, { value: "model-a" });
        assert.equal(put.status, 400);
        assert.match(put.body.error, /AGNTI_MODEL_URL cannot be used/);
        assert.equal(put.text.includes(marker), false);
        const chat = await call(server.url, "GET", "/api/chat", cookie);
        assert.equal(chat.body.on, false);
        assert.match(chat.body.reason, /AGNTI_MODEL_URL/);
        assert.equal(chat.text.includes(marker), false);
      } finally {
        if (server) await server.close();
        clearModelListCache();
        restoreEnv();
        t.done();
      }
    }
  }
});

test("the model address, key path and headers stay in the configuration file", async () => {
  clearModelListCache();
  const dead = await closedUrl();
  const restoreEnv = withEnv({ AGNTI_MODEL: "model-a", AGNTI_MODEL_URL: dead });
  const t = tmp("file-settings");
  let server: Running | null = null;
  try {
    server = await startServer({ dataDir: t.data, port: 0, now: () => NOW });
    const cookie = await signIn(server.url, t.data);
    for (const name of [
      "AGNTI_MODEL_URL",
      "AGNTI_MODEL_KEY_PATH",
      "AGNTI_MODEL_HEADERS",
    ]) {
      const setting = await settingFrom(server.url, cookie, name);
      assert.equal(setting.editable, false, name);
      assert.equal(setting.livesIn, "file", name);
      assert.equal(setting.needsRestart, true, name);
      const put = await call(
        server.url,
        "PUT",
        `/api/system/settings/${name}`,
        cookie,
        { value: "http://127.0.0.1:1" },
      );
      assert.equal(put.status, 403, name);
      const del = await call(server.url, "DELETE", `/api/system/settings/${name}`, cookie);
      assert.equal(del.status, 403, name);
    }
  } finally {
    if (server) await server.close();
    clearModelListCache();
    restoreEnv();
    t.done();
  }
});

test("DELETE puts the chosen model back to the file value for the next question", async () => {
  clearModelListCache();
  const model = await standIn(["model-a", "model-b"]);
  const restoreEnv = withEnv({ AGNTI_MODEL: "model-a", AGNTI_MODEL_URL: model.url });
  const t = tmp("delete");
  let server: Running | null = null;
  try {
    server = await startServer({ dataDir: t.data, port: 0, now: () => NOW });
    const cookie = await signIn(server.url, t.data);
    const put = await call(
      server.url,
      "PUT",
      "/api/system/settings/AGNTI_MODEL",
      cookie,
      { value: "model-b" },
    );
    assert.equal(put.status, 200);
    await ask(server.url, cookie, "First question.", "chat-1");
    assert.deepEqual(model.seen.map((entry) => entry.model), ["model-b"]);

    const del = await call(server.url, "DELETE", "/api/system/settings/AGNTI_MODEL", cookie);
    assert.equal(del.status, 200);
    assert.equal(del.body.value, "model-a");
    assert.equal(del.body.isSet, true);
    assert.deepEqual(del.body.choices, ["model-a", "model-b"]);

    await ask(server.url, cookie, "Second question.", "chat-2");
    assert.deepEqual(model.seen.map((entry) => entry.model), ["model-b", "model-a"]);
    const rows = server.store.db.prepare("SELECT count(*) AS n FROM settings").get() as { n: number };
    assert.equal(Number(rows.n), 0);
  } finally {
    if (server) await server.close();
    await model.close();
    clearModelListCache();
    restoreEnv();
    t.done();
  }
});

test("choosing a model in the app turns chat on when the file names none, and DELETE turns it off", async () => {
  clearModelListCache();
  const model = await standIn(["model-a", "model-b"]);
  const restoreEnv = withEnv({ AGNTI_MODEL_URL: model.url });
  const t = tmp("from-unset");
  let server: Running | null = null;
  try {
    server = await startServer({ dataDir: t.data, port: 0, now: () => NOW });
    const cookie = await signIn(server.url, t.data);
    const before = await call(server.url, "GET", "/api/chat", cookie);
    assert.equal(before.status, 200);
    assert.equal(before.body.on, false);

    const unset = await settingFrom(server.url, cookie, "AGNTI_MODEL");
    assert.equal(unset.value, null);
    assert.equal(unset.isSet, false);
    assert.deepEqual(unset.choices, ["model-a", "model-b"]);

    const put = await call(
      server.url,
      "PUT",
      "/api/system/settings/AGNTI_MODEL",
      cookie,
      { value: "model-b" },
    );
    assert.equal(put.status, 200);
    assert.equal(put.body.value, "model-b");

    const on = await call(server.url, "GET", "/api/chat", cookie);
    const { ais, ...onBody } = on.body; assert.deepEqual([onBody, ais.length], [{ on: true, id: "local", model: "model-b", limit: 8000, words: 8000, pictures: true }, 1]);
    await ask(server.url, cookie, "A question.", "chat-1");
    assert.deepEqual(model.seen.map((entry) => entry.model), ["model-b"]);

    const del = await call(server.url, "DELETE", "/api/system/settings/AGNTI_MODEL", cookie);
    assert.equal(del.status, 200);
    assert.equal(del.body.value, null);
    assert.equal(del.body.isSet, false);
    const off = await call(server.url, "GET", "/api/chat", cookie);
    assert.equal(off.body.on, false);
  } finally {
    if (server) await server.close();
    await model.close();
    clearModelListCache();
    restoreEnv();
    t.done();
  }
});
