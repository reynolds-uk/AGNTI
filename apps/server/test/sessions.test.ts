import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { startServer } from "../src/index.ts";
import { SessionFile, MAX_SESSIONS } from "../src/http/sessions.ts";

function tmp() {
  const root = mkdtempSync(join(tmpdir(), "agnti-sessions-"));
  const data = join(root, "data");
  mkdirSync(data, { recursive: true });
  return { root, data, done: () => rmSync(root, { recursive: true, force: true }) };
}

const code = (data: string) => readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();
const H = { "Content-Type": "application/json", "X-AGNTI": "1" };

async function signIn(url: string, data: string): Promise<string> {
  const r = await fetch(`${url}/api/session`, { method: "POST", headers: H, body: JSON.stringify({ code: code(data) }) });
  assert.equal(r.status, 200);
  const c = r.headers.get("set-cookie")!;
  return c.split(";")[0];
}

const signedIn = async (url: string, cookie: string): Promise<boolean> => {
  const r = await fetch(`${url}/api/session`, { headers: { cookie } });
  assert.equal(r.status, 200);
  return (await r.json()).signedIn;
};

test("a sign-in survives a restart, and the file holds only the hash", async () => {
  const t = tmp();
  let s = await startServer({ dataDir: t.data, port: 0 });
  const cookie = await signIn(s.url, t.data);
  const token = cookie.split("=")[1];
  assert.equal(await signedIn(s.url, cookie), true);
  await s.close();

  const file = join(t.data, "sessions.json");
  assert.equal(statSync(file).mode & 0o777, 0o600);
  const text = readFileSync(file, "utf8");
  assert.ok(!text.includes(token), "the token itself is never stored");
  const hash = createHash("sha256").update(token).digest("hex");
  assert.ok(text.includes(hash), "the hash is stored");

  s = await startServer({ dataDir: t.data, port: 0 });
  assert.equal(await signedIn(s.url, cookie), true);
  await s.close();
  t.done();
});

test("signing out, then restarting, stays signed out", async () => {
  const t = tmp();
  let s = await startServer({ dataDir: t.data, port: 0 });
  const cookie = await signIn(s.url, t.data);
  const out = await fetch(`${s.url}/api/session`, { method: "DELETE", headers: { ...H, cookie } });
  assert.equal(out.status, 200);
  await s.close();

  s = await startServer({ dataDir: t.data, port: 0 });
  assert.equal(await signedIn(s.url, cookie), false);
  await s.close();
  t.done();
});

test("bad JSON starts with no sessions and the server still starts", async () => {
  const t = tmp();
  writeFileSync(join(t.data, "sessions.json"), "{not json");
  const s = await startServer({ dataDir: t.data, port: 0 });
  const cookie = await signIn(s.url, t.data);
  assert.equal(await signedIn(s.url, cookie), true);
  await s.close();
  t.done();
});

test("an expired entry is not loaded, and bad keys are dropped", () => {
  const t = tmp();
  const file = join(t.data, "sessions.json");
  const now = 1_000_000;
  const live = "a".repeat(64);
  const expired = "b".repeat(64);
  writeFileSync(file, JSON.stringify({
    [live]: now + 60_000,
    [expired]: now - 1,
    "not-a-hash": now + 60_000,
    [("c".repeat(64)).toUpperCase()]: now + 60_000,
    ["d".repeat(64)]: "nope",
  }));
  const loaded = new SessionFile(file, () => now).load();
  assert.deepEqual([...loaded.entries()], [[live, now + 60_000]]);
  t.done();
});

test("a missing file loads as empty and save never throws", () => {
  const t = tmp();
  const file = join(t.data, "missing.json");
  assert.equal(new SessionFile(file, Date.now).load().size, 0);
  const bad = new SessionFile(join(t.root, "no-such-dir", "sessions.json"), Date.now);
  assert.doesNotThrow(() => bad.save(new Map([["a".repeat(64), Date.now() + 60_000]])));
  t.done();
});

test("saving 25 good sessions keeps the 20 that expire last", () => {
  const t = tmp();
  const file = join(t.data, "sessions.json");
  const now = 1_000_000;
  const all = new Map<string, number>();
  for (let i = 0; i < 25; i++) {
    all.set(i.toString(16).padStart(64, "0"), now + (i + 1) * 60_000);
  }
  new SessionFile(file, () => now).save(all);
  const loaded = new SessionFile(file, () => now).load();
  assert.equal(MAX_SESSIONS, 20);
  assert.equal(loaded.size, 20);
  const expected = [...all.entries()]
    .filter(([, expiry]) => expiry > now + 5 * 60_000)
    .sort((a, b) => a[0].localeCompare(b[0]));
  assert.deepEqual([...loaded.entries()].sort((a, b) => a[0].localeCompare(b[0])), expected);
  t.done();
});
