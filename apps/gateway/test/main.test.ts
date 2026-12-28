// Tests for starting the gateway from the environment (apps/gateway/src/main.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer as createNetServer } from "node:net";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const MAIN = fileURLToPath(new URL("../src/main.ts", import.meta.url));

interface Ended {
  code: number | null;
  signal: NodeJS.Signals | null;
}

function baseEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const key of Object.keys(env)) {
    if (key.startsWith("AGNTI_GW_")) delete env[key];
  }
  return env;
}

async function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "agnti-gw-main-"));
  const pricesFile = join(dir, "prices.json");
  const adminTokenFile = join(dir, "admin-token");
  writeFileSync(pricesFile, JSON.stringify({ "small-model": { inPerMillion: 100, outPerMillion: 200 } }));
  const adminToken = "agw_" + randomBytes(24).toString("hex");
  writeFileSync(adminTokenFile, adminToken);
  const env = baseEnv();
  env.AGNTI_GW_PRICES = pricesFile;
  env.AGNTI_GW_UPSTREAM = "http://127.0.0.1:9";
  env.AGNTI_GW_ADMIN_TOKEN = adminTokenFile;
  return {
    dir,
    adminToken,
    env,
    cleanup: () => rmSync(dir, { recursive: true, force: true }),
  };
}

async function freePorts(): Promise<[number, number]> {
  const listen = (server: ReturnType<typeof createNetServer>) =>
    new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", () => resolve());
    });
  const close = (server: ReturnType<typeof createNetServer>) =>
    new Promise<void>((resolve) => server.close(() => resolve()));
  const first = createNetServer();
  const second = createNetServer();
  await listen(first);
  await listen(second);
  const ports: [number, number] = [
    (first.address() as AddressInfo).port,
    (second.address() as AddressInfo).port,
  ];
  await Promise.all([close(first), close(second)]);
  return ports;
}

function waitForExit(child: ChildProcess, ms: number): Promise<Ended> {
  return new Promise((resolve, reject) => {
    if (child.exitCode !== null || child.signalCode !== null) {
      resolve({ code: child.exitCode, signal: child.signalCode });
      return;
    }
    const timer = setTimeout(() => {
      child.off("exit", onExit);
      reject(new Error(`process did not exit within ${ms} ms`));
    }, ms);
    const onExit = (code: number | null, signal: NodeJS.Signals | null) => {
      clearTimeout(timer);
      resolve({ code, signal });
    };
    child.once("exit", onExit);
  });
}

function waitFor(
  child: ChildProcess,
  predicate: () => boolean,
  output: () => string,
  ms: number,
  what: string,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const deadline = Date.now() + ms;
    const check = () => {
      if (predicate()) return resolve();
      if (child.exitCode !== null || child.signalCode !== null) {
        return reject(new Error(`process exited before ${what}:\n${output()}`));
      }
      if (Date.now() >= deadline) {
        return reject(new Error(`timed out waiting for ${what}:\n${output()}`));
      }
      setTimeout(check, 10);
    };
    check();
  });
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function stop(child: ChildProcess | undefined) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  child.kill("SIGKILL");
  await waitForExit(child, 2000).catch(() => {});
}

const PORT_TRIES = 5;

interface Started {
  child: ChildProcess;
  output: { stdout: string; stderr: string };
}

/** Starts the gateway on two free ports and waits for its address line. Something else can take a port after
 *  freePorts lets it go: when the gateway says so (EADDRINUSE), and only then, it starts again on new ports. */
async function startOnFreePorts(base: NodeJS.ProcessEnv, pick: () => Promise<[number, number]> = freePorts): Promise<Started> {
  for (let tries = 1; ; tries++) {
    const [jobsPort, adminPort] = await pick();
    const env = { ...base, AGNTI_GW_PORT: String(jobsPort), AGNTI_GW_ADMIN_PORT: String(adminPort) };
    const output = { stdout: "", stderr: "" };
    const child = spawn(process.execPath, [MAIN], { env, stdio: ["ignore", "pipe", "pipe"] });
    const closed = new Promise<void>((resolve) => child.once("close", () => resolve()));
    child.stdout?.on("data", (chunk: Buffer) => { output.stdout += chunk.toString("utf8"); });
    child.stderr?.on("data", (chunk: Buffer) => { output.stderr += chunk.toString("utf8"); });
    try {
      await waitFor(child, () => output.stdout.includes("gateway: jobs at"), () => output.stdout + output.stderr, 5000, "the jobs address line");
      return { child, output };
    } catch (e) {
      await stop(child);
      await closed; // all of its stderr has arrived
      if (tries >= PORT_TRIES || !output.stderr.includes("EADDRINUSE")) throw e;
    }
  }
}

for (const name of ["AGNTI_GW_PRICES", "AGNTI_GW_UPSTREAM", "AGNTI_GW_ADMIN_TOKEN"]) {
  test(`starting without ${name} exits 1 and says set ${name}`, { timeout: 15_000 }, async () => {
    const f = await fixture();
    let child: ChildProcess | undefined;
    try {
      const env = { ...f.env };
      delete env[name];
      let stderr = "";
      child = spawn(process.execPath, [MAIN], { env, stdio: ["ignore", "pipe", "pipe"] });
      child.stderr?.on("data", (chunk: Buffer) => { stderr += chunk.toString("utf8"); });
      const ended = await waitForExit(child, 5000);
      assert.equal(ended.code, 1);
      assert.ok(stderr.includes(`set ${name}`), `expected "set ${name}" in stderr, got: ${stderr}`);
    } finally {
      await stop(child);
      f.cleanup();
    }
  });
}

test("a value of AGNTI_GW_THINKING other than off exits 1 and says so", { timeout: 15_000 }, async () => {
  const f = await fixture();
  let child: ChildProcess | undefined;
  try {
    let stderr = "";
    child = spawn(process.execPath, [MAIN], { env: { ...f.env, AGNTI_GW_THINKING: "low" }, stdio: ["ignore", "pipe", "pipe"] });
    child.stderr?.on("data", (chunk: Buffer) => { stderr += chunk.toString("utf8"); });
    assert.equal((await waitForExit(child, 5000)).code, 1);
    assert.match(stderr, /AGNTI_GW_THINKING/);
  } finally {
    await stop(child);
    f.cleanup();
  }
});

test("starts, prints the jobs address, keeps the admin token out of output, and exits 0 on SIGTERM", { timeout: 15_000 }, async () => {
  const f = await fixture();
  let child: ChildProcess | undefined;
  try {
    const started = await startOnFreePorts(f.env);
    child = started.child;
    // Give the process time to register its SIGTERM handler after printing the line.
    await delay(300);
    child.kill("SIGTERM");
    const ended = await waitForExit(child, 5000);
    assert.ok(ended.code !== null || ended.signal !== null);
    assert.equal(ended.code, 0);
    assert.ok(!started.output.stdout.includes(f.adminToken), "admin token must not appear in stdout");
    assert.ok(!started.output.stderr.includes(f.adminToken), "admin token must not appear in stderr");
  } finally {
    await stop(child);
    f.cleanup();
  }
});

test("a start is tried again only when a port was taken, and not for ever", { timeout: 25_000 }, async () => {
  const f = await fixture();
  const holder = createNetServer();
  let child: ChildProcess | undefined;
  try {
    await new Promise<void>((resolve) => holder.listen(0, "127.0.0.1", () => resolve()));
    const taken = (holder.address() as AddressInfo).port;
    let picks = 0;
    const takenFor = (times: number) => async (): Promise<[number, number]> => {
      const [jobs, admin] = await freePorts();
      picks += 1;
      return picks <= times ? [jobs, taken] : [jobs, admin];
    };

    child = (await startOnFreePorts(f.env, takenFor(2))).child;
    assert.equal(picks, 3, "two taken ports, then a start");
    await stop(child);

    picks = 0;
    await assert.rejects(startOnFreePorts(f.env, takenFor(Infinity)), /exited before the jobs address line/);
    assert.equal(picks, PORT_TRIES);

    picks = 0;
    const broken = { ...f.env };
    delete broken.AGNTI_GW_PRICES;
    await assert.rejects(startOnFreePorts(broken, takenFor(0)), /exited before the jobs address line/);
    assert.equal(picks, 1, "any other failure is not tried again");
  } finally {
    await stop(child);
    holder.close();
    f.cleanup();
  }
});
