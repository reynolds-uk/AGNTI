// T87-05: a second reader on the settings kept in the record. Odd values stay
// one value, hidden settings never appear in a reply or export, hand-added rows
// are kept exactly, simultaneous changes stay whole, an unwritable record
// refuses cleanly, removing twice is safe, and the store helpers keep their
// promises.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { RecordStore, startServer } from "../src/index.ts";
import type { Running } from "../src/index.ts";
import { SETTINGS, settingByName, settingsFromEnv } from "../src/settings/registry.ts";
import {
  SettingsStore,
  activateSettingsDb,
  appSetting,
  checkSettingValue,
  choicesWithCurrent,
  deactivateSettingsDb,
  effectiveSetting,
  settingWithStore,
  settingsWithChoices,
  settingsWithStore,
  withChoices,
} from "../src/settings/store.ts";
import { exportAll } from "../src/record/export-all.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
const NOW = "2026-12-24T09:00:00.000Z";

function tmp(label: string) {
  const root = mkdtempSync(join(tmpdir(), `agnti-settings-reader-${label}-`));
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

function filesUnder(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...filesUnder(full));
    else out.push(full);
  }
  return out;
}

function rowsByName(db: DatabaseSync): Map<string, string> {
  const rows = db.prepare("SELECT name, value FROM settings ORDER BY name").all() as Array<{
    name: string;
    value: string;
  }>;
  return new Map(rows.map((row) => [row.name, row.value]));
}

test("stored values keep line breaks, hashes, equals signs and quotes as one value, and a null character is refused", () => {
  const t = tmp("odd-values");
  const file = join(t.root, "record.sqlite");
  let store: RecordStore | null = null;
  const odd = [
    { name: "AGNTI_CONTEXT_WORDS", value: "900\nAGNTI_HOST=0.0.0.0" },
    { name: "AGNTI_MODEL_MAX_TOKENS", value: "321 # not a comment" },
    { name: "AGNTI_MODEL_TIMEOUT_MS", value: "4500=1" },
    { name: "AGNTI_JOB_TIME_LIMIT_S", value: "900 \"quoted\" 'single' `back`" },
    { name: "AGNTI_NOTICE_QUIET_HOURS", value: "none trailing" },
  ];
  try {
    store = new RecordStore({ path: file, now: () => NOW });
    const settings = new SettingsStore(store.db, () => NOW);
    for (const item of odd) settings.set(item.name, item.value);
    // A null character reads back whole on one machine and cut short on another: refused on all.
    assert.throws(() => settings.set("AGNTI_NOTICE_QUIET_HOURS", "none\0trailing"), /null character/);
    assert.throws(() => settings.set("AGNTI_NOTICE\0", "none"), /null character/);
    assert.equal(settings.get("AGNTI_NOTICE_QUIET_HOURS"), "none trailing");

    assert.equal(settings.all().size, odd.length);
    assert.equal(settings.all().get("AGNTI_HOST"), undefined);
    assert.equal(rowsByName(store.db).size, odd.length);
    for (const item of odd) {
      assert.equal(settings.get(item.name), item.value);
      assert.equal(settings.all().get(item.name), item.value);
    }

    deactivateSettingsDb(store.db);
    store.close();
    store = null;

    store = new RecordStore({ path: file, now: () => NOW });
    const again = new SettingsStore(store.db, () => NOW);
    assert.equal(again.all().size, odd.length);
    for (const item of odd) assert.equal(again.get(item.name), item.value);
  } finally {
    if (store) {
      deactivateSettingsDb(store.db);
      store.close();
    }
    t.done();
  }
});

test("checkSettingValue refuses injection lines and control characters for every editable setting", () => {
  const editable = SETTINGS.filter((setting) => setting.editable);
  assert.ok(editable.length >= 9);
  for (const raw of editable) {
    const definition = raw.name === "AGNTI_MODEL"
      ? { ...raw, choices: ["stand-in"] }
      : raw;
    const base = definition.type === "number"
      ? String(definition.min)
      : definition.type === "boolean"
        ? "true"
        : (definition.choices?.[0] ?? "none");
    const bad = [
      `${base}\nAGNTI_HOST=0.0.0.0`,
      `${base}\r\nAGNTI_PORT=1`,
      `${base} # note`,
      `${base}=1`,
      `"${base}"`,
      `${base}\0`,
    ];
    for (const value of bad) {
      const checked = checkSettingValue(definition, value);
      assert.equal(checked.ok, false, `${definition.name} accepted ${JSON.stringify(value)}`);
    }
    const padded = ` ${base} `;
    const good = checkSettingValue(definition, padded);
    assert.equal(good.ok, true, definition.name);
    if (good.ok) {
      assert.equal(good.value, base, definition.name);
      assert.equal(/[\n\r\0]/.test(good.value), false, definition.name);
    }
  }
});

test("a secret value kept in the record never appears in any reply or export", async () => {
  const restoreEnv = withEnv();
  const t = tmp("secret-reply");
  let server: Running | null = null;
  const marker = ["zq", "7f3k9d2m4p8r", "w6x1c5v0b2n9"].join("");
  const hiddenName = SETTINGS.find((setting) => setting.secret)!.name;
  try {
    server = await startServer({ dataDir: t.data, port: 0, now: () => NOW });
    const cookie = await signIn(server.url, t.data);
    const settings = new SettingsStore(server.store.db, () => NOW);
    settings.set(hiddenName, marker);

    const system = await call(server.url, "GET", "/api/system", cookie);
    const diagnostics = await call(server.url, "GET", "/api/system/diagnostics", cookie);
    const put = await call(
      server.url,
      "PUT",
      `/api/system/settings/${hiddenName}`,
      cookie,
      { value: "1" },
    );
    const del = await call(server.url, "DELETE", `/api/system/settings/${hiddenName}`, cookie);
    assert.equal(system.status, 200);
    assert.equal(diagnostics.status, 200);
    assert.equal(put.status, 403);
    assert.equal(del.status, 403);

    for (const reply of [system, diagnostics, put, del]) {
      assert.equal(reply.text.includes(marker), false);
      for (let i = 0; i + 12 <= marker.length; i += 4) {
        assert.equal(reply.text.includes(marker.slice(i, i + 12)), false);
      }
    }
    const listed = (system.body.settings as Array<Record<string, any>>)
      .find((setting) => setting.name === hiddenName);
    assert.equal(listed.secret, true);
    assert.equal(listed.value, null);

    const out = join(t.root, "export");
    const result = exportAll(server.store, out);
    assert.ok(result.files.includes("settings.json"));
    const whole = filesUnder(out).map((file) => readFileSync(file, "utf8")).join("\n");
    assert.equal(whole.includes(marker), false);
    for (let i = 0; i + 12 <= marker.length; i += 4) {
      assert.equal(whole.includes(marker.slice(i, i + 12)), false);
    }
    const exported = JSON.parse(readFileSync(join(out, "settings.json"), "utf8"));
    assert.equal(exported.changed.some((row: any) => row.name === hiddenName), false);
  } finally {
    if (server) await server.close();
    restoreEnv();
    t.done();
  }
});

test("hand-added rows for file-only, secret and unknown names are kept exactly beside a screen change", async () => {
  const restoreEnv = withEnv();
  const t = tmp("hand-rows");
  let server: Running | null = null;
  const marker = ["hq", "8k2m4n6p9r1s", "t3v5w7x0y2z4"].join("");
  try {
    server = await startServer({ dataDir: t.data, port: 0, now: () => NOW });
    const seed = new SettingsStore(server.store.db, () => NOW);
    seed.set("AGNTI_HOST", "hand-edited # keep = exactly");
    seed.set("AGNTI_HELPER_TOKEN_PATH", marker);
    seed.set("AGNTI_MANUAL_ROW", "line\nAGNTI_HOST=changed");
    const cookie = await signIn(server.url, t.data);

    const put = await call(
      server.url,
      "PUT",
      "/api/system/settings/AGNTI_CONTEXT_WORDS",
      cookie,
      { value: "1200" },
    );
    assert.equal(put.status, 200);

    for (const name of ["AGNTI_HOST", "AGNTI_HELPER_TOKEN_PATH"]) {
      const refusedPut = await call(
        server.url,
        "PUT",
        `/api/system/settings/${name}`,
        cookie,
        { value: "999" },
      );
      assert.equal(refusedPut.status, 403, name);
      const refusedDel = await call(server.url, "DELETE", `/api/system/settings/${name}`, cookie);
      assert.equal(refusedDel.status, 403, name);
    }
    const unknownDel = await call(server.url, "DELETE", "/api/system/settings/AGNTI_MANUAL_ROW", cookie);
    assert.equal(unknownDel.status, 404);

    const rows = rowsByName(server.store.db);
    assert.equal(rows.size, 4);
    assert.equal(rows.get("AGNTI_HOST"), "hand-edited # keep = exactly");
    assert.equal(rows.get("AGNTI_HELPER_TOKEN_PATH"), marker);
    assert.equal(rows.get("AGNTI_MANUAL_ROW"), "line\nAGNTI_HOST=changed");
    assert.equal(rows.get("AGNTI_CONTEXT_WORDS"), "1200");

    const system = await call(server.url, "GET", "/api/system", cookie);
    assert.equal(system.text.includes(marker), false);
    assert.equal(
      (system.body.settings as Array<Record<string, any>>).some((setting) => setting.name === "AGNTI_MANUAL_ROW"),
      false,
    );
    const listed = await getSettings(server.url, cookie);
    assert.equal(listed.AGNTI_HOST.value, null);
    assert.equal(listed.AGNTI_HOST.isSet, false);
    assert.equal(listed.AGNTI_CONTEXT_WORDS.value, "1200");
  } finally {
    if (server) await server.close();
    restoreEnv();
    t.done();
  }
});

test("two changes made at the same moment are both kept whole or one refused", async () => {
  const restoreEnv = withEnv();
  const t = tmp("same-moment");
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

    const [three, four] = await Promise.all([
      call(server.url, "PUT", "/api/system/settings/AGNTI_CONTEXT_WORDS", cookie, { value: "1300" }),
      call(server.url, "PUT", "/api/system/settings/AGNTI_CONTEXT_WORDS", cookie, { value: "1400" }),
    ]);
    assert.equal(three.status, 200);
    assert.equal(four.status, 200);
    let rows = rowsByName(server.store.db);
    assert.equal(rows.size, 2);
    assert.equal(rows.get("AGNTI_MODEL_MAX_TOKENS"), "321");
    assert.ok(["1300", "1400"].includes(rows.get("AGNTI_CONTEXT_WORDS") ?? ""));

    const [good, bad] = await Promise.all([
      call(server.url, "PUT", "/api/system/settings/AGNTI_MODEL_TIMEOUT_MS", cookie, { value: "4500" }),
      call(server.url, "PUT", "/api/system/settings/AGNTI_MODEL_TIMEOUT_MS", cookie, { value: "50" }),
    ]);
    assert.equal(good.status, 200);
    assert.equal(bad.status, 400);
    rows = rowsByName(server.store.db);
    assert.equal(rows.get("AGNTI_MODEL_TIMEOUT_MS"), "4500");
    assert.equal(rows.size, 3);
    const integrity = server.store.db.prepare("PRAGMA integrity_check").get() as Record<string, unknown>;
    assert.deepEqual(Object.values(integrity), ["ok"]);
  } finally {
    if (server) await server.close();
    restoreEnv();
    t.done();
  }
});

test("a record that refuses a settings write answers without a half change and keeps serving", async () => {
  const restoreEnv = withEnv();
  const t = tmp("refused-write");
  let server: Running | null = null;
  try {
    server = await startServer({ dataDir: t.data, port: 0, now: () => NOW });
    const cookie = await signIn(server.url, t.data);
    const initial = await call(
      server.url,
      "PUT",
      "/api/system/settings/AGNTI_CONTEXT_WORDS",
      cookie,
      { value: "900" },
    );
    assert.equal(initial.status, 200);

    server.store.db.exec(`
      CREATE TRIGGER settings_refuse_insert BEFORE INSERT ON settings
      BEGIN SELECT RAISE(ABORT, 'settings are read only'); END;
      CREATE TRIGGER settings_refuse_update BEFORE UPDATE ON settings
      BEGIN SELECT RAISE(ABORT, 'settings are read only'); END;
    `);

    const originalError = console.error;
    const logged: string[] = [];
    console.error = (...parts: unknown[]) => {
      logged.push(parts.map((part) => String(part)).join(" "));
    };
    let update: Reply;
    let insert: Reply;
    try {
      update = await call(
        server.url,
        "PUT",
        "/api/system/settings/AGNTI_CONTEXT_WORDS",
        cookie,
        { value: "1200" },
      );
      insert = await call(
        server.url,
        "PUT",
        "/api/system/settings/AGNTI_MODEL_MAX_TOKENS",
        cookie,
        { value: "321" },
      );
    } finally {
      console.error = originalError;
    }
    assert.equal(update.status, 500);
    assert.equal(insert.status, 500);
    assert.equal(typeof update.body.error, "string");
    assert.equal(update.text.includes("1200"), false);
    assert.equal(insert.text.includes("321"), false);
    assert.ok(logged.length >= 1);

    const rows = rowsByName(server.store.db);
    assert.equal(rows.size, 1);
    assert.equal(rows.get("AGNTI_CONTEXT_WORDS"), "900");
    const settings = await getSettings(server.url, cookie);
    assert.equal(settings.AGNTI_CONTEXT_WORDS.value, "900");
    assert.equal(settings.AGNTI_MODEL_MAX_TOKENS.isSet, false);
  } finally {
    if (server) await server.close();
    restoreEnv();
    t.done();
  }
});

test("a record file that cannot be written refuses changes and still shows what was kept", () => {
  const t = tmp("read-only");
  const file = join(t.root, "record.sqlite");
  let store: RecordStore | null = null;
  let db: DatabaseSync | null = null;
  try {
    store = new RecordStore({ path: file, now: () => NOW });
    new SettingsStore(store.db, () => NOW).set("AGNTI_CONTEXT_WORDS", "900");
    deactivateSettingsDb(store.db);
    store.close();
    store = null;

    db = new DatabaseSync(file, { readOnly: true });
    const settings = new SettingsStore(db, () => NOW);
    assert.equal(settings.get("AGNTI_CONTEXT_WORDS"), "900");
    assert.throws(() => settings.set("AGNTI_CONTEXT_WORDS", "1200"));
    assert.throws(() => settings.set("AGNTI_MODEL_MAX_TOKENS", "321"));
    assert.throws(() => settings.delete("AGNTI_CONTEXT_WORDS"));
    assert.equal(settings.get("AGNTI_CONTEXT_WORDS"), "900");
    assert.equal(settings.all().size, 1);
  } finally {
    if (db) {
      deactivateSettingsDb(db);
      db.close();
    }
    if (store) {
      deactivateSettingsDb(store.db);
      store.close();
    }
    t.done();
  }
});

test("removing a setting twice from the screen is safe and leaves the default", async () => {
  const restoreEnv = withEnv();
  const t = tmp("remove-twice");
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

    for (let attempt = 0; attempt < 2; attempt++) {
      const del = await call(server.url, "DELETE", "/api/system/settings/AGNTI_CONTEXT_WORDS", cookie);
      assert.equal(del.status, 200);
      assert.equal(del.body.name, "AGNTI_CONTEXT_WORDS");
      assert.equal(del.body.value, null);
      assert.equal(del.body.isSet, false);
      assert.equal(del.body.default, "600");
    }
    assert.equal(rowsByName(server.store.db).size, 0);

    for (let attempt = 0; attempt < 2; attempt++) {
      const del = await call(server.url, "DELETE", "/api/system/settings/AGNTI_MODEL_MAX_TOKENS", cookie);
      assert.equal(del.status, 200);
      assert.equal(del.body.name, "AGNTI_MODEL_MAX_TOKENS");
      assert.equal(del.body.value, null);
      assert.equal(del.body.isSet, false);
      assert.equal(del.body.default, "800");
    }
    const listed = await getSettings(server.url, cookie);
    assert.equal(listed.AGNTI_CONTEXT_WORDS.value, null);
    assert.equal(listed.AGNTI_CONTEXT_WORDS.isSet, false);
  } finally {
    if (server) await server.close();
    restoreEnv();
    t.done();
  }
});

test("an unknown setting name is never read from the record and falls back as given", () => {
  const t = tmp("unknown-row");
  let store: RecordStore | null = null;
  try {
    store = new RecordStore({ path: join(t.root, "record.sqlite"), now: () => NOW });
    const settings = new SettingsStore(store.db, () => NOW);
    settings.set("AGNTI_NOT_IN_REGISTRY", "row\nvalue");
    assert.equal(appSetting("AGNTI_NOT_IN_REGISTRY", store.db), "row\nvalue");
    assert.equal(
      effectiveSetting("AGNTI_NOT_IN_REGISTRY", store.db, { AGNTI_NOT_IN_REGISTRY: "from env" }),
      null,
    );
    assert.equal(effectiveSetting("AGNTI_NOT_IN_REGISTRY", store.db, {}, "fallback"), "fallback");
    assert.equal(effectiveSetting("AGNTI_NOT_IN_REGISTRY", store.db, {}, null), null);
    assert.equal(settingByName("AGNTI_NOT_IN_REGISTRY"), undefined);

    const listed = settingsWithStore(settings, {});
    assert.equal(listed.length, SETTINGS.length);
    assert.equal(listed.some((setting) => setting.name === "AGNTI_NOT_IN_REGISTRY"), false);
    assert.equal(settingWithStore("AGNTI_NOT_IN_REGISTRY", settings, {}), null);
  } finally {
    if (store) {
      deactivateSettingsDb(store.db);
      store.close();
    }
    t.done();
  }
});

test("effectiveSetting reads only own environment strings and survives a broken environment", () => {
  const t = tmp("env-edges");
  let store: RecordStore | null = null;
  try {
    store = new RecordStore({ path: join(t.root, "record.sqlite"), now: () => NOW });
    const settings = new SettingsStore(store.db, () => NOW);
    settings.set("AGNTI_CONTEXT_WORDS", "900");

    const inherited = Object.create({ AGNTI_CONTEXT_WORDS: "1500" }) as Record<string, string | undefined>;
    inherited.AGNTI_MODEL_MAX_TOKENS = "321";
    const throwing = Object.defineProperty({}, "AGNTI_CONTEXT_WORDS", {
      enumerable: true,
      get() {
        throw new Error("no");
      },
    }) as Record<string, string | undefined>;

    assert.equal(effectiveSetting("AGNTI_CONTEXT_WORDS", null, inherited), "600");
    assert.equal(effectiveSetting("AGNTI_CONTEXT_WORDS", null, { AGNTI_CONTEXT_WORDS: undefined }), "600");
    assert.equal(effectiveSetting("AGNTI_CONTEXT_WORDS", null, { AGNTI_CONTEXT_WORDS: "" }), "");
    assert.equal(effectiveSetting("AGNTI_CONTEXT_WORDS", null, throwing), "600");
    assert.equal(effectiveSetting("AGNTI_CONTEXT_WORDS", null, null), "600");
    assert.equal(effectiveSetting("AGNTI_CONTEXT_WORDS", null, undefined), "600");
    assert.equal(effectiveSetting("AGNTI_CONTEXT_WORDS", null, {}, null), null);
    assert.equal(effectiveSetting("AGNTI_CONTEXT_WORDS", null, {}, "42"), "42");
    assert.equal(effectiveSetting("AGNTI_MODEL_MAX_TOKENS", null, inherited), "321");
    assert.equal(
      effectiveSetting("AGNTI_CONTEXT_WORDS", undefined, { AGNTI_CONTEXT_WORDS: "1500" }),
      "900",
    );
  } finally {
    if (store) {
      deactivateSettingsDb(store.db);
      store.close();
    }
    t.done();
  }
});

test("settingsWithStore shows only kept editable values and hides stored secret and file-only rows", () => {
  const envMarker = ["kv", "3m6p9r2s5t8v", "w1x4y7z0a3b6"].join("");
  const rowMarker = ["jr", "2n4q6s8t0v2x", "y4z6a8b0c2d4"].join("");
  const env = { AGNTI_HELPER_TOKEN_PATH: envMarker };
  const kept = new Map<string, string>([
    ["AGNTI_CONTEXT_WORDS", "900"],
    ["AGNTI_HOST", "stored-host"],
    ["AGNTI_HELPER_TOKEN_PATH", rowMarker],
    ["AGNTI_NOT_IN_REGISTRY", "x"],
  ]);
  const store = { all: () => kept };
  const listed = settingsWithStore(store, env);
  assert.equal(listed.length, SETTINGS.length);

  const words = listed.find((setting) => setting.name === "AGNTI_CONTEXT_WORDS")!;
  assert.equal(words.value, "900");
  assert.equal(words.isSet, true);
  const host = listed.find((setting) => setting.name === "AGNTI_HOST")!;
  assert.equal(host.value, null);
  assert.equal(host.isSet, false);
  const hidden = listed.find((setting) => setting.name === "AGNTI_HELPER_TOKEN_PATH")!;
  assert.equal(hidden.secret, true);
  assert.equal(hidden.value, null);
  assert.equal(hidden.isSet, true);

  const whole = JSON.stringify(listed);
  assert.equal(whole.includes(envMarker), false);
  assert.equal(whole.includes(rowMarker), false);
  assert.equal(whole.includes("stored-host"), false);

  const rowOnly = settingsWithStore(
    { all: () => new Map([["AGNTI_HELPER_TOKEN_PATH", rowMarker]]) },
    {},
  );
  const storedHidden = rowOnly.find((setting) => setting.name === "AGNTI_HELPER_TOKEN_PATH")!;
  assert.equal(storedHidden.value, null);
  assert.equal(storedHidden.isSet, false);

  const broken = settingsWithStore(
    {
      all: () => {
        throw new Error("unreadable");
      },
    },
    env,
  );
  assert.equal(broken.length, SETTINGS.length);
  const base = settingsFromEnv(env);
  assert.deepEqual(settingsWithStore(null, env), base);
  assert.deepEqual(settingsWithStore(undefined, env), base);
});

test("choicesWithCurrent and withChoices keep the listed order and add the current value once", () => {
  const listed = ["b", "a", "b", "", "a"];
  assert.deepEqual(choicesWithCurrent(listed, "c"), ["b", "a", "c"]);
  assert.deepEqual(listed, ["b", "a", "b", "", "a"]);
  assert.deepEqual(choicesWithCurrent(listed, "a"), ["b", "a"]);
  assert.deepEqual(choicesWithCurrent(listed, null), ["b", "a"]);
  assert.deepEqual(choicesWithCurrent([], "only"), ["only"]);
  assert.deepEqual(choicesWithCurrent([], ""), []);

  const quietName = "AGNTI_NOTICE_QUIET_HOURS";
  const current = settingsFromEnv({ [quietName]: "custom" })
    .find((setting) => setting.name === quietName)!;
  const withListed = withChoices(current, ["none", "custom", "extra"]);
  assert.deepEqual(withListed?.choices, ["none", "custom", "extra"]);
  assert.equal(withListed?.value, "custom");
  assert.equal(withChoices(null, ["a"]), null);
  assert.equal(withChoices(current, null), current);
  assert.equal(withChoices(current, undefined), current);

  const number = settingsFromEnv({ AGNTI_CONTEXT_WORDS: "900" })
    .find((setting) => setting.name === "AGNTI_CONTEXT_WORDS")!;
  assert.equal(withChoices(number, ["1", "2"]), number);

  const all = settingsWithChoices(
    [current, number],
    new Map<string, readonly string[]>([
      [quietName, ["none", "extra"]],
      ["AGNTI_CONTEXT_WORDS", ["1"]],
    ]),
  );
  const updated = all.find((setting) => setting.name === quietName)!;
  assert.deepEqual(updated.choices, ["none", "extra", "custom"]);
  const untouched = all.find((setting) => setting.name === "AGNTI_CONTEXT_WORDS")!;
  assert.equal(untouched.choices, null);
});

test("activateSettingsDb makes the latest record the one readers use and deactivate removes it", () => {
  const t = tmp("active");
  let one: RecordStore | null = null;
  let two: RecordStore | null = null;
  try {
    one = new RecordStore({ path: join(t.root, "one.sqlite"), now: () => NOW });
    two = new RecordStore({ path: join(t.root, "two.sqlite"), now: () => NOW });
    const first = new SettingsStore(one.db, () => NOW);
    const second = new SettingsStore(two.db, () => NOW);
    first.set("AGNTI_CONTEXT_WORDS", "111");
    second.set("AGNTI_CONTEXT_WORDS", "222");

    assert.equal(effectiveSetting("AGNTI_CONTEXT_WORDS", undefined, {}), "222");
    assert.equal(appSetting("AGNTI_CONTEXT_WORDS"), "222");
    activateSettingsDb(one.db);
    assert.equal(effectiveSetting("AGNTI_CONTEXT_WORDS", undefined, {}), "111");
    deactivateSettingsDb(one.db);
    assert.equal(effectiveSetting("AGNTI_CONTEXT_WORDS", undefined, {}), "222");
    deactivateSettingsDb(two.db);
    assert.equal(effectiveSetting("AGNTI_CONTEXT_WORDS", undefined, {}), "600");
    assert.equal(appSetting("AGNTI_CONTEXT_WORDS"), null);
    deactivateSettingsDb(two.db);
  } finally {
    if (one) {
      deactivateSettingsDb(one.db);
      one.close();
    }
    if (two) {
      deactivateSettingsDb(two.db);
      two.close();
    }
    t.done();
  }
});
