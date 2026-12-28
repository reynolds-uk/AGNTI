// T74-01: the two first-day facts. A yes or no each, and nothing more.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RecordStore } from "../src/record/record.ts";
import { firstDayFacts } from "../src/http/first-day.ts";
import { bringInNotes } from "../src/packs/bring-in.ts";
import { loadSample, takeOutSample } from "../src/packs/sample.ts";
import { startServer } from "../src/index.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };

test("a new record has no note of the person's own and no passkey", () => {
  const store = new RecordStore({ path: ":memory:", now: () => "2026-12-27T07:00:00.000Z" });
  assert.deepEqual(firstDayFacts(store.db), { hasAddedNotes: false, hasBroughtNotes: false, hasSample: false, hasPasskey: false });
});

test("an imported item is not the person's own note; one kept in a conversation is, until it is taken back", () => {
  const store = new RecordStore({ path: ":memory:", now: () => "2026-12-27T07:00:00.000Z" });
  const file = store.addSource({ kind: "file", title: "Sample notes", locator: "sample/notes.md" });
  store.save({ kind: "fact", text: "The sample says the gate is green.", origin: "said", sourceId: file });
  assert.equal(firstDayFacts(store.db).hasAddedNotes, false);

  const chat = store.addSource({ kind: "conversation", title: "Said in AGNTI", locator: "said" });
  const mine = store.save({ kind: "note", text: "Ring the joiner.", origin: "said", sourceId: chat });
  assert.equal(firstDayFacts(store.db).hasAddedNotes, true);
  assert.equal(store.retract(mine.id, 600), true);
  assert.equal(firstDayFacts(store.db).hasAddedNotes, false);
});

test("a passkey that is set up counts, and a retired one does not", () => {
  const store = new RecordStore({ path: ":memory:", now: () => "2026-12-27T07:00:00.000Z" });
  store.db.prepare(
    "INSERT INTO passkeys (credential_id, public_key_jwk, sign_count, name, created_at) VALUES (?, ?, 0, ?, ?)",
  ).run("made-up-credential", "{}", "A made-up key", "2026-12-27T07:00:00.000Z");
  assert.equal(firstDayFacts(store.db).hasPasskey, true);
  store.db.prepare("UPDATE passkeys SET retired_at = ? WHERE credential_id = ?").run("2026-12-27T08:00:00.000Z", "made-up-credential");
  assert.equal(firstDayFacts(store.db).hasPasskey, false);
});

test("the route answers a signed-in person with exactly the four facts", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "agnti-first-day-"));
  const data = join(root, "data");
  const server = await startServer({ dataDir: data, port: 0 });
  t.after(async () => { await server.close(); rmSync(root, { recursive: true, force: true }); });

  assert.equal((await fetch(`${server.url}/api/first-day`, { headers: H })).status, 401);
  const code = readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();
  const session = await fetch(`${server.url}/api/session`, { method: "POST", headers: H, body: JSON.stringify({ code }) });
  assert.equal(session.status, 200);
  await session.text();
  const cookie = (session.headers.get("set-cookie") ?? "").split(";")[0];

  const before = await fetch(`${server.url}/api/first-day`, { headers: { ...H, cookie } });
  assert.equal(before.status, 200);
  assert.deepEqual(await before.json(), { hasAddedNotes: false, hasBroughtNotes: false, hasSample: false, hasPasskey: false });

  const kept = await fetch(`${server.url}/api/records`, { method: "POST", headers: { ...H, cookie }, body: JSON.stringify({ kind: "note", text: "My first note." }) });
  assert.equal(kept.status, 201);
  await kept.text();
  const after = await fetch(`${server.url}/api/first-day`, { headers: { ...H, cookie } });
  assert.deepEqual(await after.json(), { hasAddedNotes: true, hasBroughtNotes: false, hasSample: false, hasPasskey: false });
  assert.equal((await fetch(`${server.url}/api/first-day`, { method: "POST", headers: { ...H, cookie }, body: "{}" })).status >= 400, true);
});

test("notes from files and the sample are facts of their own, and a sample taken out was still loaded", () => {
  const store = new RecordStore({ path: ":memory:" });
  assert.equal(firstDayFacts(store.db).hasSample, false);
  loadSample(store);
  assert.deepEqual(firstDayFacts(store.db), { hasAddedNotes: false, hasBroughtNotes: false, hasSample: true, hasPasskey: false });
  takeOutSample(store);
  assert.equal(firstDayFacts(store.db).hasSample, true);
  bringInNotes(store, { files: [{ name: "a.md", text: "- One" }], projectName: "A", life: "work", confidential: true });
  assert.equal(firstDayFacts(store.db).hasBroughtNotes, true);
});
