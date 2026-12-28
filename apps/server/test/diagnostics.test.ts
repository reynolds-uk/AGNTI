// T48-05: GET /api/system/diagnostics gives a bug-report summary with no private details.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/index.ts";
import type { Running } from "../src/index.ts";
import { clearReachabilityCache } from "../src/settings/status.ts";
import { systemView } from "../../web/src/system-model.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
const NOW = "2026-12-25T09:00:00.000Z";

function tmp(label: string) {
  const root = mkdtempSync(join(tmpdir(), `agnti-diagnostics-${label}-`));
  return {
    root,
    data: join(root, "data"),
    done: () => rmSync(root, { recursive: true, force: true }),
  };
}

function withEnv(extra: Record<string, string> = {}): () => void {
  const saved = new Map<string, string | undefined>();
  for (const key of Object.keys(process.env)) {
    if (key.startsWith("AGNTI_") || key === "HOME") {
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
      if (key.startsWith("AGNTI_") || key === "HOME") delete process.env[key];
    }
    for (const [key, value] of saved) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  };
}

function signInCode(data: string): string {
  return readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();
}

async function signIn(url: string, data: string): Promise<string> {
  const r = await fetch(`${url}/api/session`, {
    method: "POST",
    headers: H,
    body: JSON.stringify({ code: signInCode(data) }),
  });
  assert.equal(r.status, 200);
  const cookie = (r.headers.get("set-cookie") ?? "").split(";")[0];
  await r.text();
  return cookie;
}

async function diagnostics(url: string, cookie: string | null): Promise<{ status: number; headers: Headers; text: string }> {
  const r = await fetch(`${url}/api/system/diagnostics`, {
    headers: cookie ? { cookie } : {},
  });
  return { status: r.status, headers: r.headers, text: await r.text() };
}

async function open(t: ReturnType<typeof tmp>, extra: Parameters<typeof startServer>[0] = {}): Promise<Running> {
  return startServer({ dataDir: t.data, port: 0, now: () => NOW, ...extra });
}

test("GET /api/system/diagnostics is signed in only and answers plain text", async () => {
  clearReachabilityCache();
  const restoreEnv = withEnv();
  const t = tmp("signed-in");
  let server: Running | null = null;
  try {
    server = await open(t, { release: "2026.12.25" });
    const refused = await diagnostics(server.url, null);
    assert.equal(refused.status, 401);

    const cookie = await signIn(server.url, t.data);
    const reply = await diagnostics(server.url, cookie);
    assert.equal(reply.status, 200);
    assert.match(reply.headers.get("content-type") ?? "", /^text\/plain/);
    assert.equal(reply.headers.get("cache-control"), "no-store");
    assert.match(reply.text, /^AGNTI diagnostics\n/);
    assert.ok(reply.text.includes(`Version: 2026.12.25`));
    assert.ok(reply.text.includes(`Schema: ${server.store.schemaVersion()}`));
    assert.ok(reply.text.includes(`Node version: ${process.version}`));
    assert.ok(reply.text.includes(`Platform: ${process.platform}`));
  } finally {
    if (server) await server.close();
    restoreEnv();
    t.done();
  }
});

test("every status line on the System screen appears in the summary", async () => {
  clearReachabilityCache();
  const restoreEnv = withEnv();
  const t = tmp("status");
  let server: Running | null = null;
  try {
    const factoryFile = join(t.root, "factory.json");
    writeFileSync(factoryFile, "{}\n");
    server = await open(t, { release: "2026.12.25", factoryFile });
    const cookie = await signIn(server.url, t.data);
    const system = await fetch(`${server.url}/api/system`, { headers: { cookie } });
    assert.equal(system.status, 200);
    const reply = await system.json() as Parameters<typeof systemView>[0];
    const view = systemView(reply, new Date(NOW));
    const text = (await diagnostics(server.url, cookie)).text;
    for (const row of view.rows) {
      assert.ok(text.includes(`${row.label}: ${row.value}`), `${row.label}: ${row.value}`);
    }
    assert.ok(text.includes("Started: today at 09:00"));
    assert.ok(text.includes("Factory: on"));
    assert.ok(text.includes("Last backup: none yet"));
  } finally {
    if (server) await server.close();
    restoreEnv();
    t.done();
  }
});

// Fault: the summary took "today" from the machine's clock, not the server's own, so the test above
// passed only on the day it was written (the 25th of December 2026) and failed every check from midnight.
test("the summary tells the day by the server's own clock, whatever today is", async () => {
  clearReachabilityCache();
  const restoreEnv = withEnv();
  const t = tmp("clock");
  let server: Running | null = null;
  try {
    // A start time years away from any real day: only the server's own clock can call it "today".
    server = await open(t, { release: "2031.03.04", now: () => "2031-03-04T09:00:00.000Z" });
    const cookie = await signIn(server.url, t.data);
    const text = (await diagnostics(server.url, cookie)).text;
    assert.ok(text.includes("Started: today at 09:00"), text);
  } finally {
    if (server) await server.close();
    restoreEnv();
    t.done();
  }
});

test("secrets, private-looking settings and record items never appear in the bytes", async () => {
  clearReachabilityCache();
  const t = tmp("secrets");
  const key = "agk_" + "x".repeat(32);
  const userWord = "privateperson";
  const privateItem = "record-item-" + key.slice(-10);
  const fakeHome = join(t.root, "fake-home");
  const where = join(fakeHome, "helper-key");
  const restoreEnv = withEnv({
    HOME: fakeHome,
    AGNTI_RELEASE: "2026.12.25",
    AGNTI_DATA_DIR: join(fakeHome, "agnti-data"),
    AGNTI_HELPER_TOKEN_PATH: where,
    AGNTI_MODEL_KEY_PATH: join(fakeHome, "model-key"),
    AGNTI_HOST: "records.example.test",
    AGNTI_MODEL_URL: "http://helper.example.test:11434",
    AGNTI_MODEL_HEADERS: `Authorization: Bearer ${key}`,
    AGNTI_ORIGINS: `https://${userWord}.example.test`,
  });
  let server: Running | null = null;
  try {
    server = await open(t);
    const sourceId = server.store.addSource({ kind: "conversation", title: "Said in AGNTI", locator: "app" });
    const projectId = server.store.addProject("Private project");
    server.store.save({ kind: "note", text: privateItem, origin: "said", sourceId, projectId });
    const cookie = await signIn(server.url, t.data);
    const summary = (await diagnostics(server.url, cookie)).text;

    for (const hidden of [
      key, fakeHome, userWord, privateItem, "records.example.test", "helper.example.test",
      join(fakeHome, "agnti-data"), "/Users/", "/home/",
    ]) {
      assert.equal(summary.includes(hidden), false, `summary leaked ${hidden}`);
    }
    for (const shown of [
      "AGNTI_DATA_DIR=~/agnti-data",
      "AGNTI_HELPER_TOKEN_PATH=(set)",
      "AGNTI_MODEL_KEY_PATH=(set)",
      "AGNTI_HOST=(set)",
      "AGNTI_MODEL_URL=(set)",
      "AGNTI_MODEL_HEADERS=(set)",
      "AGNTI_ORIGINS=(set)",
    ]) {
      assert.ok(summary.includes(shown), shown);
    }
  } finally {
    if (server) await server.close();
    restoreEnv();
    t.done();
  }
});

test("only settings that differ from their default are listed, including app changes", async () => {
  clearReachabilityCache();
  const restoreEnv = withEnv();
  const t = tmp("defaults");
  let server: Running | null = null;
  try {
    server = await open(t);
    const cookie = await signIn(server.url, t.data);
    const before = (await diagnostics(server.url, cookie)).text;
    assert.equal(before.includes("AGNTI_PORT="), false);
    assert.equal(before.includes("AGNTI_HELPER_EVERY_MS="), false);
    assert.equal(before.includes("AGNTI_MODEL="), false);

    const put = await fetch(`${server.url}/api/system/settings/AGNTI_CONTEXT_WORDS`, {
      method: "PUT",
      headers: { ...H, cookie },
      body: JSON.stringify({ value: "900" }),
    });
    assert.equal(put.status, 200);
    const changed = (await diagnostics(server.url, cookie)).text;
    assert.ok(changed.includes("AGNTI_CONTEXT_WORDS=900"));

    const del = await fetch(`${server.url}/api/system/settings/AGNTI_CONTEXT_WORDS`, {
      method: "DELETE",
      headers: { ...H, cookie },
    });
    assert.equal(del.status, 200);
    const reset = (await diagnostics(server.url, cookie)).text;
    assert.equal(reset.includes("AGNTI_CONTEXT_WORDS="), false);
  } finally {
    if (server) await server.close();
    restoreEnv();
    t.done();
  }
});

test("the summary names the platform family, not the machine or worker profile names", async () => {
  clearReachabilityCache();
  const t = tmp("machine");
  const key = "wf_" + "q".repeat(24);
  const workerName = "worker-" + key.slice(-8);
  const workersDir = join(t.root, "workers");
  mkdirSync(workersDir, { recursive: true });
  writeFileSync(join(workersDir, "one.json"), JSON.stringify({
    profileVersion: 1,
    id: workerName,
    role: "Researcher",
    lane: "research",
    adapter: "local-worker",
    model: null,
    budgetPence: 250,
    timeLimitSeconds: 300,
    mayAskFor: ["more-time", "a-decision"],
  }));
  const restoreEnv = withEnv();
  let server: Running | null = null;
  try {
    server = await open(t, { workersDir, release: "2026.12.25" });
    const cookie = await signIn(server.url, t.data);
    const summary = (await diagnostics(server.url, cookie)).text;
    assert.ok(summary.includes(`Platform: ${process.platform}`));
    assert.equal(summary.includes(workerName), false);
    const host = hostname();
    if (host.length >= 6) assert.equal(summary.includes(host), false);
  } finally {
    if (server) await server.close();
    restoreEnv();
    t.done();
  }
});
