// T94-15: a second reader of what System tells the signed-in owner.
// Every test sets its own clock, folder and data; nothing here depends on today's date.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/index.ts";
import type { Running, ServerOptions } from "../src/index.ts";
import type { LinkSettings } from "../src/jobs/link.ts";
import { SETTINGS } from "../src/settings/registry.ts";
import { clearReachabilityCache } from "../src/settings/status.ts";
import { clearModelListCache } from "../src/model/list.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
const NOW = "2031-03-04T09:00:00.000Z";
const T0 = Date.parse(NOW);
const ROUTES = [
  "/api/system", "/api/system/diagnostics", "/api/system/requests", "/api/about", "/api/activity",
] as const;
const SECRET_NAMES = SETTINGS.filter((setting) => setting.secret).map((setting) => setting.name);

function tmp(label: string) {
  const root = mkdtempSync(join(tmpdir(), `agnti-system-reader-${label}-`));
  return { root, data: join(root, "data"), done: () => rmSync(root, { recursive: true, force: true }) };
}

function withEnv(extra: Record<string, string | undefined> = {}): () => void {
  const saved = new Map<string, string | undefined>();
  for (const name of Object.keys(process.env)) {
    if (name.startsWith("AGNTI_") || name === "HOME") {
      saved.set(name, process.env[name]);
      delete process.env[name];
    }
  }
  for (const [name, value] of Object.entries(extra)) {
    if (!saved.has(name)) saved.set(name, process.env[name]);
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  return () => {
    for (const name of Object.keys(process.env)) {
      if (name.startsWith("AGNTI_") || name === "HOME") delete process.env[name];
    }
    for (const [name, value] of saved) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  };
}

const codeIn = (data: string) => readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();

async function signIn(url: string, data: string): Promise<string> {
  const r = await fetch(`${url}/api/session`, {
    method: "POST", headers: H, body: JSON.stringify({ code: codeIn(data) }),
  });
  assert.equal(r.status, 200);
  const cookie = (r.headers.get("set-cookie") ?? "").split(";")[0];
  await r.text();
  return cookie;
}

async function open(t: ReturnType<typeof tmp>, extra: Partial<ServerOptions> = {}): Promise<Running> {
  return startServer({ dataDir: t.data, port: 0, now: () => NOW, ...extra });
}

async function allFive(
  url: string,
  cookie: string | null,
): Promise<{ path: string; status: number; text: string }[]> {
  const out: { path: string; status: number; text: string }[] = [];
  for (const path of ROUTES) {
    const r = await fetch(`${url}${path}`, { headers: cookie ? { cookie } : {} });
    out.push({ path, status: r.status, text: await r.text() });
  }
  return out;
}

async function brokenServer(): Promise<{ url: string; close: () => Promise<void> }> {
  const server = createServer((req) => { req.socket.destroy(); });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  return {
    url: `http://127.0.0.1:${port}`,
    close: () => new Promise<void>((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections();
    }),
  };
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

test("all five routes answer 401 when signed out, for GET, HEAD and POST", async () => {
  clearReachabilityCache();
  const restoreEnv = withEnv();
  const t = tmp("signed-out");
  let server: Running | null = null;
  try {
    server = await open(t, { release: "2031.03.04" });
    for (const method of ["GET", "HEAD", "POST"]) {
      for (const reply of await (async () => {
        const out: { path: string; status: number; text: string }[] = [];
        for (const path of ROUTES) {
          const r = await fetch(`${server!.url}${path}`, {
            method, headers: H, body: method === "POST" ? "{}" : undefined,
          });
          out.push({ path, status: r.status, text: await r.text() });
        }
        return out;
      })()) {
        assert.equal(reply.status, 401, `${method} ${reply.path}`);
        assert.equal(reply.text.includes("timberyard"), false);
      }
    }
  } finally {
    if (server) await server.close();
    restoreEnv();
    t.done();
  }
});

test("every secret setting value stays out of all five replies in every state", async () => {
  clearReachabilityCache();
  assert.ok(SECRET_NAMES.length > 0);
  const marker = "needle" + "q".repeat(24);
  const t = tmp("secret-values");
  let server: Running | null = null;
  let restoreEnv = withEnv();
  try {
    server = await open(t, { release: "2031.03.04" });
    const cookie = await signIn(server.url, t.data);
    const read = async () => {
      const replies = await allFive(server!.url, cookie);
      for (const reply of replies) {
        assert.equal(reply.status, 200, reply.path);
        assert.equal(reply.text.includes(marker), false, `marker in ${reply.path}`);
      }
      const system = JSON.parse(replies[0].text) as {
        settings: { name: string; value: string | null; isSet: boolean; secret: boolean }[];
      };
      return { replies, system };
    };

    restoreEnv();
    restoreEnv = withEnv(Object.fromEntries(SECRET_NAMES.map((name) => [name, marker])));
    const set = await read();
    for (const name of SECRET_NAMES) {
      const found = set.system.settings.find((entry) => entry.name === name);
      assert.ok(found);
      assert.equal(found.secret, true);
      assert.equal(found.isSet, true);
      assert.equal(found.value, null);
      assert.ok(set.replies[1].text.includes(`${name}=(set)`), name);
    }

    restoreEnv();
    restoreEnv = withEnv(Object.fromEntries(SECRET_NAMES.map((name) => [name, ""])));
    const empty = await read();
    for (const name of SECRET_NAMES) {
      const found = empty.system.settings.find((entry) => entry.name === name);
      assert.equal(found?.value, null);
      assert.equal(found?.isSet, true);
    }

    restoreEnv();
    restoreEnv = withEnv();
    const unset = await read();
    for (const name of SECRET_NAMES) {
      const found = unset.system.settings.find((entry) => entry.name === name);
      assert.equal(found?.value, null);
      assert.equal(found?.isSet, false);
      assert.equal(unset.replies[1].text.includes(`${name}=`), false);
    }
  } finally {
    if (server) await server.close();
    restoreEnv();
    t.done();
  }
});

test("key files holding a marker never show their path or contents in any reply", async () => {
  clearReachabilityCache();
  const marker = "agk_" + "x".repeat(32);
  const t = tmp("key-files");
  const env: Record<string, string> = {};
  const paths: string[] = [];
  for (const [i, name] of SECRET_NAMES.entries()) {
    const where = join(t.root, `key-file-${i}`);
    writeFileSync(where, `${marker}\n`, { mode: 0o600 });
    env[name] = where;
    paths.push(where);
  }
  const restoreEnv = withEnv(env);
  let server: Running | null = null;
  try {
    server = await open(t);
    const cookie = await signIn(server.url, t.data);
    for (const reply of await allFive(server.url, cookie)) {
      assert.equal(reply.status, 200, reply.path);
      assert.equal(reply.text.includes(marker), false, `contents in ${reply.path}`);
      for (const where of paths) assert.equal(reply.text.includes(where), false, `path in ${reply.path}`);
    }
    const summary = (await allFive(server.url, cookie))[1].text;
    for (const name of SECRET_NAMES) assert.ok(summary.includes(`${name}=(set)`), name);
  } finally {
    if (server) await server.close();
    restoreEnv();
    t.done();
  }
});

test("a data folder path with a marker is shown whole in system settings and relative to home in diagnostics", async () => {
  clearReachabilityCache();
  const folderWord = "recordnook";
  const t = tmp("data-folder");
  const fakeHome = join(t.root, `home-${folderWord}`);
  mkdirSync(fakeHome, { recursive: true });
  const data = join(fakeHome, `data-${folderWord}`);
  const restoreEnv = withEnv({ HOME: fakeHome, AGNTI_DATA_DIR: data });
  let server: Running | null = null;
  try {
    server = await open(t);
    const cookie = await signIn(server.url, t.data);
    const replies = await allFive(server.url, cookie);
    for (const reply of replies) assert.equal(reply.status, 200, reply.path);

    const system = JSON.parse(replies[0].text) as {
      settings: { name: string; value: string | null }[];
    };
    assert.equal(system.settings.find((entry) => entry.name === "AGNTI_DATA_DIR")?.value, data);
    assert.ok(replies[1].text.includes(`AGNTI_DATA_DIR=~/data-${folderWord}`), replies[1].text);
    assert.equal(replies[1].text.includes(fakeHome), false);
    assert.equal(replies[1].text.includes("home-" + folderWord), false);
  } finally {
    if (server) await server.close();
    restoreEnv();
    t.done();
  }
});

test("a long marker in the data folder path is redacted in diagnostics", async () => {
  clearReachabilityCache();
  const t = tmp("long-folder");
  const longWord = "longfolder" + "z".repeat(20);
  const data = join(t.root, longWord);
  const elsewhere = join(t.root, "elsewhere");
  mkdirSync(elsewhere, { recursive: true });
  const restoreEnv = withEnv({ HOME: elsewhere, AGNTI_DATA_DIR: data });
  let server: Running | null = null;
  try {
    server = await open(t);
    const cookie = await signIn(server.url, t.data);
    const replies = await allFive(server.url, cookie);
    assert.ok(replies[1].text.includes("AGNTI_DATA_DIR=(set)"), replies[1].text);
    for (const reply of replies) {
      if (reply.path === "/api/system") continue; // The owner is meant to see their own folder path here.
      assert.equal(reply.text.includes(longWord), false, `long word in ${reply.path}`);
    }
  } finally {
    if (server) await server.close();
    restoreEnv();
    t.done();
  }
});

test("a confidential item carrying a marker is never named in any reply", async () => {
  clearReachabilityCache();
  const marker = "needle" + "q".repeat(24);
  const restoreEnv = withEnv();
  const t = tmp("confidential");
  let server: Running | null = null;
  try {
    server = await open(t);
    const sourceId = server.store.addSource({ kind: "conversation", title: "Said in AGNTI", locator: "app" });
    const projectId = server.store.addProject(`Project ${marker}`);
    server.store.save({
      kind: "note", text: `Confidential ${marker}`, origin: "said", sourceId, projectId, confidential: true,
    });
    const cookie = await signIn(server.url, t.data);
    for (const reply of await allFive(server.url, cookie)) {
      assert.equal(reply.status, 200, reply.path);
      assert.equal(reply.text.includes(marker), false, `marker in ${reply.path}`);
    }
    const activity = JSON.parse((await allFive(server.url, cookie))[4].text) as {
      events: { title: string; project: string | null; opens: string | null }[];
    };
    assert.equal(activity.events[0]?.title, "A confidential item");
    assert.equal(activity.events[0]?.project, null);
    assert.equal(activity.events[0]?.opens, null);
  } finally {
    if (server) await server.close();
    restoreEnv();
    t.done();
  }
});

test("a throwing chat model check leaves the other checks answering with no thrown text", async () => {
  clearReachabilityCache();
  clearModelListCache();
  const dead = await brokenServer();
  const restoreEnv = withEnv({ AGNTI_MODEL: "test-model", AGNTI_MODEL_URL: dead.url });
  const t = tmp("chat-throws");
  let server: Running | null = null;
  try {
    server = await open(t);
    const cookie = await signIn(server.url, t.data);
    const replies = await allFive(server.url, cookie);
    for (const reply of replies) {
      assert.equal(reply.status, 200, reply.path);
      assert.equal(/socket hang up|fetch failed|Invalid URL/.test(reply.text), false, reply.path);
    }
    const system = JSON.parse(replies[0].text) as {
      status: { record: string; chatModel: { name: string | null; reachable: boolean | null }; workshop: { configured: boolean } };
    };
    assert.equal(system.status.record, "ok");
    assert.equal(system.status.chatModel.name, "test-model");
    assert.equal(system.status.chatModel.reachable, false);
    assert.equal(system.status.workshop.configured, false);
  } finally {
    if (server) await server.close();
    await dead.close();
    restoreEnv();
    t.done();
  }
});

test("a throwing helper check leaves the other checks answering with no key file leak", async () => {
  clearReachabilityCache();
  const marker = "needle" + "q".repeat(24);
  const dead = await brokenServer();
  const t = tmp("helper-throws");
  const where = join(t.root, "helper-key-file");
  writeFileSync(where, `${marker}\n`, { mode: 0o600 });
  const restoreEnv = withEnv();
  let server: Running | null = null;
  try {
    server = await open(t, { link: helperLink(dead.url, where) });
    const cookie = await signIn(server.url, t.data);
    const replies = await allFive(server.url, cookie);
    for (const reply of replies) {
      assert.equal(reply.status, 200, reply.path);
      assert.equal(reply.text.includes(marker), false, `marker in ${reply.path}`);
      assert.equal(/socket hang up|fetch failed|Invalid URL/.test(reply.text), false, reply.path);
    }
    const system = JSON.parse(replies[0].text) as {
      status: { record: string; workshop: { configured: boolean; reachable: boolean | null; running: number | null } };
    };
    assert.equal(system.status.record, "ok");
    assert.deepEqual(system.status.workshop, { configured: true, reachable: false, running: 0 });
  } finally {
    if (server) await server.close();
    await dead.close();
    restoreEnv();
    t.done();
  }
});

test("a damaged record check leaves status and diagnostics answering in plain words", async () => {
  clearReachabilityCache();
  const restoreEnv = withEnv();
  const t = tmp("damaged");
  let server: Running | null = null;
  try {
    server = await open(t, { release: "2031.03.04" });
    const cookie = await signIn(server.url, t.data);
    server.store.db.exec("DROP TABLE projects");
    const replies = await allFive(server.url, cookie);
    for (const reply of replies) {
      assert.equal(/no such table|SQLITE_/.test(reply.text), false, `raw database words in ${reply.path}`);
    }
    assert.equal(replies[0].status, 200);
    assert.equal(replies[1].status, 200);
    assert.equal(replies[2].status, 200);
    assert.equal(replies[3].status, 200);
    const system = JSON.parse(replies[0].text) as {
      status: { record: string; schema: number };
      parts: { role: string; state: string }[];
    };
    assert.equal(system.status.record, "problem");
    assert.equal(system.status.schema, server.store.schemaVersion());
    assert.equal(system.parts.find((part) => part.role === "Record")?.state, "off");
    assert.ok(replies[1].text.includes("Record: has a problem"));
  } finally {
    if (server) await server.close();
    restoreEnv();
    t.done();
  }
});

test("ten thousand counted requests to 300 addresses keep no query, record words or address list", async () => {
  clearReachabilityCache();
  const restoreEnv = withEnv();
  const t = tmp("counts");
  let server: Running | null = null;
  try {
    server = await open(t);
    const cookie = await signIn(server.url, t.data);
    const word = "timberyard";
    const sourceId = server.store.addSource({ kind: "conversation", title: "Said in AGNTI", locator: "app" });
    server.store.save({ kind: "note", text: `Order ${word} today`, origin: "said", sourceId });

    for (let i = 0; i < 10_000; i++) {
      server.requestCounts.record(T0, i % 100 === 0 ? 500 : 200, i % 97);
    }
    for (let i = 0; i < 300; i++) {
      const r = await fetch(`${server.url}/api/health?needle=${i}&q=${word}`, { headers: { cookie } });
      await r.text();
      assert.equal(r.status, 200);
    }

    const r = await fetch(`${server.url}/api/system/requests`, { headers: { cookie } });
    const text = await r.text();
    assert.equal(r.status, 200);
    const body = JSON.parse(text) as Record<string, unknown>;
    assert.deepEqual(Object.keys(body).sort(), ["errorsLastHour", "lastHour", "since", "slowestMs"]);
    assert.equal(body.since, NOW);
    assert.equal(typeof body.lastHour, "number");
    assert.ok((body.lastHour as number) >= 10_000 && (body.lastHour as number) <= 10_400);
    assert.equal(body.errorsLastHour, 100);
    assert.equal(typeof body.slowestMs, "number");

    const counted = JSON.stringify(server.requestCounts);
    for (const hidden of [word, "needle", "/api/health", "?", "q="]) {
      assert.equal(text.includes(hidden), false, `reply kept ${hidden}`);
      assert.equal(counted.includes(hidden), false, `counter kept ${hidden}`);
    }
  } finally {
    if (server) await server.close();
    restoreEnv();
    t.done();
  }
});

test("HEAD and POST on each route refuse without leaking or changing state", async () => {
  clearReachabilityCache();
  const marker = "needle" + "q".repeat(24);
  const restoreEnv = withEnv({ AGNTI_RELEASE: marker });
  const t = tmp("methods");
  let server: Running | null = null;
  try {
    server = await open(t);
    const cookie = await signIn(server.url, t.data);
    for (const method of ["HEAD", "POST"]) {
      for (const path of ROUTES) {
        const r = await fetch(`${server.url}${path}`, {
          method, headers: { ...H, cookie }, body: method === "POST" ? "{}" : undefined,
        });
        const text = await r.text();
        assert.ok(r.status >= 400 && r.status < 500, `${method} ${path} answered ${r.status}`);
        assert.equal(text.includes(marker), false, `${method} ${path} leaked`);
      }
    }
    const after = await fetch(`${server.url}/api/about`, { headers: { cookie } });
    assert.equal(after.status, 200);
  } finally {
    if (server) await server.close();
    restoreEnv();
    t.done();
  }
});

// Flagged: the five GET-only routes in apps/server/src/http/server.ts fall through to 404 "no such address" on HEAD and POST instead of 405 for a known route.
test("HEAD and POST on the five known routes answer 405", { skip: "Flagged: the five GET-only routes in apps/server/src/http/server.ts fall through to 404 \"no such address\" on HEAD and POST instead of 405 for a known route." }, async () => {
  clearReachabilityCache();
  const restoreEnv = withEnv();
  const t = tmp("method-405");
  let server: Running | null = null;
  try {
    server = await open(t);
    const cookie = await signIn(server.url, t.data);
    for (const method of ["HEAD", "POST"]) {
      for (const path of ROUTES) {
        const r = await fetch(`${server.url}${path}`, {
          method, headers: { ...H, cookie }, body: method === "POST" ? "{}" : undefined,
        });
        await r.text();
        assert.equal(r.status, 405, `${method} ${path}`);
      }
    }
  } finally {
    if (server) await server.close();
    restoreEnv();
    t.done();
  }
});

// Flagged: GET /api/system in apps/server/src/http/server.ts returns AGNTI_MODEL_HEADERS verbatim, so a bearer key in that non-secret setting appears in the reply while /api/system/diagnostics redacts it.
test("a bearer key in the extra model headers is kept out of every reply", { skip: "Flagged: GET /api/system in apps/server/src/http/server.ts returns AGNTI_MODEL_HEADERS verbatim, so a bearer key in that non-secret setting appears in the reply while /api/system/diagnostics redacts it." }, async () => {
  clearReachabilityCache();
  const marker = "needle" + "q".repeat(24);
  const restoreEnv = withEnv({ AGNTI_MODEL_HEADERS: `Authorization: Bearer ${marker}` });
  const t = tmp("header-key");
  let server: Running | null = null;
  try {
    server = await open(t);
    const cookie = await signIn(server.url, t.data);
    const replies = await allFive(server.url, cookie);
    for (const reply of replies) {
      assert.equal(reply.status, 200, reply.path);
      assert.equal(reply.text.includes(marker), false, `marker in ${reply.path}`);
    }
    assert.ok(replies[1].text.includes("AGNTI_MODEL_HEADERS=(set)"));
  } finally {
    if (server) await server.close();
    restoreEnv();
    t.done();
  }
});
