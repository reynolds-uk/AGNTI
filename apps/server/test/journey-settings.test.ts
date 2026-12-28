// The configurator journey through the server's routes on a temporary record:
// signed out sees nothing, every setting is listed without its hidden value,
// an editable one changes how the server behaves, a bad value changes nothing,
// a change survives a restart, DELETE returns the default, a file setting is
// refused, and the whole-record export carries no hidden value.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/index.ts";
import type { Running } from "../src/index.ts";
import { exportAll } from "../src/record/export-all.ts";
import { SETTINGS } from "../src/settings/registry.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
const NOW = "2026-12-25T09:00:00.000Z";

function tmp(label: string) {
  const root = mkdtempSync(join(tmpdir(), `agnti-journey-settings-${label}-`));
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

function hiddenEnv(): { extra: Record<string, string>; values: string[] } {
  const extra: Record<string, string> = {};
  const values: string[] = [];
  const hiddenSettings = SETTINGS.filter((setting) => setting.secret);
  assert.ok(hiddenSettings.length > 0);
  for (const [i, definition] of hiddenSettings.entries()) {
    const value = `hidden-${i}-` + "v".repeat(24);
    extra[definition.name] = value;
    values.push(value);
  }
  return { extra, values };
}

function filesUnder(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...filesUnder(full));
    else out.push(full);
  }
  return out;
}

test("signed out sees nothing: the system route and every setting change answer 401", async () => {
  const restoreEnv = withEnv();
  const t = tmp("signed-out");
  let server: Running | null = null;
  try {
    server = await startServer({ dataDir: t.data, port: 0, now: () => NOW });
    const read = await call(server.url, "GET", "/api/system", null);
    assert.equal(read.status, 401);
    assert.equal(typeof read.body.error, "string");
    assert.equal(Object.hasOwn(read.body, "settings"), false);

    const put = await call(
      server.url,
      "PUT",
      "/api/system/settings/AGNTI_CONTEXT_WORDS",
      null,
      { value: "900" },
    );
    assert.equal(put.status, 401);
    assert.equal(typeof put.body.error, "string");

    const del = await call(server.url, "DELETE", "/api/system/settings/AGNTI_CONTEXT_WORDS", null);
    assert.equal(del.status, 401);
    assert.equal(typeof del.body.error, "string");
  } finally {
    if (server) await server.close();
    restoreEnv();
    t.done();
  }
});

test("GET /api/system lists every setting and no hidden value appears anywhere in the reply", async () => {
  const { extra, values } = hiddenEnv();
  const restoreEnv = withEnv(extra);
  const t = tmp("system-list");
  let server: Running | null = null;
  try {
    server = await startServer({ dataDir: t.data, port: 0, now: () => NOW });
    const cookie = await signIn(server.url, t.data);
    const reply = await call(server.url, "GET", "/api/system", cookie);
    assert.equal(reply.status, 200);

    const listed = reply.body.settings as Array<Record<string, any>>;
    assert.equal(listed.length, SETTINGS.length);
    assert.deepEqual(
      listed.map((setting) => setting.name).sort(),
      SETTINGS.map((setting) => setting.name).sort(),
    );
    for (const definition of SETTINGS) {
      const found = listed.find((setting) => setting.name === definition.name);
      assert.ok(found, definition.name);
      if (definition.secret) {
        assert.equal(found.secret, true, definition.name);
        assert.equal(found.value, null, definition.name);
        assert.equal(found.isSet, true, definition.name);
      }
    }
    for (const value of values) {
      assert.equal(reply.text.includes(value), false, "a hidden value appeared in the raw reply");
    }
  } finally {
    if (server) await server.close();
    restoreEnv();
    t.done();
  }
});

test("changing an editable setting changes what the code using it does in the same run", async () => {
  const restoreEnv = withEnv();
  const t = tmp("takes-effect");
  let server: Running | null = null;
  try {
    server = await startServer({ dataDir: t.data, port: 0, now: () => NOW });
    const cookie = await signIn(server.url, t.data);

    const text = "lantern " + Array.from({ length: 160 }, (_, i) => `word${i}`).join(" ");
    const saved = await call(server.url, "POST", "/api/records", cookie, { kind: "note", text });
    assert.equal(saved.status, 201);

    const before = await call(server.url, "GET", "/api/context?q=lantern", cookie);
    assert.equal(before.status, 200);
    assert.equal(before.body.budget, 600);
    assert.equal(before.body.sources.length, 1);
    assert.equal(before.body.text.includes("lantern"), true);

    const put = await call(
      server.url,
      "PUT",
      "/api/system/settings/AGNTI_CONTEXT_WORDS",
      cookie,
      { value: "100" },
    );
    assert.equal(put.status, 200);
    assert.equal(put.body.value, "100");
    assert.equal(put.body.isSet, true);

    const after = await call(server.url, "GET", "/api/context?q=lantern", cookie);
    assert.equal(after.status, 200);
    assert.equal(after.body.budget, 100);
    assert.deepEqual(after.body.sources, []);
    assert.equal(after.body.text, "");
  } finally {
    if (server) await server.close();
    restoreEnv();
    t.done();
  }
});

test("a value out of range is refused in plain words and nothing changes", async () => {
  const restoreEnv = withEnv();
  const t = tmp("out-of-range");
  let server: Running | null = null;
  try {
    server = await startServer({ dataDir: t.data, port: 0, now: () => NOW });
    const cookie = await signIn(server.url, t.data);

    const first = await call(
      server.url,
      "PUT",
      "/api/system/settings/AGNTI_CONTEXT_WORDS",
      cookie,
      { value: "900" },
    );
    assert.equal(first.status, 200);

    for (const value of ["99", "3001"]) {
      const refused = await call(
        server.url,
        "PUT",
        "/api/system/settings/AGNTI_CONTEXT_WORDS",
        cookie,
        { value },
      );
      assert.equal(refused.status, 400, value);
      assert.equal(typeof refused.body.error, "string");
      assert.match(refused.body.error, /AGNTI_CONTEXT_WORDS/);
      assert.match(refused.body.error, /whole number/);
      assert.match(refused.body.error, /100/);
      assert.match(refused.body.error, /3000/);
    }

    const settings = await getSettings(server.url, cookie);
    assert.equal(settings.AGNTI_CONTEXT_WORDS.value, "900");
    assert.equal(settings.AGNTI_CONTEXT_WORDS.isSet, true);
    const rows = server.store.db
      .prepare("SELECT name, value FROM settings WHERE name = ?")
      .all("AGNTI_CONTEXT_WORDS") as Array<{ name: string; value: string }>;
    assert.deepEqual(rows.map((row) => ({ ...row })), [{ name: "AGNTI_CONTEXT_WORDS", value: "900" }]);

    const context = await call(server.url, "GET", "/api/context?q=lantern", cookie);
    assert.equal(context.status, 200);
    assert.equal(context.body.budget, 900);
  } finally {
    if (server) await server.close();
    restoreEnv();
    t.done();
  }
});

test("the notice settings can be changed in the app and bad values are refused", async () => {
  const restoreEnv = withEnv();
  const t = tmp("notices");
  let server: Running | null = null;
  try {
    server = await startServer({ dataDir: t.data, port: 0, now: () => NOW });
    const cookie = await signIn(server.url, t.data);

    for (const [name, value] of [
      ["AGNTI_NOTICE_JOB_FINISHED", "false"],
      ["AGNTI_NOTICE_APPROVAL", "false"],
      ["AGNTI_NOTICE_BRIEF", "false"],
      ["AGNTI_NOTICE_FACTORY", "false"],
      ["AGNTI_NOTICE_QUIET_HOURS", "20:00-08:00"],
    ] as const) {
      const put = await call(server.url, "PUT", `/api/system/settings/${name}`, cookie, { value });
      assert.equal(put.status, 200, name);
      assert.equal(put.body.name, name);
      assert.equal(put.body.value, value);
      assert.equal(put.body.editable, true);
      assert.equal(put.body.livesIn, "app");
    }

    for (const [name, value] of [
      ["AGNTI_NOTICE_APPROVAL", "yes"],
      ["AGNTI_NOTICE_QUIET_HOURS", "21:00-07:00"],
      ["AGNTI_NOTICE_BRIEF", ""],
    ] as const) {
      const refused = await call(server.url, "PUT", `/api/system/settings/${name}`, cookie, { value });
      assert.equal(refused.status, 400, name);
      assert.equal(typeof refused.body.error, "string", name);
    }

    const settings = await getSettings(server.url, cookie);
    assert.equal(settings.AGNTI_NOTICE_JOB_FINISHED.value, "false");
    assert.equal(settings.AGNTI_NOTICE_APPROVAL.value, "false");
    assert.equal(settings.AGNTI_NOTICE_BRIEF.value, "false");
    assert.equal(settings.AGNTI_NOTICE_FACTORY.value, "false");
    assert.equal(settings.AGNTI_NOTICE_QUIET_HOURS.value, "20:00-08:00");

    const del = await call(server.url, "DELETE", "/api/system/settings/AGNTI_NOTICE_QUIET_HOURS", cookie);
    assert.equal(del.status, 200);
    assert.equal(del.body.value, null);
    assert.equal(del.body.isSet, false);
    assert.equal(del.body.default, "none");
  } finally {
    if (server) await server.close();
    restoreEnv();
    t.done();
  }
});

test("a changed setting is still there after the server stops and starts on the same record", async () => {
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
      "/api/system/settings/AGNTI_CONTEXT_WORDS",
      cookie,
      { value: "900" },
    );
    assert.equal(put.status, 200);
    assert.equal((await getSettings(first.url, cookie)).AGNTI_CONTEXT_WORDS.value, "900");

    await first.close();
    first = null;

    second = await startServer({ dataDir: t.data, port: 0, now: () => NOW });
    const newCookie = await signIn(second.url, t.data);
    const settings = await getSettings(second.url, newCookie);
    assert.equal(settings.AGNTI_CONTEXT_WORDS.value, "900");
    assert.equal(settings.AGNTI_CONTEXT_WORDS.isSet, true);
    const context = await call(second.url, "GET", "/api/context?q=lantern", newCookie);
    assert.equal(context.status, 200);
    assert.equal(context.body.budget, 900);
  } finally {
    if (second) await second.close();
    if (first) await first.close();
    restoreEnv();
    t.done();
  }
});

test("DELETE puts a changed setting back to its default", async () => {
  const restoreEnv = withEnv();
  const t = tmp("delete-default");
  let server: Running | null = null;
  try {
    server = await startServer({ dataDir: t.data, port: 0, now: () => NOW });
    const cookie = await signIn(server.url, t.data);
    const put = await call(
      server.url,
      "PUT",
      "/api/system/settings/AGNTI_CONTEXT_WORDS",
      cookie,
      { value: "900" },
    );
    assert.equal(put.status, 200);
    const changed = await call(server.url, "GET", "/api/context?q=lantern", cookie);
    assert.equal(changed.body.budget, 900);

    const del = await call(server.url, "DELETE", "/api/system/settings/AGNTI_CONTEXT_WORDS", cookie);
    assert.equal(del.status, 200);
    assert.equal(del.body.name, "AGNTI_CONTEXT_WORDS");
    assert.equal(del.body.value, null);
    assert.equal(del.body.isSet, false);
    assert.equal(del.body.default, "600");

    const settings = await getSettings(server.url, cookie);
    assert.equal(settings.AGNTI_CONTEXT_WORDS.value, null);
    assert.equal(settings.AGNTI_CONTEXT_WORDS.isSet, false);
    assert.equal(settings.AGNTI_CONTEXT_WORDS.default, "600");

    const context = await call(server.url, "GET", "/api/context?q=lantern", cookie);
    assert.equal(context.status, 200);
    assert.equal(context.body.budget, 600);
    const rows = server.store.db
      .prepare("SELECT name FROM settings WHERE name = ?")
      .all("AGNTI_CONTEXT_WORDS") as Array<{ name: string }>;
    assert.deepEqual(rows.map((row) => ({ ...row })), []);
  } finally {
    if (server) await server.close();
    restoreEnv();
    t.done();
  }
});

test("a setting that lives in the configuration file is refused with 403", async () => {
  const restoreEnv = withEnv();
  const t = tmp("file-setting");
  let server: Running | null = null;
  try {
    server = await startServer({ dataDir: t.data, port: 0, now: () => NOW });
    const cookie = await signIn(server.url, t.data);
    const fileSettings = SETTINGS.filter((setting) => !setting.editable);
    assert.ok(fileSettings.some((setting) => setting.name === "AGNTI_HOST"));
    for (const definition of fileSettings) {
      assert.equal(definition.livesIn, "file", definition.name);
      const put = await call(
        server.url,
        "PUT",
        `/api/system/settings/${definition.name}`,
        cookie,
        { value: "1" },
      );
      assert.equal(put.status, 403, definition.name);
      assert.equal(typeof put.body.error, "string", definition.name);
      const del = await call(
        server.url,
        "DELETE",
        `/api/system/settings/${definition.name}`,
        cookie,
      );
      assert.equal(del.status, 403, definition.name);
      assert.equal(typeof del.body.error, "string", definition.name);
    }
    const rows = server.store.db.prepare("SELECT count(*) AS n FROM settings").get() as { n: number };
    assert.equal(Number(rows.n), 0);
    const settings = await getSettings(server.url, cookie);
    assert.equal(settings.AGNTI_HOST.isSet, false);
    assert.equal(settings.AGNTI_HOST.livesIn, "file");
    assert.equal(settings.AGNTI_HOST.editable, false);
  } finally {
    if (server) await server.close();
    restoreEnv();
    t.done();
  }
});

test("the whole-record export carries no hidden value", async () => {
  const { extra, values } = hiddenEnv();
  const restoreEnv = withEnv(extra);
  const t = tmp("export");
  let server: Running | null = null;
  try {
    server = await startServer({ dataDir: t.data, port: 0, now: () => NOW });
    const cookie = await signIn(server.url, t.data);
    const saved = await call(
      server.url,
      "POST",
      "/api/records",
      cookie,
      { kind: "note", text: "The export keeps this note and no hidden setting." },
    );
    assert.equal(saved.status, 201);

    const out = join(t.root, "export");
    const result = exportAll(server.store, out);
    assert.ok(result.files.includes("record.json"));
    assert.ok(result.files.includes("no-project.md"));
    const files = filesUnder(out);
    assert.equal(files.length, result.files.length);
    const whole = files.map((file) => readFileSync(file, "utf8")).join("\n");
    assert.equal(whole.includes("The export keeps this note"), true);
    for (const value of values) {
      assert.equal(whole.includes(value), false, "a hidden value appeared in the export");
    }
  } finally {
    if (server) await server.close();
    restoreEnv();
    t.done();
  }
});
