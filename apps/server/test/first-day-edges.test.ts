// T83-06: the edges of the two first-day facts. Each case sets its own clock,
// folder and data, and leaves nothing behind.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RecordStore } from "../src/record/record.ts";
import { firstDayFacts } from "../src/http/first-day.ts";
import { importPack } from "../src/packs/import.ts";
import { startServer } from "../src/index.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
const NOW = "2026-12-27T07:00:00.000Z";

function memoryStore(): RecordStore {
  return new RecordStore({ path: ":memory:", now: () => NOW });
}

function addPasskey(store: RecordStore, id: string, retiredAt: string | null = null): void {
  store.db.prepare(
    `INSERT INTO passkeys (credential_id, public_key_jwk, sign_count, name, created_at, retired_at)
     VALUES (?, ?, 0, ?, ?, ?)`,
  ).run(id, "{}", "A made-up key", NOW, retiredAt);
}

function conversationNote(store: RecordStore, text: string, confidential = false) {
  const sourceId = store.addSource({ kind: "conversation", title: "Said in AGNTI", locator: "app" });
  return store.save({
    kind: "note",
    text,
    origin: "said",
    sourceId,
    confidential,
  });
}

async function start() {
  const root = mkdtempSync(join(tmpdir(), "agnti-first-day-edges-"));
  const data = join(root, "data");
  const server = await startServer({ dataDir: data, port: 0, now: () => NOW });
  return { root, data, server };
}

async function signIn(url: string, data: string): Promise<string> {
  const code = readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();
  const session = await fetch(`${url}/api/session`, {
    method: "POST",
    headers: H,
    body: JSON.stringify({ code }),
  });
  assert.equal(session.status, 200);
  await session.text();
  return (session.headers.get("set-cookie") ?? "").split(";")[0];
}

test("an empty record has no added notes and no passkey", () => {
  const store = memoryStore();
  try {
    assert.deepEqual(firstDayFacts(store.db), { hasAddedNotes: false, hasBroughtNotes: false, hasSample: false, hasPasskey: false });
  } finally {
    store.close();
  }
});

test("the route on a fresh record answers both facts as no", async (t) => {
  const { root, data, server } = await start();
  t.after(async () => {
    await server.close();
    rmSync(root, { recursive: true, force: true });
  });
  const cookie = await signIn(server.url, data);
  const response = await fetch(`${server.url}/api/first-day`, { headers: { ...H, cookie } });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { hasAddedNotes: false, hasBroughtNotes: false, hasSample: false, hasPasskey: false });
});

test("keeping one note turns only the note fact to yes", () => {
  const store = memoryStore();
  try {
    conversationNote(store, "Ring the joiner about the gate.");
    assert.deepEqual(firstDayFacts(store.db), { hasAddedNotes: true, hasBroughtNotes: false, hasSample: false, hasPasskey: false });
  } finally {
    store.close();
  }
});

test("setting up one passkey turns only the passkey fact to yes", () => {
  const store = memoryStore();
  try {
    addPasskey(store, "test-credential-one");
    assert.deepEqual(firstDayFacts(store.db), { hasAddedNotes: false, hasBroughtNotes: false, hasSample: false, hasPasskey: true });
  } finally {
    store.close();
  }
});

test("a retired passkey alone does not count as a passkey set up", () => {
  const store = memoryStore();
  try {
    addPasskey(store, "test-credential-retired", "2026-12-27T08:00:00.000Z");
    assert.deepEqual(firstDayFacts(store.db), { hasAddedNotes: false, hasBroughtNotes: false, hasSample: false, hasPasskey: false });
  } finally {
    store.close();
  }
});

test("a note kept and then taken back no longer counts", () => {
  const store = memoryStore();
  try {
    const note = conversationNote(store, "Send the drawings on Monday.");
    assert.equal(firstDayFacts(store.db).hasAddedNotes, true);
    assert.equal(store.retract(note.id, 600), true);
    assert.deepEqual(firstDayFacts(store.db), { hasAddedNotes: false, hasBroughtNotes: false, hasSample: false, hasPasskey: false });
  } finally {
    store.close();
  }
});

test("taking back one of two notes leaves the note fact yes", () => {
  const store = memoryStore();
  try {
    const first = conversationNote(store, "The gate is green.");
    conversationNote(store, "The bench is oak.");
    assert.equal(store.retract(first.id, 600), true);
    assert.deepEqual(firstDayFacts(store.db), { hasAddedNotes: true, hasBroughtNotes: false, hasSample: false, hasPasskey: false });
  } finally {
    store.close();
  }
});

test("a note from a file counts as brought in, and not as one the person kept", () => {
  const store = memoryStore();
  try {
    const file = store.addSource({ kind: "file", title: "Sample notes", locator: "sample/notes.md" });
    store.save({ kind: "note", text: "The sample says the gate is green.", origin: "said", sourceId: file });
    assert.deepEqual(firstDayFacts(store.db), { hasAddedNotes: false, hasBroughtNotes: true, hasSample: false, hasPasskey: false });
  } finally {
    store.close();
  }
});

test("a note loaded from a pack does not count as the person's own note", () => {
  const store = memoryStore();
  try {
    const result = importPack(store, {
      name: "Sample pack",
      project: "Garden studio",
      life: "work",
      confidential: false,
      files: [{
        path: "notes.md",
        fingerprint: "sample-fingerprint",
        items: [{ line: 1, kind: "note", text: "The pack says the gate is green." }],
      }],
    });
    assert.equal(result.items, 1);
    assert.deepEqual(firstDayFacts(store.db), { hasAddedNotes: false, hasBroughtNotes: false, hasSample: false, hasPasskey: false });
  } finally {
    store.close();
  }
});

test("a confidential note counts as a note kept and nothing of it is in the reply", async (t) => {
  const { root, data, server } = await start();
  t.after(async () => {
    await server.close();
    rmSync(root, { recursive: true, force: true });
  });
  const cookie = await signIn(server.url, data);
  const marker = "ZQXCONFIDENTIAL";
  const number = 987654;
  const kept = await fetch(`${server.url}/api/records`, {
    method: "POST",
    headers: { ...H, cookie },
    body: JSON.stringify({ kind: "note", text: `The gate code is ${marker} and the count is ${number}.`, confidential: true }),
  });
  assert.equal(kept.status, 201);
  await kept.text();

  const response = await fetch(`${server.url}/api/first-day`, { headers: { ...H, cookie } });
  assert.equal(response.status, 200);
  const raw = await response.text();
  const reply = JSON.parse(raw) as Record<string, unknown>;
  assert.deepEqual(Object.keys(reply).sort(), ["hasAddedNotes", "hasBroughtNotes", "hasPasskey", "hasSample"]);
  for (const value of Object.values(reply)) assert.equal(typeof value, "boolean");
  assert.deepEqual(reply, { hasAddedNotes: true, hasBroughtNotes: false, hasSample: false, hasPasskey: false });
  assert.equal(raw.includes(marker), false);
  assert.equal(raw.includes(String(number)), false);
});

test("no sign-in answers 401 to every method on the first-day address", async (t) => {
  const { root, server } = await start();
  t.after(async () => {
    await server.close();
    rmSync(root, { recursive: true, force: true });
  });
  for (const method of ["GET", "POST", "PUT", "DELETE"]) {
    const response = await fetch(`${server.url}/api/first-day`, {
      method,
      headers: H,
      body: method === "GET" ? undefined : "{}",
    });
    assert.equal(response.status, 401, `${method} without sign-in`);
    await response.text();
  }
});

test("signed-in POST, PUT and DELETE to the first-day address are not served", async (t) => {
  const { root, data, server } = await start();
  t.after(async () => {
    await server.close();
    rmSync(root, { recursive: true, force: true });
  });
  const cookie = await signIn(server.url, data);
  for (const method of ["POST", "PUT", "DELETE"]) {
    const response = await fetch(`${server.url}/api/first-day`, {
      method,
      headers: { ...H, cookie },
      body: "{}",
    });
    assert.equal(response.status, 404, `${method} with sign-in`);
    await response.text();
  }
});

test("a note and a passkey together give both facts yes", () => {
  const store = memoryStore();
  try {
    conversationNote(store, "Remember the timber order.");
    addPasskey(store, "test-credential-two");
    assert.deepEqual(firstDayFacts(store.db), { hasAddedNotes: true, hasBroughtNotes: false, hasSample: false, hasPasskey: true });
  } finally {
    store.close();
  }
});
