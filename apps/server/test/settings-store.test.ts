// Editable settings and why each is safe to change while the server runs:
// - AGNTI_MODEL: only picks another model the model server already lists.
// - AGNTI_CONTEXT_WORDS: only limits how many words of the record a chat request includes.
// - AGNTI_MODEL_MAX_TOKENS: only caps the reply size a chat request asks the model for.
// - AGNTI_MODEL_TIMEOUT_MS: only stops a slow model reply sooner or later.
// - AGNTI_JOB_TIME_LIMIT_S: only bounds a job's run time when it is dispatched.
// - AGNTI_NOTICE_*: only choose which phone notices are sent and when they are held.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RecordStore, startServer } from "../src/index.ts";
import type { Running } from "../src/index.ts";
import { SETTINGS, settingByName } from "../src/settings/registry.ts";
import { SettingsStore, effectiveSetting } from "../src/settings/store.ts";
import { chatSettings } from "../src/chat/settings.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
const NOW = "2026-12-24T09:00:00.000Z";

const EDITABLE = [
  { name: "AGNTI_MODEL_TIMEOUT_MS", value: "4500" },
  { name: "AGNTI_MODEL_MAX_TOKENS", value: "123" },
  { name: "AGNTI_CONTEXT_WORDS", value: "900" },
  { name: "AGNTI_JOB_TIME_LIMIT_S", value: "900" },
] as const;

function tmp(label: string) {
  const root = mkdtempSync(join(tmpdir(), `agnti-settings-${label}-`));
  return {
    root,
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

async function getSettings(url: string, cookie: string): Promise<Record<string, any>> {
  const reply = await call(url, "GET", "/api/system", cookie);
  assert.equal(reply.status, 200);
  return Object.fromEntries(
    (reply.body.settings as Array<Record<string, any>>).map((setting) => [setting.name, setting]),
  );
}

async function fakeModel(): Promise<{
  url: string;
  seen: any[];
  close: () => Promise<void>;
}> {
  const seen: any[] = [];
  const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    try {
      seen.push(JSON.parse(Buffer.concat(chunks).toString("utf8")));
    } catch {
      seen.push(null);
    }
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: "Ready." } }] })}\n\n`);
    res.write("data: [DONE]\n\n");
    res.end();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  return {
    url: `http://127.0.0.1:${port}`,
    seen,
    close: () => new Promise<void>((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections();
    }),
  };
}

test("SettingsStore keeps, replaces and deletes one value in the record", () => {
  const t = tmp("store");
  let store: RecordStore | null = null;
  try {
    store = new RecordStore({ path: join(t.root, "record.sqlite"), now: () => NOW });
    const times = ["2026-12-24T09:00:00.000Z", "2026-12-24T09:01:00.000Z"];
    let tick = 0;
    const settings = new SettingsStore(store.db, () => times[tick++] ?? times[1]);
    assert.equal(settings.get("AGNTI_CONTEXT_WORDS"), null);
    settings.set("AGNTI_CONTEXT_WORDS", "700");
    assert.equal(settings.get("AGNTI_CONTEXT_WORDS"), "700");
    assert.equal(settings.all().get("AGNTI_CONTEXT_WORDS"), "700");
    const row = store.db.prepare("SELECT value, changed_at FROM settings WHERE name = ?")
      .get("AGNTI_CONTEXT_WORDS") as { value: string; changed_at: string };
    assert.equal(row.value, "700");
    assert.equal(row.changed_at, times[0]);

    settings.set("AGNTI_CONTEXT_WORDS", "800");
    assert.equal(settings.get("AGNTI_CONTEXT_WORDS"), "800");
    const changed = store.db.prepare("SELECT changed_at FROM settings WHERE name = ?")
      .get("AGNTI_CONTEXT_WORDS") as { changed_at: string };
    assert.equal(changed.changed_at, times[1]);

    assert.equal(settings.delete("AGNTI_CONTEXT_WORDS"), true);
    assert.equal(settings.get("AGNTI_CONTEXT_WORDS"), null);
    assert.equal(settings.delete("AGNTI_CONTEXT_WORDS"), false);
  } finally {
    store?.close();
    t.done();
  }
});

test("effectiveSetting prefers the app value, then the environment, then the default", () => {
  const t = tmp("effective");
  let store: RecordStore | null = null;
  try {
    store = new RecordStore({ path: join(t.root, "record.sqlite"), now: () => NOW });
    const settings = new SettingsStore(store.db, () => NOW);
    const env = { AGNTI_CONTEXT_WORDS: "1500" };

    assert.equal(effectiveSetting("AGNTI_CONTEXT_WORDS", store.db, env), "1500");
    assert.equal(effectiveSetting("AGNTI_CONTEXT_WORDS", store.db, {}), "600");

    settings.set("AGNTI_CONTEXT_WORDS", "1200");
    assert.equal(effectiveSetting("AGNTI_CONTEXT_WORDS", store.db, env), "1200");
    assert.equal(effectiveSetting("AGNTI_CONTEXT_WORDS", store.db, {}), "1200");

    settings.delete("AGNTI_CONTEXT_WORDS");
    assert.equal(effectiveSetting("AGNTI_CONTEXT_WORDS", store.db, env), "1500");
    assert.equal(effectiveSetting("AGNTI_CONTEXT_WORDS", store.db, {}), "600");
    assert.equal(effectiveSetting("AGNTI_CONTEXT_WORDS", store.db, {}, "42"), "42");
  } finally {
    store?.close();
    t.done();
  }
});

test("the editable registry list is small: the numbers, the model choice and the notice settings", () => {
  const editable = SETTINGS.filter((setting) => setting.editable);
  assert.ok(editable.length >= 9 && editable.length <= 12, `editable count ${editable.length}`);
  const noticeNames = [
    "AGNTI_NOTICE_JOB_FINISHED",
    "AGNTI_NOTICE_APPROVAL",
    "AGNTI_NOTICE_BRIEF",
    "AGNTI_NOTICE_FACTORY",
    "AGNTI_NOTICE_QUIET_HOURS",
  ];
  assert.deepEqual(
    editable.map((setting) => setting.name).sort(),
    [...EDITABLE.map((item) => item.name), "AGNTI_MODEL", ...noticeNames].sort(),
  );
  for (const setting of editable) {
    assert.equal(setting.livesIn, "app", setting.name);
    assert.equal(setting.needsRestart, false, setting.name);
    assert.equal(setting.secret, false, setting.name);
    assert.ok(setting.group !== "sign-in" && setting.group !== "workshop", setting.name);
    if (setting.name === "AGNTI_MODEL") {
      assert.equal(setting.type, "choice", setting.name);
      assert.equal(setting.group, "chat");
      assert.ok(Array.isArray(setting.choices), setting.name);
    } else if (setting.group === "notices") {
      assert.ok(["boolean", "choice"].includes(setting.type), setting.name);
      if (setting.type === "boolean") {
        assert.equal(setting.default, "true", setting.name);
      } else {
        assert.deepEqual(setting.choices, ["none", "22:00-07:00", "20:00-08:00"], setting.name);
        assert.equal(setting.default, "none", setting.name);
      }
    } else {
      assert.equal(setting.type, "number", setting.name);
      assert.equal(typeof setting.min, "number", setting.name);
      assert.equal(typeof setting.max, "number", setting.name);
      assert.equal(typeof setting.unit, "string", setting.name);
    }
  }
});

test("PUT changes a setting, answers it and GET /api/system reads it back", async () => {
  const restoreEnv = withEnv();
  const t = tmp("put-get");
  let server: Running | null = null;
  try {
    server = await startServer({ dataDir: t.data, port: 0, now: () => NOW });
    const cookie = await signIn(server.url, t.data);
    const put = await call(
      server.url,
      "PUT",
      "/api/system/settings/AGNTI_CONTEXT_WORDS",
      cookie,
      { value: "1200" },
    );
    assert.equal(put.status, 200);
    assert.equal(put.body.name, "AGNTI_CONTEXT_WORDS");
    assert.equal(put.body.value, "1200");
    assert.equal(put.body.isSet, true);
    assert.equal(put.body.editable, true);
    assert.equal(put.body.livesIn, "app");
    assert.equal(put.body.default, "600");

    const settings = await getSettings(server.url, cookie);
    assert.equal(settings.AGNTI_CONTEXT_WORDS.value, "1200");
    assert.equal(settings.AGNTI_CONTEXT_WORDS.isSet, true);

    const row = server.store.db.prepare("SELECT value FROM settings WHERE name = ?")
      .get("AGNTI_CONTEXT_WORDS") as { value: string };
    assert.equal(row.value, "1200");
  } finally {
    if (server) await server.close();
    restoreEnv();
    t.done();
  }
});

test("each editable setting changes, reads back and is seen by the code that uses it", async () => {
  const restoreEnv = withEnv();
  const t = tmp("each");
  let server: Running | null = null;
  try {
    server = await startServer({ dataDir: t.data, port: 0, now: () => NOW });
    const cookie = await signIn(server.url, t.data);

    for (const item of EDITABLE) {
      const put = await call(
        server.url,
        "PUT",
        `/api/system/settings/${item.name}`,
        cookie,
        { value: item.value },
      );
      assert.equal(put.status, 200, item.name);
      assert.equal(put.body.value, item.value, item.name);
      const settings = await getSettings(server.url, cookie);
      assert.equal(settings[item.name].value, item.value, item.name);

      if (item.name === "AGNTI_MODEL_TIMEOUT_MS") {
        assert.equal(
          chatSettings({ AGNTI_MODEL: "stand-in" }, server.store.db)?.timeoutMs,
          Number(item.value),
        );
      } else if (item.name === "AGNTI_MODEL_MAX_TOKENS") {
        assert.equal(
          chatSettings({ AGNTI_MODEL: "stand-in" }, server.store.db)?.maxTokens,
          Number(item.value),
        );
      } else if (item.name === "AGNTI_CONTEXT_WORDS") {
        assert.equal(
          chatSettings({ AGNTI_MODEL: "stand-in" }, server.store.db)?.contextWords,
          Number(item.value),
        );
        const context = await call(server.url, "GET", "/api/context?q=cedar", cookie);
        assert.equal(context.status, 200);
        assert.equal(context.body.budget, Number(item.value));
      } else if (item.name === "AGNTI_JOB_TIME_LIMIT_S") {
        assert.equal(effectiveSetting(item.name, server.store.db), item.value);
      }
    }
  } finally {
    if (server) await server.close();
    restoreEnv();
    t.done();
  }
});

test("an out of range change is refused with a plain reason and changes nothing", async () => {
  const restoreEnv = withEnv();
  const t = tmp("range");
  let server: Running | null = null;
  try {
    server = await startServer({ dataDir: t.data, port: 0, now: () => NOW });
    const cookie = await signIn(server.url, t.data);
    for (const definition of SETTINGS.filter(
      (setting) => setting.editable && setting.type === "number",
    )) {
      const below = definition.min! - 1;
      const above = definition.max! + 1;
      for (const value of [String(below), String(above)]) {
        const put = await call(
          server.url,
          "PUT",
          `/api/system/settings/${definition.name}`,
          cookie,
          { value },
        );
        assert.equal(put.status, 400, `${definition.name} ${value}`);
        assert.equal(typeof put.body.error, "string");
        assert.match(put.body.error, new RegExp(definition.name));
        assert.match(put.body.error, /whole number/);
      }
    }
    const rows = server.store.db.prepare("SELECT count(*) AS n FROM settings").get() as { n: number };
    assert.equal(Number(rows.n), 0);
  } finally {
    if (server) await server.close();
    restoreEnv();
    t.done();
  }
});

test("wrong type, empty, decimal, sign and enormous values are refused", async () => {
  const restoreEnv = withEnv();
  const t = tmp("bad-values");
  let server: Running | null = null;
  try {
    server = await startServer({ dataDir: t.data, port: 0, now: () => NOW });
    const cookie = await signIn(server.url, t.data);
    const bad = [
      "", "   ", "many", "1.5", "-1", "+10", "1e3", "10 00",
      "9".repeat(400), "9".repeat(20_000),
    ];
    for (const value of bad) {
      const put = await call(
        server.url,
        "PUT",
        "/api/system/settings/AGNTI_MODEL_MAX_TOKENS",
        cookie,
        { value },
      );
      assert.equal(put.status, 400, JSON.stringify(value.slice(0, 20)));
      assert.equal(typeof put.body.error, "string");
      assert.match(put.body.error, /AGNTI_MODEL_MAX_TOKENS/);
    }
    const nonText = await call(
      server.url,
      "PUT",
      "/api/system/settings/AGNTI_MODEL_MAX_TOKENS",
      cookie,
      { value: 42 },
    );
    assert.equal(nonText.status, 400);
    assert.equal(typeof nonText.body.error, "string");
    const rows = server.store.db.prepare("SELECT count(*) AS n FROM settings").get() as { n: number };
    assert.equal(Number(rows.n), 0);
  } finally {
    if (server) await server.close();
    restoreEnv();
    t.done();
  }
});

test("a setting that is not editable answers 403 to PUT and DELETE", async () => {
  const restoreEnv = withEnv();
  const t = tmp("read-only");
  let server: Running | null = null;
  try {
    server = await startServer({ dataDir: t.data, port: 0, now: () => NOW });
    const cookie = await signIn(server.url, t.data);
    for (const name of [
      "AGNTI_HOST",
      "AGNTI_PORT",
      "AGNTI_DATA_DIR",
      "AGNTI_SECURE",
      "AGNTI_MODEL_URL",
      "AGNTI_HELPER_TOKEN_PATH",
      "AGNTI_HELPER_EVERY_MS",
      "AGNTI_PUSH_URL",
    ]) {
      assert.notEqual(settingByName(name)?.editable, true, name);
      const put = await call(server.url, "PUT", `/api/system/settings/${name}`, cookie, { value: "1" });
      assert.equal(put.status, 403, name);
      assert.equal(typeof put.body.error, "string");
      const del = await call(server.url, "DELETE", `/api/system/settings/${name}`, cookie);
      assert.equal(del.status, 403, name);
      assert.equal(typeof del.body.error, "string");
    }
  } finally {
    if (server) await server.close();
    restoreEnv();
    t.done();
  }
});

test("an unknown setting name answers 404 to PUT and DELETE", async () => {
  const restoreEnv = withEnv();
  const t = tmp("unknown");
  let server: Running | null = null;
  try {
    server = await startServer({ dataDir: t.data, port: 0, now: () => NOW });
    const cookie = await signIn(server.url, t.data);
    for (const name of ["AGNTI_NOPE", "AGNTI_CONTEXT_WORDS_EXTRA"]) {
      const put = await call(server.url, "PUT", `/api/system/settings/${name}`, cookie, { value: "1" });
      assert.equal(put.status, 404, name);
      assert.equal(typeof put.body.error, "string");
      const del = await call(server.url, "DELETE", `/api/system/settings/${name}`, cookie);
      assert.equal(del.status, 404, name);
      assert.equal(typeof del.body.error, "string");
    }
  } finally {
    if (server) await server.close();
    restoreEnv();
    t.done();
  }
});

test("signed out, GET /api/system and the setting changes answer 401", async () => {
  const restoreEnv = withEnv();
  const t = tmp("signed-out");
  let server: Running | null = null;
  try {
    server = await startServer({ dataDir: t.data, port: 0, now: () => NOW });
    assert.equal((await call(server.url, "GET", "/api/system", null)).status, 401);
    assert.equal(
      (await call(server.url, "PUT", "/api/system/settings/AGNTI_CONTEXT_WORDS", null, { value: "1200" })).status,
      401,
    );
    assert.equal(
      (await call(server.url, "DELETE", "/api/system/settings/AGNTI_CONTEXT_WORDS", null)).status,
      401,
    );
  } finally {
    if (server) await server.close();
    restoreEnv();
    t.done();
  }
});

test("DELETE puts a changed setting back to its default and the code sees it", async () => {
  const restoreEnv = withEnv();
  const t = tmp("delete-default");
  let server: Running | null = null;
  try {
    server = await startServer({ dataDir: t.data, port: 0, now: () => NOW });
    const cookie = await signIn(server.url, t.data);
    assert.equal(
      (await call(server.url, "PUT", "/api/system/settings/AGNTI_CONTEXT_WORDS", cookie, { value: "1200" })).status,
      200,
    );
    assert.equal((await call(server.url, "GET", "/api/context?q=cedar", cookie)).body.budget, 1200);

    const del = await call(server.url, "DELETE", "/api/system/settings/AGNTI_CONTEXT_WORDS", cookie);
    assert.equal(del.status, 200);
    assert.equal(del.body.name, "AGNTI_CONTEXT_WORDS");
    assert.equal(del.body.value, null);
    assert.equal(del.body.isSet, false);
    assert.equal(del.body.default, "600");

    const settings = await getSettings(server.url, cookie);
    assert.equal(settings.AGNTI_CONTEXT_WORDS.value, null);
    assert.equal(settings.AGNTI_CONTEXT_WORDS.isSet, false);
    assert.equal((await call(server.url, "GET", "/api/context?q=cedar", cookie)).body.budget, 600);
    assert.equal(chatSettings({ AGNTI_MODEL: "stand-in" }, server.store.db)?.contextWords, 600);
  } finally {
    if (server) await server.close();
    restoreEnv();
    t.done();
  }
});

test("two changes in a row replace the same kept row", async () => {
  const restoreEnv = withEnv();
  const t = tmp("twice");
  let server: Running | null = null;
  try {
    server = await startServer({ dataDir: t.data, port: 0, now: () => NOW });
    const cookie = await signIn(server.url, t.data);
    assert.equal(
      (await call(server.url, "PUT", "/api/system/settings/AGNTI_CONTEXT_WORDS", cookie, { value: "1100" })).status,
      200,
    );
    assert.equal(
      (await call(server.url, "PUT", "/api/system/settings/AGNTI_CONTEXT_WORDS", cookie, { value: "1400" })).status,
      200,
    );
    const settings = await getSettings(server.url, cookie);
    assert.equal(settings.AGNTI_CONTEXT_WORDS.value, "1400");
    const rows = server.store.db.prepare("SELECT name, value FROM settings").all() as Array<{
      name: string;
      value: string;
    }>;
    assert.equal(rows.length, 1);
    assert.equal(rows[0].name, "AGNTI_CONTEXT_WORDS");
    assert.equal(rows[0].value, "1400");
  } finally {
    if (server) await server.close();
    restoreEnv();
    t.done();
  }
});

test("a change survives a restart of the server on the same record", async () => {
  const restoreEnv = withEnv();
  const t = tmp("restart");
  let first: Running | null = null;
  let second: Running | null = null;
  try {
    first = await startServer({ dataDir: t.data, port: 0, now: () => NOW });
    const cookie = await signIn(first.url, t.data);
    const put = await call(
      first.url,
      "PUT",
      "/api/system/settings/AGNTI_MODEL_MAX_TOKENS",
      cookie,
      { value: "1500" },
    );
    assert.equal(put.status, 200);
    await first.close();
    first = null;

    second = await startServer({ dataDir: t.data, port: 0, now: () => NOW });
    const cookie2 = await signIn(second.url, t.data);
    const settings = await getSettings(second.url, cookie2);
    assert.equal(settings.AGNTI_MODEL_MAX_TOKENS.value, "1500");
    assert.equal(settings.AGNTI_MODEL_MAX_TOKENS.isSet, true);
    assert.equal(
      chatSettings({ AGNTI_MODEL: "stand-in" }, second.store.db)?.maxTokens,
      1500,
    );
  } finally {
    if (second) await second.close();
    if (first) await first.close();
    restoreEnv();
    t.done();
  }
});

test("the app value wins over the environment and DELETE reveals the environment, then the default", async () => {
  const restoreEnv = withEnv({ AGNTI_CONTEXT_WORDS: "1500", AGNTI_MODEL: "stand-in" });
  const t = tmp("env-fallback");
  let server: Running | null = null;
  try {
    server = await startServer({ dataDir: t.data, port: 0, now: () => NOW });
    const cookie = await signIn(server.url, t.data);
    let settings = await getSettings(server.url, cookie);
    assert.equal(settings.AGNTI_CONTEXT_WORDS.value, "1500");
    assert.equal(settings.AGNTI_CONTEXT_WORDS.isSet, true);
    assert.equal(chatSettings(process.env, server.store.db)?.contextWords, 1500);

    await call(server.url, "PUT", "/api/system/settings/AGNTI_CONTEXT_WORDS", cookie, { value: "1200" });
    settings = await getSettings(server.url, cookie);
    assert.equal(settings.AGNTI_CONTEXT_WORDS.value, "1200");
    assert.equal(chatSettings(process.env, server.store.db)?.contextWords, 1200);

    const del = await call(server.url, "DELETE", "/api/system/settings/AGNTI_CONTEXT_WORDS", cookie);
    assert.equal(del.status, 200);
    assert.equal(del.body.value, "1500");
    assert.equal(del.body.isSet, true);
    assert.equal(chatSettings(process.env, server.store.db)?.contextWords, 1500);

    delete process.env.AGNTI_CONTEXT_WORDS;
    const delAgain = await call(server.url, "DELETE", "/api/system/settings/AGNTI_CONTEXT_WORDS", cookie);
    assert.equal(delAgain.status, 200);
    assert.equal(delAgain.body.value, null);
    assert.equal(delAgain.body.isSet, false);
    assert.equal(chatSettings(process.env, server.store.db)?.contextWords, 600);
  } finally {
    if (server) await server.close();
    restoreEnv();
    t.done();
  }
});

test("a refused change leaves the previous kept value in place", async () => {
  const restoreEnv = withEnv();
  const t = tmp("unchanged");
  let server: Running | null = null;
  try {
    server = await startServer({ dataDir: t.data, port: 0, now: () => NOW });
    const cookie = await signIn(server.url, t.data);
    assert.equal(
      (await call(server.url, "PUT", "/api/system/settings/AGNTI_CONTEXT_WORDS", cookie, { value: "1200" })).status,
      200,
    );
    const bad = await call(
      server.url,
      "PUT",
      "/api/system/settings/AGNTI_CONTEXT_WORDS",
      cookie,
      { value: "50" },
    );
    assert.equal(bad.status, 400);
    assert.match(bad.body.error, /100 to 3000/);
    const settings = await getSettings(server.url, cookie);
    assert.equal(settings.AGNTI_CONTEXT_WORDS.value, "1200");
    const row = server.store.db.prepare("SELECT value FROM settings WHERE name = ?")
      .get("AGNTI_CONTEXT_WORDS") as { value: string };
    assert.equal(row.value, "1200");
  } finally {
    if (server) await server.close();
    restoreEnv();
    t.done();
  }
});

test("each change logs one line with the setting name and never the value", async () => {
  const restoreEnv = withEnv();
  const t = tmp("log");
  let server: Running | null = null;
  const lines: string[] = [];
  const original = console.log;
  try {
    server = await startServer({ dataDir: t.data, port: 0, now: () => NOW });
    const cookie = await signIn(server.url, t.data);
    console.log = (...parts: unknown[]) => {
      lines.push(parts.map((part) => String(part)).join(" "));
    };
    const put = await call(
      server.url,
      "PUT",
      "/api/system/settings/AGNTI_CONTEXT_WORDS",
      cookie,
      { value: "1234" },
    );
    assert.equal(put.status, 200);
    const del = await call(server.url, "DELETE", "/api/system/settings/AGNTI_CONTEXT_WORDS", cookie);
    assert.equal(del.status, 200);
  } finally {
    console.log = original;
    if (server) await server.close();
    restoreEnv();
    t.done();
  }
  assert.equal(lines.length, 2);
  assert.match(lines[0], /AGNTI_CONTEXT_WORDS/);
  assert.match(lines[1], /AGNTI_CONTEXT_WORDS/);
  assert.equal(lines.join("\n").includes("1234"), false);
});

test("a chat setting changed in the app is used by the next chat request", async () => {
  const model = await fakeModel();
  const restoreEnv = withEnv({
    AGNTI_MODEL: "stand-in-model",
    AGNTI_MODEL_URL: model.url,
  });
  const t = tmp("chat-live");
  let server: Running | null = null;
  try {
    server = await startServer({ dataDir: t.data, port: 0, now: () => NOW });
    const cookie = await signIn(server.url, t.data);
    const put = await call(
      server.url,
      "PUT",
      "/api/system/settings/AGNTI_MODEL_MAX_TOKENS",
      cookie,
      { value: "321" },
    );
    assert.equal(put.status, 200);

    const response = await fetch(`${server.url}/api/chat`, {
      method: "POST",
      headers: { ...H, cookie },
      body: JSON.stringify({ question: "hello", conversationId: "chat-1" }),
    });
    assert.equal(response.status, 200);
    await response.text();
    assert.ok(model.seen.length >= 1);
    assert.equal(model.seen[0].max_tokens, 321);
  } finally {
    if (server) await server.close();
    await model.close();
    restoreEnv();
    t.done();
  }
});

test("PUT accepts only a text value and no unexpected fields", async () => {
  const restoreEnv = withEnv();
  const t = tmp("body");
  let server: Running | null = null;
  try {
    server = await startServer({ dataDir: t.data, port: 0, now: () => NOW });
    const cookie = await signIn(server.url, t.data);
    for (const body of [{}, { value: true }, { value: null }, { value: ["1200"] }, { value: "1200", extra: 1 }]) {
      const put = await call(
        server.url,
        "PUT",
        "/api/system/settings/AGNTI_CONTEXT_WORDS",
        cookie,
        body,
      );
      assert.equal(put.status, 400, JSON.stringify(body));
      assert.equal(typeof put.body.error, "string");
    }
    const settings = await getSettings(server.url, cookie);
    assert.equal(settings.AGNTI_CONTEXT_WORDS.value, null);
  } finally {
    if (server) await server.close();
    restoreEnv();
    t.done();
  }
});
