import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const MAIN = fileURLToPath(new URL("../src/main.ts", import.meta.url));
const LIMIT = 15_000;

function cleanEnv(extra: Record<string, string> = {}): Record<string, string> {
  return { PATH: process.env.PATH ?? "", ...extra };
}

function runMain(env: Record<string, string>) {
  const child: ChildProcess = spawn(process.execPath, [MAIN], {
    env,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let out = "";
  let err = "";
  child.stdout!.on("data", (d: Buffer) => { out += d.toString(); });
  child.stderr!.on("data", (d: Buffer) => { err += d.toString(); });
  const exited = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve) => {
    child.on("exit", (code, signal) => resolve({ code, signal }));
  });
  return { child, exited, output: () => out, errors: () => err };
}

async function withTimeout<T>(promise: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${what} did not finish within ${ms} ms`)), ms);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

async function waitForOutput(read: () => string, re: RegExp, ms: number): Promise<RegExpMatchArray> {
  const end = Date.now() + ms;
  for (;;) {
    const m = read().match(re);
    if (m) return m;
    if (Date.now() >= end) throw new Error(`timed out waiting for ${re}: ${read()}`);
    await new Promise((r) => setTimeout(r, 25));
  }
}

function tempRoot(): string {
  return mkdtempSync(join(tmpdir(), "agnti-main-"));
}

test("without AGNTI_DATA_DIR it exits 1 and says to set it", { timeout: LIMIT }, async () => {
  const r = runMain(cleanEnv());
  const res = await withTimeout(r.exited, 10_000, "main.ts without AGNTI_DATA_DIR");
  assert.equal(res.code, 1);
  assert.match(r.errors(), /Set AGNTI_DATA_DIR/);
});

test("starts with a temporary data folder, answers health, and exits 0 on SIGTERM", { timeout: LIMIT }, async () => {
  const root = tempRoot();
  const data = join(root, "data");
  let child: ChildProcess | undefined;
  try {
    const r = runMain(cleanEnv({ AGNTI_DATA_DIR: data, AGNTI_PORT: "0" }));
    child = r.child;
    const m = await waitForOutput(r.output, /AGNTI is running at (http:\/\/[^\s]+)/, 10_000);
    const url = m[1];
    const health = await fetch(`${url}/api/health`);
    assert.equal(health.status, 200);
    const body = await health.json() as { ok?: boolean };
    assert.equal(body.ok, true);
    child.kill("SIGTERM");
    const res = await withTimeout(r.exited, 5000, "SIGTERM shutdown");
    assert.equal(res.code, 0);
    child = undefined;
  } finally {
    if (child && child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
    rmSync(root, { recursive: true, force: true });
  }
});

test("refuses a data folder inside a git working copy", { timeout: LIMIT }, async (t) => {
  const probe = spawnSync("git", ["--version"], { env: cleanEnv() });
  if (probe.error || probe.status !== 0) {
    t.skip("git is not available");
    return;
  }
  const root = tempRoot();
  let child: ChildProcess | undefined;
  try {
    const repo = join(root, "repo");
    const init = spawnSync("git", ["init", "-q", repo], { env: cleanEnv() });
    assert.equal(init.status, 0, init.stderr?.toString());
    const data = join(repo, "data");
    const r = runMain(cleanEnv({ AGNTI_DATA_DIR: data, AGNTI_PORT: "0" }));
    child = r.child;
    const res = await withTimeout(r.exited, 10_000, "main.ts inside a repository");
    assert.notEqual(res.code, 0);
    assert.match(r.errors(), /outside any repository/);
    child = undefined;
  } finally {
    if (child && child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
    rmSync(root, { recursive: true, force: true });
  }
});
