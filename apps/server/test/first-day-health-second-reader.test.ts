// T91-10: a second reader on the two replies that say things about the machine:
// GET /api/first-day (signed in) and GET /api/health (open to anyone who can reach
// the server). Every test sets its own clock, folder and data and removes what it makes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { startServer } from "../src/index.ts";
import type { Running } from "../src/index.ts";
import { RecordStore } from "../src/record/record.ts";
import { firstDayFacts } from "../src/http/first-day.ts";
import { recordHealth } from "../src/record/health.ts";
import { MIGRATIONS, TABLES } from "../src/record/schema.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
const NOW = "2026-12-27T10:00:00.000Z";

type App = { server: Running; root: string; data: string };

async function withServer(run: (app: App) => Promise<void>): Promise<void> {
  const root = mkdtempSync(join(tmpdir(), "agnti-first-day-health-"));
  const data = join(root, "data");
  const server = await startServer({ dataDir: data, port: 0, now: () => NOW });
  try {
    await run({ server, root, data });
  } finally {
    await server.close();
    rmSync(root, { recursive: true, force: true });
  }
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

type Reply = { status: number; text: string; body: unknown };

async function reply(url: string, path: string, init: RequestInit = {}): Promise<Reply> {
  const response = await fetch(`${url}${path}`, init);
  const text = await response.text();
  let body: unknown = null;
  try {
    body = text === "" ? null : JSON.parse(text);
  } catch {
    body = null;
  }
  return { status: response.status, text, body };
}

function assertFixedHealth(body: unknown): asserts body is { ok: boolean; schema: number; record: string } {
  assert.ok(typeof body === "object" && body !== null && !Array.isArray(body));
  const value = body as Record<string, unknown>;
  assert.deepEqual(Object.keys(value).sort(), ["ok", "record", "schema"]);
  assert.equal(typeof value.ok, "boolean");
  assert.equal(typeof value.schema, "number");
  assert.ok(value.record === "ok" || value.record === "problem");
}

function fixedHealthFake(integrity: string):
  { prepare(sql: string): { get(): unknown; all(): unknown[] } } {
  return {
    prepare(sql: string) {
      if (sql === "PRAGMA user_version") {
        return { get: () => ({ user_version: MIGRATIONS.length }), all: () => [] };
      }
      if (sql.startsWith("SELECT count")) {
        return { get: () => ({ count: 0 }), all: () => [] };
      }
      if (sql.includes("integrity_check")) {
        return { get: () => ({}), all: () => [{ integrity_check: integrity }] };
      }
      if (sql.includes("foreign_key_check")) {
        return { get: () => ({}), all: () => [] };
      }
      if (sql.includes("sqlite_master")) {
        return { get: () => ({}), all: () => TABLES.map((name) => ({ name })) };
      }
      return { get: () => undefined, all: () => [] };
    },
  };
}

test("health with no sign-in on a sound record gives the fixed words and none of the record's details", async () => {
  await withServer(async ({ server, root, data }) => {
    const project = server.store.addProject("Hidden Project Marker", "work");
    const chat = server.store.addSource({ kind: "conversation", title: "Private Chat Marker", locator: "app" });
    server.store.save({
      kind: "note",
      text: "Hidden note marker about the gate.",
      origin: "said",
      sourceId: chat,
      projectId: project,
    });
    server.store.db.prepare(
      "INSERT INTO passkeys (credential_id, public_key_jwk, sign_count, name, created_at) VALUES (?, ?, 0, ?, ?)",
    ).run("made-up-credential", "{}", "Hidden Person Marker", NOW);
    const keyFile = join(root, "keys", "hidden-model-key.txt");
    const settingValue = "hidden-setting-marker-9f3c";
    server.store.db.prepare(
      "INSERT INTO settings (name, value, changed_at) VALUES (?, ?, ?)",
    ).run("AGNTI_DATA_DIR", data, NOW);
    server.store.db.prepare(
      "INSERT INTO settings (name, value, changed_at) VALUES (?, ?, ?)",
    ).run("AGNTI_MODEL_KEY_PATH", keyFile, NOW);
    server.store.db.prepare(
      "INSERT INTO settings (name, value, changed_at) VALUES (?, ?, ?)",
    ).run("AGNTI_RELEASE", settingValue, NOW);

    const found = await reply(server.url, "/api/health");
    assert.equal(found.status, 200);
    assertFixedHealth(found.body);
    assert.equal(found.body.ok, true);
    assert.equal(found.body.schema, MIGRATIONS.length);
    assert.equal(found.body.record, "ok");
    for (const hidden of [
      data,
      root,
      keyFile,
      settingValue,
      "Hidden Project Marker",
      "Private Chat Marker",
      "Hidden note marker",
      "Hidden Person Marker",
    ]) {
      assert.equal(found.text.includes(hidden), false, `health must not contain ${hidden}`);
    }
    assert.equal(found.text.includes("rows"), false);
    assert.equal(found.text.includes("count"), false);
  });
});

test("health reports a record with a problem as a fixed problem without its reason or path", async () => {
  await withServer(async ({ server, data }) => {
    server.store.db.prepare(
      "INSERT INTO settings (name, value, changed_at) VALUES (?, ?, ?)",
    ).run("AGNTI_DATA_DIR", data, NOW);
    const hidden = "hidden-reason-marker-5a2b";
    server.store.db.prepare(
      "INSERT INTO settings (name, value, changed_at) VALUES (?, ?, ?)",
    ).run("AGNTI_RELEASE", hidden, NOW);
    server.store.db.exec(`PRAGMA user_version = ${MIGRATIONS.length + 1}`);

    const found = await reply(server.url, "/api/health");
    assert.equal(found.status, 200);
    assertFixedHealth(found.body);
    assert.equal(found.body.record, "problem");
    for (const leak of [data, hidden, "version", "expected", "schema is"]) {
      assert.equal(found.text.includes(leak), false, `health must not contain ${leak}`);
    }
  });
});

test("health reports a missing table as the same fixed problem words", async () => {
  await withServer(async ({ server, data }) => {
    server.store.db.exec("DROP TABLE feedback");
    const found = await reply(server.url, "/api/health");
    assert.equal(found.status, 200);
    assertFixedHealth(found.body);
    assert.equal(found.body.record, "problem");
    for (const leak of [data, "feedback", "missing", "table"]) {
      assert.equal(found.text.includes(leak), false, `health must not contain ${leak}`);
    }
  });
});

// Flagged: the /api/health route in apps/server/src/http/server.ts calls schemaVersion and checkRecord with no error handling, so a locked record answers 500 instead of the fixed health reply.
test("health answers the fixed health reply when the record is locked", {
  skip: "Flagged: the /api/health route in apps/server/src/http/server.ts calls schemaVersion and checkRecord with no error handling, so a locked record answers 500 instead of the fixed health reply.",
}, async () => {
  await withServer(async ({ server, data }) => {
    server.store.db.exec("PRAGMA journal_mode = DELETE; PRAGMA busy_timeout = 0");
    const locked = new DatabaseSync(join(data, "record.sqlite"));
    locked.exec("PRAGMA busy_timeout = 0");
    locked.exec("BEGIN EXCLUSIVE");
    try {
      const found = await reply(server.url, "/api/health");
      assert.equal(found.status, 200);
      assertFixedHealth(found.body);
      assert.equal(found.body.record, "problem");
      for (const leak of [data, "locked", "busy", "sqlite"]) {
        assert.equal(found.text.includes(leak), false, `health must not contain ${leak}`);
      }
    } finally {
      try {
        locked.exec("ROLLBACK");
      } catch {
        // The transaction may already be gone.
      }
      locked.close();
    }
  });
});

test("health answers HEAD, POST and a query string without leaking the record", async () => {
  await withServer(async ({ server }) => {
    const hidden = "hidden-query-marker-4c7d";
    const plain = await reply(server.url, "/api/health");
    const query = await reply(server.url, `/api/health?probe=${hidden}`);
    assert.equal(query.status, 200);
    assert.deepEqual(query.body, plain.body);
    assert.equal(query.text.includes(hidden), false);

    const head = await reply(server.url, "/api/health", { method: "HEAD" });
    assert.ok(head.status === 200 || head.status === 401, `HEAD answered ${head.status}`);
    assert.equal(head.text, "");

    const post = await reply(server.url, "/api/health", {
      method: "POST",
      headers: H,
      body: JSON.stringify({ probe: hidden }),
    });
    assert.equal(post.status, 401);
    assert.deepEqual(post.body, { error: "sign in first" });
    assert.equal(post.text.includes(hidden), false);
    assert.equal(post.text.includes("schema"), false);
  });
});

test("a signed-in POST to the health address is not served as a health check and changes nothing", async () => {
  await withServer(async ({ server, data }) => {
    const cookie = await signIn(server.url, data);
    const found = await reply(server.url, "/api/health", {
      method: "POST",
      headers: { ...H, Origin: server.url, cookie },
      body: "{}",
    });
    assert.equal(found.status, 404);
    assert.equal(found.text.includes("\"schema\""), false);
    assert.equal(found.text.includes("\"record\""), false);
    const again = await reply(server.url, "/api/health");
    assert.equal(again.status, 200);
    assertFixedHealth(again.body);
    assert.equal(again.body.record, "ok");
  });
});

// Flagged: recordHealth in apps/server/src/record/health.ts copies checkRecord's raw problem text into its answer, so a path held in that text is echoed instead of fixed words.
test("recordHealth does not echo a path held in the record's problem text", {
  skip: "Flagged: recordHealth in apps/server/src/record/health.ts copies checkRecord's raw problem text into its answer, so a path held in that text is echoed instead of fixed words.",
}, () => {
  const hiddenPath = join(tmpdir(), "agnti-hidden-record-problem.sqlite");
  const fake = fixedHealthFake(`wrong # of entries in index at ${hiddenPath}`);
  const health = recordHealth(fake as unknown as DatabaseSync);
  assert.equal(health.ok, false);
  assert.ok(health.problems.length > 0);
  const body = JSON.stringify(health);
  assert.equal(body.includes(hiddenPath), false);
  assert.equal(body.includes("integrity check failed"), false);
  assert.equal(body.includes("wrong # of entries"), false);
});

test("recordHealth keeps the other table counts when one count check throws and hides its text", () => {
  const hiddenPath = join(tmpdir(), "agnti-hidden-count-error.sqlite");
  const fake = {
    prepare(sql: string) {
      if (sql === "PRAGMA user_version") {
        return { get: () => ({ user_version: MIGRATIONS.length }), all: () => [] };
      }
      if (sql.startsWith("SELECT count")) {
        if (sql.includes("\"feedback\"")) {
          throw new Error(`disk I/O error at ${hiddenPath}`);
        }
        return { get: () => ({ count: 2 }), all: () => [] };
      }
      if (sql.includes("integrity_check")) {
        return { get: () => ({}), all: () => [{ integrity_check: "ok" }] };
      }
      if (sql.includes("foreign_key_check")) {
        return { get: () => ({}), all: () => [] };
      }
      if (sql.includes("sqlite_master")) {
        return { get: () => ({}), all: () => TABLES.map((name) => ({ name })) };
      }
      return { get: () => undefined, all: () => [] };
    },
  } as unknown as DatabaseSync;

  const health = recordHealth(fake);
  assert.equal(health.schema, MIGRATIONS.length);
  assert.equal(health.ok, false);
  assert.equal(health.rows.feedback, 0);
  assert.equal(health.rows.projects, 2);
  assert.deepEqual(health.problems, ["the record could not be read"]);
  const body = JSON.stringify(health);
  assert.equal(body.includes(hiddenPath), false);
  assert.equal(body.includes("disk I/O error"), false);
});

test("first-day answers 401 with no sign-in, a made-up session cookie and a query string", async () => {
  await withServer(async ({ server }) => {
    const madeUp = "agnti_session=" + "a".repeat(32);
    const cases: Array<[string, string, HeadersInit | undefined]> = [
      ["no cookie", "/api/first-day", undefined],
      ["made-up cookie", "/api/first-day", { cookie: madeUp }],
      ["query string", "/api/first-day?step=note", undefined],
    ];
    for (const [label, path, headers] of cases) {
      const found = await reply(server.url, path, headers === undefined ? {} : { headers });
      assert.equal(found.status, 401, label);
      assert.deepEqual(found.body, { error: "sign in first" }, label);
      assert.equal(found.text.includes("hasAddedNotes"), false, label);
      assert.equal(found.text.includes("hasPasskey"), false, label);
    }
  });
});

test("first-day answers each fact as yes only while its step is done", async () => {
  await withServer(async ({ server, data }) => {
    const cookie = await signIn(server.url, data);
    const get = async () => {
      const found = await reply(server.url, "/api/first-day", { headers: { ...H, cookie } });
      assert.equal(found.status, 200);
      assert.deepEqual(Object.keys(found.body as Record<string, unknown>).sort(), ["hasAddedNotes", "hasPasskey"]);
      return found.body as { hasAddedNotes: boolean; hasPasskey: boolean };
    };

    assert.deepEqual(await get(), { hasAddedNotes: false, hasPasskey: false });

    server.store.db.prepare(
      "INSERT INTO passkeys (credential_id, public_key_jwk, sign_count, name, created_at) VALUES (?, ?, 0, ?, ?)",
    ).run("made-up-credential", "{}", "A made-up key", NOW);
    assert.deepEqual(await get(), { hasAddedNotes: false, hasPasskey: true });

    const kept = await reply(server.url, "/api/records", {
      method: "POST",
      headers: { ...H, Origin: server.url, cookie },
      body: JSON.stringify({ kind: "note", text: "Ring the joiner about the gate." }),
    });
    assert.equal(kept.status, 201);
    const id = Number(((kept.body as { item?: { id?: unknown } }).item ?? {}).id);
    assert.ok(Number.isSafeInteger(id) && id > 0);
    assert.deepEqual(await get(), { hasAddedNotes: true, hasPasskey: true });

    server.store.db.prepare("UPDATE passkeys SET retired_at = ? WHERE credential_id = ?")
      .run(NOW, "made-up-credential");
    assert.deepEqual(await get(), { hasAddedNotes: true, hasPasskey: false });

    assert.equal(server.store.retract(id, 3600), true);
    assert.deepEqual(await get(), { hasAddedNotes: false, hasPasskey: false });
  });
});

test("first-day keeps a setting's path and a key file's path out of its reply", async () => {
  await withServer(async ({ server, root, data }) => {
    const cookie = await signIn(server.url, data);
    const keyFile = join(root, "keys", "model-key.txt");
    const settingValue = "hidden-setting-path-marker-8d1e";
    for (const [name, value] of [
      ["AGNTI_DATA_DIR", data],
      ["AGNTI_MODEL_KEY_PATH", keyFile],
      ["AGNTI_RELEASE", settingValue],
    ]) {
      server.store.db.prepare(
        "INSERT INTO settings (name, value, changed_at) VALUES (?, ?, ?)",
      ).run(name, value, NOW);
    }

    const found = await reply(server.url, "/api/first-day", { headers: { ...H, cookie } });
    assert.equal(found.status, 200);
    const body = found.body as Record<string, unknown>;
    assert.deepEqual(Object.keys(body).sort(), ["hasAddedNotes", "hasPasskey"]);
    assert.equal(typeof body.hasAddedNotes, "boolean");
    assert.equal(typeof body.hasPasskey, "boolean");
    for (const hidden of [data, root, keyFile, settingValue, "AGNTI_DATA_DIR", "AGNTI_MODEL_KEY_PATH"]) {
      assert.equal(found.text.includes(hidden), false, `first-day must not contain ${hidden}`);
    }
  });
});

// Flagged: firstDayFacts in apps/server/src/http/first-day.ts checks only retracted_at and not superseded_by, so a replaced conversation note still counts as the person's current note.
test("first-day does not count a replaced conversation note after its replacement is taken back", {
  skip: "Flagged: firstDayFacts in apps/server/src/http/first-day.ts checks only retracted_at and not superseded_by, so a replaced conversation note still counts as the person's current note.",
}, () => {
  const store = new RecordStore({ path: ":memory:", now: () => NOW });
  try {
    const chat = store.addSource({ kind: "conversation", title: "Said in AGNTI", locator: "app" });
    const first = store.save({ kind: "note", text: "Ring the joiner.", origin: "said", sourceId: chat });
    const second = store.supersede(first.id, {
      kind: "note",
      text: "Ring the plumber.",
      origin: "said",
      sourceId: chat,
    });
    assert.equal(store.retract(second.id, 600), true);
    assert.deepEqual(firstDayFacts(store.db), { hasAddedNotes: false, hasPasskey: false });
  } finally {
    store.close();
  }
});

test("first-day still counts a conversation note replaced by a newer conversation note", () => {
  const store = new RecordStore({ path: ":memory:", now: () => NOW });
  try {
    const chat = store.addSource({ kind: "conversation", title: "Said in AGNTI", locator: "app" });
    const first = store.save({ kind: "note", text: "Ring the joiner.", origin: "said", sourceId: chat });
    store.supersede(first.id, {
      kind: "note",
      text: "Ring the plumber.",
      origin: "said",
      sourceId: chat,
    });
    assert.deepEqual(firstDayFacts(store.db), { hasAddedNotes: true, hasPasskey: false });
  } finally {
    store.close();
  }
});

// Flagged: firstDayFacts in apps/server/src/http/first-day.ts runs its two queries with no error handling of its own, so one check that throws hides the other and the route answers 500.
test("first-day answers the other fact when one check throws and does not pass on its text", {
  skip: "Flagged: firstDayFacts in apps/server/src/http/first-day.ts runs its two queries with no error handling of its own, so one check that throws hides the other and the route answers 500.",
}, () => {
  const hiddenPath = join(tmpdir(), "agnti-hidden-first-day.sqlite");
  const fake = {
    prepare(sql: string) {
      if (sql.includes("FROM passkeys")) {
        throw new Error(`no such table: passkeys at ${hiddenPath}`);
      }
      return { get: () => ({ found: 1 }) };
    },
  } as unknown as DatabaseSync;

  const facts = firstDayFacts(fake);
  assert.deepEqual(facts, { hasAddedNotes: true, hasPasskey: false });
  const body = JSON.stringify(facts);
  assert.equal(body.includes(hiddenPath), false);
  assert.equal(body.includes("no such table"), false);
});
