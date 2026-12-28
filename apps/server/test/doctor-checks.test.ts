import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { RecordStore, startServer } from "../src/index.ts";
import {
  checkChatSettings,
  checkDataFolderExists,
  checkDataFolderMode,
  checkDataFolderOutsideGit,
  checkDataFolderSet,
  checkPortFree,
  checkRecordSoundness,
  runDoctor,
} from "../../../tools/doctor.mjs";

function tempDir(t: { after: (fn: () => void) => void }): string {
  const dir = mkdtempSync(join(tmpdir(), "agnti-doctor-checks-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test("data folder set check: ok and problem", () => {
  assert.equal(checkDataFolderSet("/some/folder").ok, true);
  assert.equal(checkDataFolderSet("").ok, false);
  assert.equal(checkDataFolderSet(undefined).ok, false);
  assert.match(checkDataFolderSet(undefined).message, /AGNTI_DATA_DIR/);
});

test("data folder exists check: ok and problem", (t) => {
  const dir = tempDir(t);
  const data = join(dir, "data");
  mkdirSync(data);
  assert.equal(checkDataFolderExists(data).ok, true);
  assert.equal(checkDataFolderExists(join(dir, "missing")).ok, false);

  const file = join(dir, "not-a-folder");
  writeFileSync(file, "x");
  assert.equal(checkDataFolderExists(file).ok, false);
});

test("data folder checks still find a repository and a loose mode", (t) => {
  const dir = tempDir(t);
  const repo = join(dir, "repo");
  mkdirSync(join(repo, ".git"), { recursive: true });
  const inside = join(repo, "data");
  mkdirSync(inside);
  assert.equal(checkDataFolderOutsideGit(inside).ok, false);

  const data = join(dir, "data");
  mkdirSync(data);
  chmodSync(data, 0o755);
  assert.equal(checkDataFolderMode(data).ok, false);
  chmodSync(data, 0o700);
  assert.equal(checkDataFolderMode(data).ok, true);
});

test("record soundness check: ok and problem", async (t) => {
  const dir = tempDir(t);
  const data = join(dir, "data");
  mkdirSync(data);
  const store = new RecordStore({ path: join(data, "record.sqlite") });
  store.close();
  const good = await checkRecordSoundness(data);
  assert.equal(good.ok, true);

  const newer = join(dir, "newer");
  mkdirSync(newer);
  const record = new RecordStore({ path: join(newer, "record.sqlite") });
  record.db.exec("PRAGMA user_version = 999");
  record.close();
  const bad = await checkRecordSoundness(newer);
  assert.equal(bad.ok, false);

  const broken = join(dir, "broken");
  mkdirSync(broken);
  writeFileSync(join(broken, "record.sqlite"), "not a database");
  assert.equal((await checkRecordSoundness(broken)).ok, false);
});

test("record soundness check passes when there is no record yet", async (t) => {
  const dir = tempDir(t);
  const data = join(dir, "data");
  mkdirSync(data);
  const result = await checkRecordSoundness(data);
  assert.equal(result.ok, true);
  assert.match(result.message, /does not exist/);
});

test("port check: ok for a free port and for AGNTI already listening", async (t) => {
  const free = createServer();
  await new Promise<void>((resolve) => free.listen(0, "127.0.0.1", resolve));
  const address = free.address();
  if (!address || typeof address === "string") throw new Error("no port");
  const freePort = address.port;
  await new Promise<void>((resolve, reject) => free.close((err) => (err ? reject(err) : resolve())));
  assert.equal((await checkPortFree(freePort)).ok, true);

  const dir = tempDir(t);
  const data = join(dir, "data");
  const running = await startServer({ dataDir: data, port: 0 });
  try {
    const url = new URL(running.url);
    const port = Number(url.port);
    const result = await checkPortFree(port);
    assert.equal(result.ok, true);
    assert.match(result.message, /AGNTI/);
  } finally {
    await running.close();
  }
});

test("port check: problem when another program holds it", async () => {
  const holder = createServer();
  await new Promise<void>((resolve) => holder.listen(0, "127.0.0.1", resolve));
  const address = holder.address();
  if (!address || typeof address === "string") throw new Error("no port");
  try {
    const result = await checkPortFree(address.port);
    assert.equal(result.ok, false);
    assert.match(result.message, /not free/);
  } finally {
    await new Promise<void>((resolve) => holder.close(() => resolve()));
  }
});

test("chat settings check: ok, off with a reason, and bad setting", async () => {
  const off = await checkChatSettings({});
  assert.equal(off.ok, true);
  assert.match(off.message, /chat is off/);
  assert.match(off.message, /AGNTI_MODEL/);

  const on = await checkChatSettings({ AGNTI_MODEL: "local-model" });
  assert.equal(on.ok, true);

  const bad = await checkChatSettings({
    AGNTI_MODEL: "local-model",
    AGNTI_MODEL_URL: "http://example.com:11434",
  });
  assert.equal(bad.ok, false);
  assert.match(bad.message, /chat is off/);
  assert.match(bad.message, /must point at this machine/);
  assert.equal(bad.message.includes("example.com"), false);
});

test("doctor output never contains a value set in the environment or a file", async (t) => {
  const dir = tempDir(t);
  const marker = "agk_" + "x".repeat(32);
  const data = join(dir, "data-" + marker);
  mkdirSync(data);
  chmodSync(data, 0o700);
  writeFileSync(join(data, "sign-in-code.txt"), marker);
  writeFileSync(join(data, "record.sqlite"), marker);

  const keys = ["AGNTI_MODEL", "AGNTI_MODEL_URL", "AGNTI_PORT", "AGNTI_DATA_DIR"] as const;
  const saved = new Map<string, string | undefined>();
  for (const key of keys) saved.set(key, process.env[key]);
  const lines: string[] = [];
  const originalLog = console.log;
  try {
    process.env.AGNTI_MODEL = marker;
    process.env.AGNTI_MODEL_URL = `http://127.0.0.1:1/${marker}`;
    process.env.AGNTI_PORT = marker;
    process.env.AGNTI_DATA_DIR = data;
    console.log = (...args: unknown[]) => {
      lines.push(args.map(String).join(" "));
    };
    await runDoctor([data]);
  } finally {
    console.log = originalLog;
    for (const key of keys) {
      const value = saved.get(key);
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }

  assert.ok(lines.length > 0);
  for (const line of lines) {
    assert.match(line, /^(ok|problem): /);
    assert.equal(line.includes(marker), false, "output line contains a set value");
    assert.equal(line.includes(data), false, "output line contains the data folder path");
  }
});
