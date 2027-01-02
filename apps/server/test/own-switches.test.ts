// What used to take a file and a command, and is a press now: a copy on another disk, and letting another AI app read the notes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/http/server.ts";
import { COPIES_KEPT, DISK_FOLDER, DiskCopy, disksHere } from "../src/record/disk-copy.ts";
import type { Disk } from "../src/record/disk-copy.ts";
import { OtherApps } from "../src/mcp/own.ts";
import { RecordStore } from "../src/record/record.ts";

async function kit(mcpEnv: Record<string, string> = {}) {
  const dir = mkdtempSync(join(tmpdir(), "agnti-switches-")), disk = join(dir, "My disk"), box = { now: "2027-01-04T09:30:00.000Z", disks: [{ path: disk, name: "My disk", free: 9e9 }] as Disk[] };
  mkdirSync(disk);
  const start = () => startServer({ dataDir: join(dir, "data"), port: 0, now: () => box.now, disks: () => box.disks, mcpEnv, aiEnv: {}, scheduleEveryMs: 3_600_000 });
  let s = await start(), cookie = "";
  const call = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<{ status: number; body: any }> => {
    const r = await fetch(s.url + path, { method, headers: { "Content-Type": "application/json", "X-AGNTI": "1", cookie, ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
    cookie = r.headers.get("set-cookie")?.split(";")[0] ?? cookie;
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  await call("POST", "/api/session", { code: readFileSync(join(dir, "data", "sign-in-code.txt"), "utf8").trim() });
  return { dir, disk, box, call, url: () => s.url, again: async () => { await s.close(); s = await start(); }, close: async () => { await s.close(); rmSync(dir, { recursive: true, force: true }); } };
}
const asks = (k: { url: () => string }, key: string) => fetch(`${k.url()}/mcp`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) });

test("another app is let in with one press, by a key that is said once and is in no file", async () => {
  const k = await kit();
  try {
    assert.deepEqual([(await k.call("GET", "/api/mcp/status")).body.on, (await asks(k, "x".repeat(40))).status], [false, 404]);
    const on = (await k.call("PUT", "/api/mcp", { on: true, offers: "all" })).body;
    assert.match(on.key, /^agnti_[\w-]{43}$/);
    assert.deepEqual([on.on, on.offers, on.byFile, on.reason], [true, "all", false, null]);
    assert.deepEqual([(await asks(k, on.key)).status, (await asks(k, `${on.key}x`)).status, (await asks(k, "")).status], [200, 401, 401]);
    assert.equal(JSON.stringify((await k.call("GET", "/api/mcp/status")).body).includes(on.key), false);
    for (const f of readdirSync(join(k.dir, "data"), { recursive: true, withFileTypes: true }).filter((e) => e.isFile())) assert.equal(readFileSync(join(f.parentPath, f.name), "latin1").includes(on.key), false, f.name);
    await k.again();
    assert.equal((await asks(k, on.key)).status, 200, "after a restart too");
    assert.equal((await k.call("PUT", "/api/mcp", { on: true })).body.key, undefined, "on already");
    assert.equal((await k.call("PUT", "/api/mcp", { offers: "work" })).body.offers, "work");
    assert.equal((await asks(k, on.key)).status, 200);
    const next = (await k.call("PUT", "/api/mcp", { key: "new" })).body;
    assert.deepEqual([next.offers, (await asks(k, on.key)).status, (await asks(k, next.key)).status], ["work", 401, 200]);
    await k.call("PUT", "/api/mcp", { on: false });
    assert.equal((await asks(k, next.key)).status, 404);
    assert.notEqual((await k.call("PUT", "/api/mcp", { on: true })).body.key, next.key, "off is off for every app");
    for (const bad of [{ on: "yes" }, { offers: "everything" }, { key: "mine" }, { token: "x" }]) assert.equal((await k.call("PUT", "/api/mcp", bad)).status, 400, JSON.stringify(bad));
    assert.equal((await fetch(`${k.url()}/api/mcp`, { method: "PUT", headers: { "Content-Type": "application/json", "X-AGNTI": "1" }, body: '{"on":true}' })).status, 401, "only the owner");
  } finally { await k.close(); }
});

test("what was set in the settings file is changed there, and a file others could read lets nobody in", async () => {
  const k = await kit({ AGNTI_MCP: "off" });
  try {
    assert.equal((await k.call("GET", "/api/mcp/status")).body.byFile, true);
    assert.equal((await k.call("PUT", "/api/mcp", { on: true })).status, 409);
  } finally { await k.close(); }
  const dir = mkdtempSync(join(tmpdir(), "agnti-own-")), a = new OtherApps(dir, {}), key = a.newKey("personal");
  assert.equal(new OtherApps(dir, {}).matches(`Bearer ${key}`), true);
  chmodSync(join(dir, "other-apps", "choice.json"), 0o644);
  assert.deepEqual([new OtherApps(dir, {}).on, new OtherApps(dir, {}).matches(`Bearer ${key}`)], [false, false]);
  rmSync(dir, { recursive: true, force: true });
});

test("a copy is made at once, and on the disk that was chosen, which has to be there", async () => {
  const k = await kit();
  try {
    const none = (await k.call("GET", "/api/backups")).body;
    assert.deepEqual([none.lastAt, none.copies, none.other.disk, none.disks.length], [null, 0, null, 1]);
    assert.equal((await k.call("POST", "/api/backups/now", {})).body.copies, 1);
    assert.equal((await k.call("POST", "/api/backups/now", {})).body.copies, 1, "twice in a minute is one");
    for (const disk of ["/", join(k.dir, "elsewhere"), 7]) assert.ok((await k.call("PUT", "/api/backups", { disk })).status >= 400, String(disk));
    const on = (await k.call("PUT", "/api/backups", { disk: k.disk })).body.other;
    assert.deepEqual([on.name, on.here, on.copies, on.problem], ["My disk", true, 1, null]);
    assert.equal((await k.call("GET", "/api/system")).body.status.lastBackup, k.box.now, "it counts as the owner's own");
    await k.again();
    k.box.disks = [];
    k.box.now = "2027-01-05T09:30:00.000Z";
    const away = (await k.call("POST", "/api/backups/now", {})).body;
    assert.deepEqual([away.copies, away.other.here, away.other.problem], [2, false, "The disk isn't connected."]);
    assert.equal(readdirSync(join(k.disk, DISK_FOLDER)).length, 1, "nothing is written where the disk would be");
    assert.deepEqual([(await k.call("PUT", "/api/backups", { disk: null })).body.other.disk, existsSync(join(k.disk, DISK_FOLDER))], [null, true]);
  } finally { await k.close(); }
});

test("the copy on the other disk is made every night, the newest are kept, and nothing else there is touched", async () => {
  const dir = mkdtempSync(join(tmpdir(), "agnti-disk-")), disk = join(dir, "disk"), box = { now: new Date(2027, 0, 4, 5) };
  mkdirSync(disk);
  const store = new RecordStore({ path: join(dir, "record.sqlite") });
  const copy = new DiskCopy({ dataDir: dir, now: () => box.now, busy: () => false, disks: () => [{ path: disk, name: "disk", free: 1 }] });
  await copy.tick();
  assert.equal(existsSync(join(disk, DISK_FOLDER)), false, "not before it was chosen");
  copy.choose(disk);
  const folder = join(disk, DISK_FOLDER), there = (): string[] => readdirSync(folder);
  await copy.tick();
  writeFileSync(join(folder, "holiday.jpg"), "x");
  box.now = new Date(2027, 0, 4, 18);
  await copy.tick();
  assert.equal(there().length, 2, "once a day");
  for (let day = 5; day < 25; day++) { box.now = new Date(2027, 0, day, 4, 10); await copy.tick(); }
  assert.deepEqual([there().filter((n) => n.startsWith("record-")).length, there().includes("holiday.jpg"), copy.state().copies], [COPIES_KEPT, true, COPIES_KEPT]);
  if (process.platform !== "win32") assert.equal(statSync(folder).mode & 0o777, 0o700);
  // A folder that is not a disk of its own is none, and neither is one that only looks like it.
  assert.deepEqual(disksHere(dir, [dir, join(dir, "nowhere")]), []);
  store.close();
  rmSync(dir, { recursive: true, force: true });
});
