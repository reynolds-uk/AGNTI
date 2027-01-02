import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/index.ts";
import type { Running } from "../src/index.ts";
import type { LinkSettings } from "../src/jobs/link.ts";
import { SETTINGS } from "../src/settings/registry.ts";
import { clearReachabilityCache } from "../src/settings/status.ts";
import { clearModelListCache } from "../src/model/list.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };

function tmp(label: string) {
  const root = mkdtempSync(join(tmpdir(), `agnti-system-${label}-`));
  return {
    root,
    data: join(root, "data"),
    done: () => rmSync(root, { recursive: true, force: true }),
  };
}

const codeIn = (data: string) => readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();

async function signIn(url: string, data: string): Promise<string> {
  const r = await fetch(`${url}/api/session`, {
    method: "POST",
    headers: H,
    body: JSON.stringify({ code: codeIn(data) }),
  });
  assert.equal(r.status, 200);
  const cookie = (r.headers.get("set-cookie") ?? "").split(";")[0];
  await r.text();
  return cookie;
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

type SystemReply = {
  status: {
    version: string | null;
    schema: number;
    record: "ok" | "problem";
    recordReason: string | null;
    chatModel: { name: string | null; reachable: boolean | null; listed: boolean | null };
    workshop: { configured: boolean; reachable: boolean | null; running: number | null };
    notices: { configured: boolean; devices: number };
    lastBackup: string | null;
    factory: { configured: boolean };
    workers: { name: string; kinds: string[]; reachable: boolean | null; checkedAt: string | null }[];
    startedAt: string;
  };
  settings: Array<Record<string, unknown> & { name: string; value: string | null; isSet: boolean; secret: boolean }>;
  parts: { role: string; does: string; builtOn: string; adds: string; state: string }[];
};

async function getSystem(url: string, cookie: string): Promise<SystemReply> {
  const r = await fetch(`${url}/api/system`, { headers: { cookie } });
  assert.equal(r.status, 200);
  return await r.json() as SystemReply;
}

type Reply = { status: number; body: unknown; text: string };

async function call(
  url: string,
  method: string,
  path: string,
  cookie: string | null,
  body?: unknown,
): Promise<Reply> {
  const headers: Record<string, string> = { ...H };
  if (cookie) headers.cookie = cookie;
  const r = await fetch(`${url}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await r.text();
  let parsed: unknown = null;
  try { parsed = JSON.parse(text); } catch { parsed = null; }
  return { status: r.status, body: parsed, text };
}

async function startPlainServer(
  handler: (req: IncomingMessage, res: ServerResponse) => void,
): Promise<{ url: string; hits: () => number; close: () => Promise<void> }> {
  let hits = 0;
  const server = createServer((req, res) => {
    hits += 1;
    handler(req, res);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  return {
    url: `http://127.0.0.1:${port}`,
    hits: () => hits,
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

function helperLink(url: string, tokenPath: string): LinkSettings {
  return {
    baseUrl: url,
    helperTokenPath: tokenPath,
    everyMs: 60_000,
    maxRunning: 1,
    adapter: { research: "research-adapter", build: "build-adapter" },
    adapterVersion: "1.0.0",
    models: ["model-a"],
    timeLimitSeconds: 600,
  };
}

function writeHelperToken(root: string): string {
  const path = join(root, "helper-token-file");
  const value = "agk_" + "y".repeat(32);
  writeFileSync(path, `${value}\n`, { mode: 0o600 });
  chmodSync(path, 0o600);
  return path;
}

test("GET /api/system answers the exact Status and Setting shapes", async () => {
  clearReachabilityCache();
  const restoreEnv = withEnv();
  const t = tmp("shape");
  let server: Running | null = null;
  try {
    const now = "2026-12-24T09:00:00.000Z";
    server = await startServer({
      dataDir: t.data,
      port: 0,
      now: () => now,
      release: "2026.12.24",
    });
    const cookie = await signIn(server.url, t.data);
    const reply = await getSystem(server.url, cookie);

    assert.deepEqual(Object.keys(reply).sort(), ["parts", "running", "settings", "status"]);
    assert.deepEqual(Object.keys(reply.status).sort(), [
      "chatModel", "factory", "lastBackup", "lastNightly", "notices", "record", "recordReason",
      "schema", "startedAt", "version", "workers", "workshop",
    ]);
    assert.equal(reply.parts.length, 7);
    for (const part of reply.parts) {
      assert.deepEqual(Object.keys(part).sort(), ["adds", "builtOn", "does", "role", "state"]);
      assert.equal(typeof part.role, "string");
      assert.ok(part.role.trim().length > 0);
      assert.equal(typeof part.does, "string");
      assert.equal(typeof part.builtOn, "string");
      assert.equal(typeof part.adds, "string");
      assert.ok(["on", "off", "not set up", "not known"].includes(part.state), part.role);
    }
    assert.equal(reply.status.version, "2026.12.24");
    assert.equal(reply.status.schema, server.store.schemaVersion());
    assert.equal(reply.status.record, "ok");
    assert.equal(reply.status.recordReason, null);
    assert.deepEqual(reply.status.chatModel, { name: null, reachable: null, listed: null });
    assert.deepEqual(reply.status.workshop, { configured: false, reachable: null, running: null });
    assert.deepEqual(reply.status.notices, { configured: false, devices: 0 });
    assert.equal(reply.status.lastBackup, null);
    assert.deepEqual(reply.status.factory, { configured: false });
    assert.deepEqual(reply.status.workers, []);
    assert.equal(reply.status.startedAt, now);

    const expectedSettingKeys = [
      "choices", "default", "editable", "group", "isSet", "label", "livesIn",
      "max", "min", "name", "needsRestart", "secret", "type", "unit", "value", "what",
    ];
    assert.equal(reply.settings.length, SETTINGS.length);
    assert.deepEqual(
      reply.settings.map((s) => s.name).sort(),
      SETTINGS.map((s) => s.name).sort(),
    );
    for (const setting of reply.settings) {
      assert.deepEqual(Object.keys(setting).sort(), expectedSettingKeys, setting.name);
      assert.equal(typeof setting.what, "string");
      assert.equal(typeof setting.secret, "boolean");
      assert.equal(typeof setting.isSet, "boolean");
      assert.equal(setting.value === null || typeof setting.value === "string", true);
      assert.ok(["record", "chat", "jobs", "workshop", "notices", "sign-in", "limits", "other"]
        .includes(String(setting.group)));
      assert.ok(["text", "number", "boolean", "choice", "list", "address", "path"]
        .includes(String(setting.type)));
      assert.equal(setting.secret ? setting.value === null : true, true);
    }
  } finally {
    if (server) await server.close();
    restoreEnv();
    t.done();
  }
});

test("a brand-new record is ok and every setting starts unset, with editable ones kept in the app", async () => {
  clearReachabilityCache();
  const restoreEnv = withEnv();
  const t = tmp("fresh");
  let server: Running | null = null;
  try {
    server = await startServer({ dataDir: t.data, port: 0, release: null });
    const cookie = await signIn(server.url, t.data);
    const reply = await getSystem(server.url, cookie);
    assert.equal(reply.status.record, "ok");
    assert.equal(reply.status.recordReason, null);
    assert.ok(reply.status.schema > 0);
    assert.equal(reply.status.version, null);
    assert.equal(Number.isNaN(Date.parse(reply.status.startedAt)), false);
    for (const setting of reply.settings) {
      assert.equal(setting.isSet, false, setting.name);
      assert.equal(setting.value, null, setting.name);
      if (setting.editable) {
        assert.equal(setting.livesIn, "app", setting.name);
        assert.equal(setting.needsRestart, false, setting.name);
      } else {
        assert.equal(setting.livesIn, "file", setting.name);
        assert.equal(setting.needsRestart, true, setting.name);
      }
      assert.equal(setting.group === "chat" && setting.name === "AGNTI_MODEL_URL"
        ? setting.default === "http://127.0.0.1:11434"
        : true, true);
    }
    assert.ok(reply.settings.filter((setting) => setting.editable).length >= 4);
  } finally {
    if (server) await server.close();
    restoreEnv();
    t.done();
  }
});

test("signed out, the system route and setting changes answer 401", async () => {
  const restoreEnv = withEnv();
  const t = tmp("signed-out");
  let server: Running | null = null;
  try {
    server = await startServer({ dataDir: t.data, port: 0 });
    const get = await call(server.url, "GET", "/api/system", null);
    assert.equal(get.status, 401);
    assert.equal(typeof (get.body as { error?: unknown }).error, "string");
    const put = await call(server.url, "PUT", "/api/system/settings/AGNTI_HOST", null, { value: "x" });
    assert.equal(put.status, 401);
    const del = await call(server.url, "DELETE", "/api/system/settings/AGNTI_HOST", null);
    assert.equal(del.status, 401);
  } finally {
    if (server) await server.close();
    restoreEnv();
    t.done();
  }
});

test("every secret setting has value null and never leaks its set value", async () => {
  clearReachabilityCache();
  const secretSettings = SETTINGS.filter((s) => s.secret);
  assert.ok(secretSettings.length > 0);
  const env: Record<string, string> = {};
  const hidden: string[] = [];
  for (const [i, setting] of secretSettings.entries()) {
    const raw = "hidden-" + String(i) + "-" + "z".repeat(20);
    env[setting.name] = raw;
    hidden.push(raw);
  }
  const restoreEnv = withEnv(env);
  const t = tmp("secret");
  let server: Running | null = null;
  try {
    server = await startServer({ dataDir: t.data, port: 0 });
    const cookie = await signIn(server.url, t.data);
    const reply = await getSystem(server.url, cookie);
    const text = JSON.stringify(reply);
    for (const setting of secretSettings) {
      const found = reply.settings.find((s) => s.name === setting.name)!;
      assert.equal(found.secret, true);
      assert.equal(found.value, null);
      assert.equal(found.isSet, true);
    }
    for (const raw of hidden) assert.equal(text.includes(raw), false);
  } finally {
    if (server) await server.close();
    restoreEnv();
    t.done();
  }
});

test("a setting that is set, unset, and set to an empty string reads as three states", async () => {
  const restoreEnv = withEnv();
  const t = tmp("three-states");
  let server: Running | null = null;
  try {
    server = await startServer({ dataDir: t.data, port: 0 });
    const cookie = await signIn(server.url, t.data);
    const name = "AGNTI_CONTEXT_WORDS";
    const read = async () => {
      const reply = await getSystem(server.url, cookie);
      return reply.settings.find((s) => s.name === name)!;
    };

    process.env[name] = "1200";
    const set = await read();
    assert.equal(set.value, "1200");
    assert.equal(set.isSet, true);

    delete process.env[name];
    const unset = await read();
    assert.equal(unset.value, null);
    assert.equal(unset.isSet, false);

    process.env[name] = "";
    const empty = await read();
    assert.equal(empty.value, "");
    assert.equal(empty.isSet, true);
  } finally {
    if (server) await server.close();
    restoreEnv();
    t.done();
  }
});

test("a reachable chat model is reported once and its reachability is kept for a while", async () => {
  clearReachabilityCache();
  const model = await startPlainServer((_req, res) => {
    res.writeHead(200, { "content-type": "text/plain" });
    res.end("ok");
  });
  const restoreEnv = withEnv({
    AGNTI_MODEL: "test-model",
    AGNTI_MODEL_URL: model.url,
  });
  const t = tmp("chat-reachable");
  let server: Running | null = null;
  try {
    server = await startServer({ dataDir: t.data, port: 0 });
    const cookie = await signIn(server.url, t.data);
    const first = await getSystem(server.url, cookie);
    assert.deepEqual(first.status.chatModel, { name: "test-model", reachable: true, listed: null });
    const hitsAfterFirst = model.hits();
    assert.ok(hitsAfterFirst >= 1);
    const second = await getSystem(server.url, cookie);
    assert.deepEqual(second.status.chatModel, { name: "test-model", reachable: true, listed: null });
    assert.equal(model.hits(), hitsAfterFirst);
  } finally {
    if (server) await server.close();
    await model.close();
    restoreEnv();
    t.done();
  }
});

test("a closed chat model address reports unreachable and the route still answers 200", async () => {
  clearReachabilityCache();
  const dead = await closedUrl();
  const restoreEnv = withEnv({
    AGNTI_MODEL: "closed-model",
    AGNTI_MODEL_URL: dead,
  });
  const t = tmp("chat-closed");
  let server: Running | null = null;
  try {
    server = await startServer({ dataDir: t.data, port: 0 });
    const cookie = await signIn(server.url, t.data);
    const reply = await getSystem(server.url, cookie);
    assert.equal(reply.status.record, "ok");
    assert.deepEqual(reply.status.chatModel, { name: "closed-model", reachable: false, listed: null });
  } finally {
    if (server) await server.close();
    restoreEnv();
    t.done();
  }
});

test("a chat model is reported as listed when the model server lists it and not listed when it does not", async () => {
  clearReachabilityCache();
  clearModelListCache();
  const t = tmp("chat-listed");
  let model: Awaited<ReturnType<typeof startPlainServer>> | null = null;
  let server: Running | null = null;
  let restoreEnv = withEnv();
  try {
    model = await startPlainServer((req, res) => {
      if ((req.url ?? "").endsWith("/v1/models")) {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ data: [{ id: "test-model" }] }));
        return;
      }
      res.writeHead(200, { "content-type": "text/plain" });
      res.end("ok");
    });
    restoreEnv();
    restoreEnv = withEnv({ AGNTI_MODEL: "test-model", AGNTI_MODEL_URL: model.url });
    server = await startServer({ dataDir: t.data, port: 0 });
    const cookie = await signIn(server.url, t.data);
    const first = await getSystem(server.url, cookie);
    assert.deepEqual(first.status.chatModel, {
      name: "test-model",
      reachable: true,
      listed: true,
    });
    const hits = model.hits();
    const second = await getSystem(server.url, cookie);
    assert.deepEqual(second.status.chatModel, first.status.chatModel);
    assert.equal(model.hits(), hits);
    await server.close();
    server = null;
    await model.close();
    model = null;

    clearReachabilityCache();
    clearModelListCache();
    model = await startPlainServer((req, res) => {
      if ((req.url ?? "").endsWith("/v1/models")) {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ data: [{ id: "other-model" }] }));
        return;
      }
      res.writeHead(200, { "content-type": "text/plain" });
      res.end("ok");
    });
    restoreEnv();
    restoreEnv = withEnv({ AGNTI_MODEL: "test-model", AGNTI_MODEL_URL: model.url });
    server = await startServer({ dataDir: join(t.root, "data-2"), port: 0 });
    const cookie2 = await signIn(server.url, join(t.root, "data-2"));
    const absent = await getSystem(server.url, cookie2);
    assert.deepEqual(absent.status.chatModel, {
      name: "test-model",
      reachable: true,
      listed: false,
    });
  } finally {
    if (server) await server.close();
    if (model) await model.close();
    restoreEnv();
    t.done();
  }
});

test("a configured helper and factory are reported with reachability and running count", async () => {
  clearReachabilityCache();
  const helper = await startPlainServer((_req, res) => {
    res.writeHead(401, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: "unauthorized" }));
  });
  const restoreEnv = withEnv();
  const t = tmp("workshop");
  let server: Running | null = null;
  try {
    const tokenPath = writeHelperToken(t.root);
    server = await startServer({
      dataDir: t.data,
      port: 0,
      link: helperLink(helper.url, tokenPath),
      factoryFile: join(t.root, "factory.json"),
    });
    const cookie = await signIn(server.url, t.data);
    const reply = await getSystem(server.url, cookie);
    assert.deepEqual(reply.status.workshop, {
      configured: true,
      reachable: true,
      running: 0,
    });
    assert.deepEqual(reply.status.factory, { configured: true });
    assert.ok(helper.hits() >= 1);
  } finally {
    if (server) await server.close();
    await helper.close();
    restoreEnv();
    t.done();
  }
});

test("a configured push address reports notices on with no devices", async () => {
  clearReachabilityCache();
  const restoreEnv = withEnv({
    AGNTI_PUSH_URL: "https://push.example/Abc_123-xyz",
  });
  const t = tmp("notices");
  let server: Running | null = null;
  try {
    server = await startServer({ dataDir: t.data, port: 0 });
    const cookie = await signIn(server.url, t.data);
    const reply = await getSystem(server.url, cookie);
    assert.deepEqual(reply.status.notices, { configured: true, devices: 0 });
  } finally {
    if (server) await server.close();
    restoreEnv();
    t.done();
  }
});

test("changing a setting is refused: 403 when not editable and 404 for no such setting", async () => {
  const restoreEnv = withEnv();
  const t = tmp("read-only");
  let server: Running | null = null;
  try {
    server = await startServer({ dataDir: t.data, port: 0 });
    const cookie = await signIn(server.url, t.data);
    const put = await call(
      server.url,
      "PUT",
      "/api/system/settings/AGNTI_HOST",
      cookie,
      { value: "127.0.0.1" },
    );
    assert.equal(put.status, 403);
    assert.equal(typeof (put.body as { error?: unknown }).error, "string");

    const del = await call(server.url, "DELETE", "/api/system/settings/AGNTI_HOST", cookie);
    assert.equal(del.status, 403);
    assert.equal(typeof (del.body as { error?: unknown }).error, "string");

    const unknownPut = await call(
      server.url,
      "PUT",
      "/api/system/settings/AGNTI_NOPE",
      cookie,
      { value: "x" },
    );
    assert.equal(unknownPut.status, 404);
    assert.equal(typeof (unknownPut.body as { error?: unknown }).error, "string");

    const unknownDelete = await call(server.url, "DELETE", "/api/system/settings/AGNTI_NOPE", cookie);
    assert.equal(unknownDelete.status, 404);
    assert.equal(typeof (unknownDelete.body as { error?: unknown }).error, "string");
  } finally {
    if (server) await server.close();
    restoreEnv();
    t.done();
  }
});

test("a damaged record is reported as a problem with a plain reason", async () => {
  clearReachabilityCache();
  const restoreEnv = withEnv();
  const t = tmp("record-problem");
  let server: Running | null = null;
  try {
    server = await startServer({ dataDir: t.data, port: 0 });
    const cookie = await signIn(server.url, t.data);
    server.store.db.exec("DROP TABLE projects");
    const reply = await getSystem(server.url, cookie);
    assert.equal(reply.status.record, "problem");
    assert.equal(typeof reply.status.recordReason, "string");
    assert.ok((reply.status.recordReason ?? "").length > 0);
  } finally {
    if (server) await server.close();
    restoreEnv();
    t.done();
  }
});

test("two workers in the workers folder are listed with their kinds and one kept check", async () => {
  clearReachabilityCache();
  const helper = await startPlainServer((_req, res) => {
    res.writeHead(401, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: "unauthorized" }));
  });
  const t = tmp("workers");
  const folder = join(t.root, "workers");
  mkdirSync(folder);
  const profile = (id: string, lane: "research" | "build") => ({
    profileVersion: 1,
    id,
    role: lane === "research" ? "Researcher" : "Builder",
    lane,
    adapter: "local-worker",
    model: "model-a",
    budgetPence: 250,
    timeLimitSeconds: 300,
    mayAskFor: ["more-time"],
  });
  writeFileSync(join(folder, "research-1.json"), JSON.stringify(profile("research-1", "research")));
  writeFileSync(join(folder, "build-2.json"), JSON.stringify(profile("build-2", "build")));
  const restoreEnv = withEnv({ AGNTI_WORKERS: folder });
  let server: Running | null = null;
  try {
    const tokenPath = writeHelperToken(t.root);
    server = await startServer({
      dataDir: t.data,
      port: 0,
      link: helperLink(helper.url, tokenPath),
    });
    const cookie = await signIn(server.url, t.data);
    const first = await getSystem(server.url, cookie);
    assert.deepEqual(
      first.status.workers.map((worker) => [worker.name, worker.kinds, worker.reachable]),
      [
        ["build-2", ["build"], true],
        ["research-1", ["research"], true],
      ],
    );
    for (const worker of first.status.workers) {
      assert.equal(typeof worker.checkedAt, "string");
      assert.equal(Number.isNaN(Date.parse(worker.checkedAt ?? "")), false);
    }
    const hits = helper.hits();
    const second = await getSystem(server.url, cookie);
    assert.deepEqual(second.status.workers, first.status.workers);
    assert.equal(helper.hits(), hits);
  } finally {
    if (server) await server.close();
    await helper.close();
    restoreEnv();
    t.done();
  }
});

test("a configured worker is reported unreachable when the helper address is closed", async () => {
  clearReachabilityCache();
  const dead = await closedUrl();
  const t = tmp("worker-closed");
  const folder = join(t.root, "workers");
  mkdirSync(folder);
  writeFileSync(join(folder, "research-1.json"), JSON.stringify({
    profileVersion: 1,
    id: "research-1",
    role: "Researcher",
    lane: "research",
    adapter: "local-worker",
    model: null,
    budgetPence: 0,
    timeLimitSeconds: 300,
    mayAskFor: [],
  }));
  const restoreEnv = withEnv({ AGNTI_WORKERS: folder });
  let server: Running | null = null;
  try {
    const tokenPath = writeHelperToken(t.root);
    server = await startServer({
      dataDir: t.data,
      port: 0,
      link: helperLink(dead, tokenPath),
    });
    const cookie = await signIn(server.url, t.data);
    const reply = await getSystem(server.url, cookie);
    assert.equal(reply.status.record, "ok");
    assert.equal(reply.status.workers.length, 1);
    assert.equal(reply.status.workers[0].name, "research-1");
    assert.deepEqual(reply.status.workers[0].kinds, ["research"]);
    assert.equal(reply.status.workers[0].reachable, false);
    assert.equal(typeof reply.status.workers[0].checkedAt, "string");
  } finally {
    if (server) await server.close();
    restoreEnv();
    t.done();
  }
});
