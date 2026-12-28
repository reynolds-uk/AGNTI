// T94-05: a second reader on the settings route. Bad names, bad values, bad
// bodies, another origin, no sign-in, two changes at once, hidden key files
// and the value the reply says is in force.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { startServer } from "../src/index.ts";
import type { Running } from "../src/index.ts";
import { SETTINGS } from "../src/settings/registry.ts";
import { clearReachabilityCache } from "../src/settings/status.ts";
import { clearModelListCache } from "../src/model/list.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
const NOW = "2026-12-24T09:00:00.000Z";

function tmp(label: string) {
  const root = mkdtempSync(join(tmpdir(), `agnti-settings-route-${label}-`));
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

const signInCode = (data: string) => readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();

async function signIn(url: string, data: string): Promise<string> {
  const response = await fetch(`${url}/api/session`, {
    method: "POST",
    headers: H,
    body: JSON.stringify({ code: signInCode(data) }),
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
  extra: { origin?: string; appHeader?: boolean } = {},
): Promise<Reply> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (extra.appHeader !== false) headers["X-AGNTI"] = "1";
  if (cookie) headers.cookie = cookie;
  if (extra.origin !== undefined) headers.Origin = extra.origin;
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

function rowsBy(db: DatabaseSync): Map<string, string> {
  const rows = db.prepare("SELECT name, value FROM settings ORDER BY name").all() as Array<{
    name: string;
    value: string;
  }>;
  return new Map(rows.map((row) => [row.name, row.value]));
}

async function closedUrl(): Promise<string> {
  const probe = createServer();
  await new Promise<void>((resolve) => probe.listen(0, "127.0.0.1", resolve));
  const address = probe.address();
  const port = typeof address === "object" && address ? address.port : 0;
  await new Promise<void>((resolve) => probe.close(() => resolve()));
  return `http://127.0.0.1:${port}`;
}

test("signed out cannot read the system report or change a setting", async () => {
  const restoreEnv = withEnv();
  const t = tmp("signed-out");
  let server: Running | null = null;
  try {
    server = await startServer({ dataDir: t.data, port: 0, now: () => NOW });
    const read = await call(server.url, "GET", "/api/system", null);
    assert.equal(read.status, 401);
    assert.equal(Object.hasOwn(read.body, "settings"), false);
    const put = await call(
      server.url,
      "PUT",
      "/api/system/settings/AGNTI_CONTEXT_WORDS",
      null,
      { value: "700" },
    );
    assert.equal(put.status, 401);
    assert.equal(typeof put.body.error, "string");
    const del = await call(server.url, "DELETE", "/api/system/settings/AGNTI_CONTEXT_WORDS", null);
    assert.equal(del.status, 401);
    assert.equal(typeof del.body.error, "string");
    assert.equal(rowsBy(server.store.db).size, 0);
  } finally {
    if (server) await server.close();
    restoreEnv();
    t.done();
  }
});

test("a signed-in change without the app header is refused and saves nothing", async () => {
  const restoreEnv = withEnv();
  const t = tmp("no-header");
  let server: Running | null = null;
  try {
    server = await startServer({ dataDir: t.data, port: 0, now: () => NOW });
    const cookie = await signIn(server.url, t.data);
    const put = await call(
      server.url,
      "PUT",
      "/api/system/settings/AGNTI_CONTEXT_WORDS",
      cookie,
      { value: "700" },
      { appHeader: false },
    );
    assert.equal(put.status, 403);
    assert.equal(typeof put.body.error, "string");
    const del = await call(
      server.url,
      "DELETE",
      "/api/system/settings/AGNTI_CONTEXT_WORDS",
      cookie,
      undefined,
      { appHeader: false },
    );
    assert.equal(del.status, 403);
    assert.equal(typeof del.body.error, "string");
    assert.equal(rowsBy(server.store.db).size, 0);
  } finally {
    if (server) await server.close();
    restoreEnv();
    t.done();
  }
});

test("a change from another origin is refused and saves nothing", async () => {
  const restoreEnv = withEnv();
  const t = tmp("origin");
  let server: Running | null = null;
  try {
    server = await startServer({ dataDir: t.data, port: 0, now: () => NOW });
    const cookie = await signIn(server.url, t.data);
    const host = new URL(server.url).host;
    const otherPort = new URL(`http://${host}`).port;
    const origins = [
      "https://elsewhere.example",
      "http://elsewhere.example",
      "null",
      `http://127.0.0.1:${Number(otherPort) + 1}`,
    ];
    for (const origin of origins) {
      const put = await call(
        server.url,
        "PUT",
        "/api/system/settings/AGNTI_CONTEXT_WORDS",
        cookie,
        { value: "700" },
        { origin },
      );
      assert.equal(put.status, 403, origin);
      assert.equal(typeof put.body.error, "string", origin);
      const del = await call(
        server.url,
        "DELETE",
        "/api/system/settings/AGNTI_CONTEXT_WORDS",
        cookie,
        undefined,
        { origin },
      );
      assert.equal(del.status, 403, origin);
      assert.equal(typeof del.body.error, "string", origin);
    }
    assert.equal(rowsBy(server.store.db).size, 0);
    const own = await call(
      server.url,
      "PUT",
      "/api/system/settings/AGNTI_CONTEXT_WORDS",
      cookie,
      { value: "700" },
      { origin: server.url },
    );
    assert.equal(own.status, 200);
  } finally {
    if (server) await server.close();
    restoreEnv();
    t.done();
  }
});

test("a file setting, a secret, an unknown name and the wrong case are refused", async () => {
  const restoreEnv = withEnv();
  const t = tmp("names");
  let server: Running | null = null;
  try {
    server = await startServer({ dataDir: t.data, port: 0, now: () => NOW });
    const cookie = await signIn(server.url, t.data);
    for (const name of ["AGNTI_HOST", "AGNTI_MODEL_KEY_PATH", "AGNTI_HELPER_TOKEN_PATH"]) {
      for (const method of ["PUT", "DELETE"]) {
        const reply = await call(
          server.url,
          method,
          `/api/system/settings/${name}`,
          cookie,
          method === "PUT" ? { value: "700" } : undefined,
        );
        assert.equal(reply.status, 403, `${method} ${name}`);
        assert.equal(typeof reply.body.error, "string", `${method} ${name}`);
      }
    }
    for (const name of ["AGNTI_NOPE", "AGNTI_HOST_EXTRA", "agnti_context_words", "Agnti_Context_Words"]) {
      for (const method of ["PUT", "DELETE"]) {
        const reply = await call(
          server.url,
          method,
          `/api/system/settings/${name}`,
          cookie,
          method === "PUT" ? { value: "700" } : undefined,
        );
        assert.equal(reply.status, 404, `${method} ${name}`);
        assert.equal(typeof reply.body.error, "string", `${method} ${name}`);
      }
    }
    assert.equal(rowsBy(server.store.db).size, 0);
    const listed = await getSettings(server.url, cookie);
    assert.equal(listed.AGNTI_HOST.value, null);
    assert.equal(listed.AGNTI_MODEL_KEY_PATH.value, null);
    assert.equal(listed.AGNTI_CONTEXT_WORDS.value, null);
  } finally {
    if (server) await server.close();
    restoreEnv();
    t.done();
  }
});

test("names that look like object built-ins are not settings and cannot pollute the prototype", async () => {
  const restoreEnv = withEnv();
  const t = tmp("builtins");
  let server: Running | null = null;
  try {
    server = await startServer({ dataDir: t.data, port: 0, now: () => NOW });
    const cookie = await signIn(server.url, t.data);
    for (const name of ["__proto__", "constructor", "prototype", "toString", "hasOwnProperty"]) {
      for (const method of ["PUT", "DELETE"]) {
        const reply = await call(
          server.url,
          method,
          `/api/system/settings/${name}`,
          cookie,
          method === "PUT" ? { value: "700" } : undefined,
        );
        assert.equal(reply.status, 404, `${method} ${name}`);
        assert.equal(typeof reply.body.error, "string", `${method} ${name}`);
      }
    }
    const valid = await call(
      server.url,
      "PUT",
      "/api/system/settings/AGNTI_CONTEXT_WORDS",
      cookie,
      { value: "700" },
    );
    assert.equal(valid.status, 200);
    const listed = await getSettings(server.url, cookie);
    assert.equal(listed.AGNTI_CONTEXT_WORDS.value, "700");
    assert.equal(Object.hasOwn(listed, "__proto__"), false);
    assert.equal(({} as Record<string, unknown>).polluted, undefined);
  } finally {
    if (server) await server.close();
    restoreEnv();
    t.done();
  }
});

test("a setting name with a null, newline or broken encoding is refused", async () => {
  const restoreEnv = withEnv();
  const t = tmp("odd-names");
  let server: Running | null = null;
  try {
    server = await startServer({ dataDir: t.data, port: 0, now: () => NOW });
    const cookie = await signIn(server.url, t.data);
    const paths = [
      encodeURIComponent("AGNTI_CONTEXT_WORDS\u0000"),
      encodeURIComponent("AGNTI_CONTEXT_WORDS\n"),
      "AGNTI_CONTEXT_WORDS%ZZ",
      "AGNTI_CONTEXT_WORDS%2Fextra",
    ];
    for (const path of paths) {
      for (const method of ["PUT", "DELETE"]) {
        const reply = await call(
          server.url,
          method,
          `/api/system/settings/${path}`,
          cookie,
          method === "PUT" ? { value: "700" } : undefined,
        );
        assert.equal(reply.status, 404, `${method} ${path}`);
        assert.equal(typeof reply.body.error, "string", `${method} ${path}`);
      }
    }
    assert.equal(rowsBy(server.store.db).size, 0);
  } finally {
    if (server) await server.close();
    restoreEnv();
    t.done();
  }
});

test("a body holds only one text value and no other settings or keys", async () => {
  const restoreEnv = withEnv();
  const t = tmp("bodies");
  let server: Running | null = null;
  try {
    server = await startServer({ dataDir: t.data, port: 0, now: () => NOW });
    const cookie = await signIn(server.url, t.data);
    const withProto = JSON.parse('{"value":"700","__proto__":{"polluted":true}}');
    const bodies: unknown[] = [
      {},
      { value: 700 },
      { value: true },
      { value: null },
      { value: ["700"] },
      { value: { value: "700" } },
      { value: "700", name: "AGNTI_CONTEXT_WORDS" },
      { value: "700", extra: 1 },
      { value: "700", AGNTI_MODEL_MAX_TOKENS: "321" },
      { AGNTI_CONTEXT_WORDS: "700", AGNTI_MODEL_MAX_TOKENS: "321" },
      ["700"],
      "700",
      withProto,
    ];
    for (const body of bodies) {
      const reply = await call(
        server.url,
        "PUT",
        "/api/system/settings/AGNTI_CONTEXT_WORDS",
        cookie,
        body,
      );
      assert.equal(reply.status, 400, JSON.stringify(body));
      assert.equal(typeof reply.body.error, "string", JSON.stringify(body));
    }
    assert.equal(rowsBy(server.store.db).size, 0);
    assert.equal(({} as Record<string, unknown>).polluted, undefined);
  } finally {
    if (server) await server.close();
    restoreEnv();
    t.done();
  }
});

test("a whole number is checked for range, fraction, notation, spaces, length and control characters", async () => {
  const restoreEnv = withEnv();
  const t = tmp("numbers");
  let server: Running | null = null;
  try {
    server = await startServer({ dataDir: t.data, port: 0, now: () => NOW });
    const cookie = await signIn(server.url, t.data);
    const numberSettings = SETTINGS.filter((s) => s.editable && s.type === "number");
    assert.ok(numberSettings.length >= 4);
    for (const definition of numberSettings) {
      for (const value of [String(definition.min! - 1), String(definition.max! + 1)]) {
        const reply = await call(
          server.url,
          "PUT",
          `/api/system/settings/${definition.name}`,
          cookie,
          { value },
        );
        assert.equal(reply.status, 400, `${definition.name} ${value}`);
        assert.match(reply.body.error, new RegExp(definition.name));
        assert.match(reply.body.error, /whole number/);
      }
    }

    const name = "AGNTI_CONTEXT_WORDS";
    for (const [value, expected] of [
      ["100", "100"],
      ["3000", "3000"],
      [" 900 ", "900"],
    ] as const) {
      const reply = await call(server.url, "PUT", `/api/system/settings/${name}`, cookie, { value });
      assert.equal(reply.status, 200, value);
      assert.equal(reply.body.value, expected, value);
    }
    const bad = [
      "99",
      "3001",
      "900.5",
      "900.0",
      "9 00",
      "1e2",
      "0x10",
      "0X10",
      "Infinity",
      "-Infinity",
      "NaN",
      "-1",
      "+900",
      "",
      "   ",
      "9".repeat(10_000),
      "900\u0007",
      "900\u0000",
      "9\u000000",
      "900\nAGNTI_HOST=1",
      "9\t00",
    ];
    for (const value of bad) {
      const reply = await call(server.url, "PUT", `/api/system/settings/${name}`, cookie, { value });
      assert.equal(reply.status, 400, JSON.stringify(value.slice(0, 24)));
      assert.equal(typeof reply.body.error, "string");
    }
    const rows = rowsBy(server.store.db);
    assert.equal(rows.get(name), "900");
    assert.equal(rows.size, 1);
  } finally {
    if (server) await server.close();
    restoreEnv();
    t.done();
  }
});

test("booleans and choices accept only their exact words", async () => {
  const restoreEnv = withEnv();
  const t = tmp("choices");
  let server: Running | null = null;
  try {
    server = await startServer({ dataDir: t.data, port: 0, now: () => NOW });
    const cookie = await signIn(server.url, t.data);
    const booleans = SETTINGS.filter((s) => s.editable && s.type === "boolean");
    assert.ok(booleans.length >= 4);
    for (const definition of booleans) {
      const path = `/api/system/settings/${definition.name}`;
      for (const value of ["true", "false", "1", "0"]) {
        const reply = await call(server.url, "PUT", path, cookie, { value });
        assert.equal(reply.status, 200, `${definition.name} ${value}`);
      }
      for (const value of ["TRUE", "False", "yes", "no", "2", "", "   ", "true\u0000", "true\ntrue", "t".repeat(10_000)]) {
        const reply = await call(server.url, "PUT", path, cookie, { value });
        assert.equal(reply.status, 400, `${definition.name} ${JSON.stringify(value.slice(0, 20))}`);
        assert.equal(typeof reply.body.error, "string");
      }
    }

    const quiet = "/api/system/settings/AGNTI_NOTICE_QUIET_HOURS";
    for (const [value, expected] of [
      ["none", "none"],
      ["22:00-07:00", "22:00-07:00"],
      ["20:00-08:00", "20:00-08:00"],
      [" none ", "none"],
    ] as const) {
      const reply = await call(server.url, "PUT", quiet, cookie, { value });
      assert.equal(reply.status, 200, value);
      assert.equal(reply.body.value, expected, value);
    }
    for (const value of ["NONE", "21:00-07:00", "7:00-22:00", "22:00-07:00\u0000", "", "x".repeat(10_000)]) {
      const reply = await call(server.url, "PUT", quiet, cookie, { value });
      assert.equal(reply.status, 400, JSON.stringify(value.slice(0, 20)));
      assert.equal(typeof reply.body.error, "string");
    }
    const listed = await getSettings(server.url, cookie);
    assert.equal(listed.AGNTI_NOTICE_QUIET_HOURS.value, "none");
    for (const definition of booleans) {
      assert.equal(listed[definition.name].value, "0", definition.name);
    }
  } finally {
    if (server) await server.close();
    restoreEnv();
    t.done();
  }
});

test("two changes at once keep both good values and leave a refused one out", async () => {
  const restoreEnv = withEnv();
  const t = tmp("concurrent");
  let server: Running | null = null;
  try {
    server = await startServer({ dataDir: t.data, port: 0, now: () => NOW });
    const cookie = await signIn(server.url, t.data);
    const [first, second] = await Promise.all([
      call(server.url, "PUT", "/api/system/settings/AGNTI_CONTEXT_WORDS", cookie, { value: "1200" }),
      call(server.url, "PUT", "/api/system/settings/AGNTI_MODEL_MAX_TOKENS", cookie, { value: "321" }),
    ]);
    assert.equal(first.status, 200);
    assert.equal(second.status, 200);

    const [bad, good] = await Promise.all([
      call(server.url, "PUT", "/api/system/settings/AGNTI_CONTEXT_WORDS", cookie, { value: "50" }),
      call(server.url, "PUT", "/api/system/settings/AGNTI_CONTEXT_WORDS", cookie, { value: "1300" }),
    ]);
    assert.equal(bad.status, 400);
    assert.equal(good.status, 200);

    const rows = rowsBy(server.store.db);
    assert.equal(rows.size, 2);
    assert.equal(rows.get("AGNTI_CONTEXT_WORDS"), "1300");
    assert.equal(rows.get("AGNTI_MODEL_MAX_TOKENS"), "321");
    const integrity = server.store.db.prepare("PRAGMA integrity_check").get() as Record<string, unknown>;
    assert.deepEqual(Object.values(integrity), ["ok"]);
    const listed = await getSettings(server.url, cookie);
    assert.equal(listed.AGNTI_CONTEXT_WORDS.value, "1300");
    assert.equal(listed.AGNTI_MODEL_MAX_TOKENS.value, "321");
  } finally {
    if (server) await server.close();
    restoreEnv();
    t.done();
  }
});

test("GET /api/system never shows a secret value or a key file's contents before or after a change", async () => {
  clearReachabilityCache();
  clearModelListCache();
  const keyText = "mk_" + "k".repeat(24);
  const helperText = "hk_" + "h".repeat(24);
  const t = tmp("key-files");
  let server: Running | null = null;
  let restoreEnv: (() => void) | null = null;
  try {
    const keyPath = join(t.root, "model-key");
    const tokenPath = join(t.root, "helper-token");
    writeFileSync(keyPath, `${keyText}\n`, { mode: 0o600 });
    chmodSync(keyPath, 0o600);
    writeFileSync(tokenPath, `${helperText}\n`, { mode: 0o600 });
    chmodSync(tokenPath, 0o600);
    const modelDead = await closedUrl();
    const helperDead = await closedUrl();

    restoreEnv = withEnv({
      AGNTI_MODEL: "stand-in",
      AGNTI_MODEL_URL: modelDead,
      AGNTI_MODEL_KEY_PATH: keyPath,
      AGNTI_HELPER_TOKEN_PATH: tokenPath,
    });
    server = await startServer({
      dataDir: t.data,
      port: 0,
      now: () => NOW,
      link: {
        baseUrl: helperDead,
        helperTokenPath: tokenPath,
        everyMs: 60_000,
        maxRunning: 1,
        adapter: { research: "research-adapter", build: "build-adapter" },
        adapterVersion: "1.0.0",
        models: ["model-a"],
        timeLimitSeconds: 600,
      },
    });
    const cookie = await signIn(server.url, t.data);

    const checkHidden = async () => {
      const reply = await call(server.url, "GET", "/api/system", cookie);
      assert.equal(reply.status, 200);
      for (const value of [keyText, helperText, keyPath, tokenPath]) {
        assert.equal(reply.text.includes(value), false, "a key value or its path appeared in GET /api/system");
      }
      for (const definition of SETTINGS.filter((s) => s.secret)) {
        const found = (reply.body.settings as Array<Record<string, any>>)
          .find((setting) => setting.name === definition.name);
        assert.ok(found, definition.name);
        assert.equal(found.secret, true, definition.name);
        assert.equal(found.value, null, definition.name);
      }
      const listed = Object.fromEntries(
        (reply.body.settings as Array<Record<string, any>>).map((setting) => [setting.name, setting]),
      );
      assert.equal(listed.AGNTI_MODEL_KEY_PATH.isSet, true);
      assert.equal(listed.AGNTI_HELPER_TOKEN_PATH.isSet, true);
    };

    await checkHidden();
    const put = await call(
      server.url,
      "PUT",
      "/api/system/settings/AGNTI_CONTEXT_WORDS",
      cookie,
      { value: "700" },
    );
    assert.equal(put.status, 200);
    await checkHidden();
    const del = await call(server.url, "DELETE", "/api/system/settings/AGNTI_CONTEXT_WORDS", cookie);
    assert.equal(del.status, 200);
    await checkHidden();
  } finally {
    if (server) await server.close();
    if (restoreEnv) restoreEnv();
    t.done();
  }
});

test("what GET /api/system says is in force is what the server uses", async () => {
  const restoreEnv = withEnv();
  const t = tmp("in-force");
  let server: Running | null = null;
  try {
    server = await startServer({ dataDir: t.data, port: 0, now: () => NOW });
    const cookie = await signIn(server.url, t.data);
    const put = await call(
      server.url,
      "PUT",
      "/api/system/settings/AGNTI_CONTEXT_WORDS",
      cookie,
      { value: "100" },
    );
    assert.equal(put.status, 200);
    const listed = await getSettings(server.url, cookie);
    assert.equal(listed.AGNTI_CONTEXT_WORDS.value, "100");
    assert.equal(listed.AGNTI_CONTEXT_WORDS.isSet, true);
    const changed = await call(server.url, "GET", "/api/context?q=cedar", cookie);
    assert.equal(changed.status, 200);
    assert.equal(changed.body.budget, 100);

    const del = await call(server.url, "DELETE", "/api/system/settings/AGNTI_CONTEXT_WORDS", cookie);
    assert.equal(del.status, 200);
    assert.equal(del.body.value, null);
    assert.equal(del.body.isSet, false);
    const reset = await call(server.url, "GET", "/api/context?q=cedar", cookie);
    assert.equal(reset.status, 200);
    assert.equal(reset.body.budget, 600);
  } finally {
    if (server) await server.close();
    restoreEnv();
    t.done();
  }
});
