import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import type { Manifest } from "../../../packages/shared/src/manifest.ts";

const here = dirname(fileURLToPath(import.meta.url));
const servePath = resolve(here, "../src/serve.ts");
const token = "agk_" + "x".repeat(32);

function manifestFor(jobId: string): Manifest {
  return {
    manifestVersion: 1,
    jobId,
    engine: { adapter: "fake", version: "1.0.0" },
    modelRoute: { allowedModels: ["test-model"] },
    environment: { network: "none", timeLimitSeconds: 60 },
    authority: {
      read: ["context"],
      write: [],
      tools: [{ name: "read", readOnly: true }],
      mayAskFor: ["a-decision"],
    },
    budget: { currency: "GBP", limitMinor: 100 },
    deadline: "2099-01-01T00:00:00.000Z",
  };
}

function makeConfig(
  overrides: Partial<{ host: string; port: number; runner: string; tokenMode: number }> = {},
): { configPath: string; cleanup: () => void } {
  const dir = mkdtempSync(join(tmpdir(), "agnti-serve-"));
  const tokenPath = join(dir, "helper-token");
  writeFileSync(tokenPath, `${token}\n`, { mode: 0o600 });
  chmodSync(tokenPath, overrides.tokenMode ?? 0o600);
  const configPath = join(dir, "config.json");
  writeFileSync(
    configPath,
    JSON.stringify({
      host: overrides.host ?? "127.0.0.1",
      port: overrides.port ?? 0,
      helperTokenPath: tokenPath,
      runner: overrides.runner ?? "dry",
    }),
  );
  return { configPath, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

function startDoor(
  configPath: string,
): Promise<{ child: ChildProcessWithoutNullStreams; url: string; lines: string[] }> {
  const child = spawn(process.execPath, [servePath, configPath], {
    stdio: ["ignore", "pipe", "pipe"],
  });
  const lines: string[] = [];
  let stderr = "";
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (chunk: string) => {
    stderr += chunk;
  });
  return new Promise((resolveDoor, reject) => {
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error(`timed out waiting for the helper door: ${stderr}`));
    }, 10_000);
    child.once("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.once("exit", (code, signal) => {
      clearTimeout(timer);
      reject(new Error(`helper exited before opening the door: code=${code} signal=${signal} ${stderr}`));
    });
    const rl = createInterface({ input: child.stdout });
    rl.on("line", (line) => {
      lines.push(line);
      const match = /^helper door open at (http:\/\/\S+)$/.exec(line);
      if (match) {
        clearTimeout(timer);
        resolveDoor({ child, url: match[1], lines });
      }
    });
  });
}

function closeDoor(child: ChildProcessWithoutNullStreams, signal: NodeJS.Signals): Promise<void> {
  return new Promise((resolveClose, reject) => {
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error("helper did not close cleanly"));
    }, 5_000);
    child.once("exit", (code, exitSignal) => {
      clearTimeout(timer);
      if (code === 0) resolveClose();
      else reject(new Error(`helper closed with code=${code} signal=${exitSignal}`));
    });
    child.kill(signal);
  });
}

function waitForExit(
  configPath: string,
): Promise<{ code: number | null; signal: NodeJS.Signals | null; output: string }> {
  const child = spawn(process.execPath, [servePath, configPath], {
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");
  child.stdout.on("data", (chunk: string) => {
    output += chunk;
  });
  child.stderr.on("data", (chunk: string) => {
    output += chunk;
  });
  return new Promise((resolveExit, reject) => {
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error("helper did not exit"));
    }, 10_000);
    child.once("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.once("exit", (code, signal) => {
      clearTimeout(timer);
      resolveExit({ code, signal, output });
    });
  });
}

async function waitForPassed(url: string, jobId: string): Promise<void> {
  const headers = { authorization: `Bearer ${token}` };
  const deadline = Date.now() + 5_000;
  while (Date.now() < deadline) {
    const res = await fetch(`${url}/v1/jobs/${jobId}`, { headers });
    const body = (await res.json()) as { state: string };
    if (body.state === "passed") return;
    if (body.state === "failed" || body.state === "stopped") {
      assert.fail(`job ${jobId} ended as ${body.state}`);
    }
    await new Promise((r) => setTimeout(r, 20));
  }
  assert.fail(`job ${jobId} never reached passed`);
}

test("the door opens on port 0 and a good manifest runs dry to passed", async () => {
  const { configPath, cleanup } = makeConfig();
  let child: ChildProcessWithoutNullStreams | undefined;
  try {
    const door = await startDoor(configPath);
    child = door.child;
    const url = new URL(door.url);
    assert.equal(url.hostname, "127.0.0.1");
    assert.ok(Number(url.port) > 0, "an actual port is reported");

    const start = await fetch(`${door.url}/v1/jobs`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ manifest: manifestFor("job-0001"), prompt: "do it" }),
    });
    assert.equal(start.status, 202);
    assert.deepEqual(await start.json(), { jobId: "job-0001" });

    await waitForPassed(door.url, "job-0001");
    const result = await fetch(`${door.url}/v1/jobs/job-0001/result`, {
      headers: { authorization: `Bearer ${token}` },
    });
    assert.equal(result.status, 200);
    const body = (await result.json()) as { verdict: string; reasons: string[] };
    assert.equal(body.verdict, "passed");
    assert.deepEqual(body.reasons, []);

    await closeDoor(door.child, "SIGTERM");
    assert.ok(door.lines.includes("POST /v1/jobs 202"), door.lines.join("\n"));
    assert.ok(door.lines.includes("GET /v1/jobs/job-0001 200"), door.lines.join("\n"));
    assert.equal(door.lines.join("\n").includes(token), false);
  } finally {
    child?.kill("SIGKILL");
    cleanup();
  }
});

test("the door closes cleanly on SIGINT", async () => {
  const { configPath, cleanup } = makeConfig();
  let child: ChildProcessWithoutNullStreams | undefined;
  try {
    const door = await startDoor(configPath);
    child = door.child;
    await closeDoor(door.child, "SIGINT");
  } finally {
    child?.kill("SIGKILL");
    cleanup();
  }
});

test("an unknown runner exits 1", async () => {
  const { configPath, cleanup } = makeConfig({ runner: "wet" });
  try {
    const result = await waitForExit(configPath);
    assert.equal(result.code, 1);
    assert.ok(result.output.includes('config runner must be "dry" or "engine"'), result.output);
  } finally {
    cleanup();
  }
});

test("the engine runner without its settings exits 1", async () => {
  const { configPath, cleanup } = makeConfig({ runner: "engine" });
  try {
    const result = await waitForExit(configPath);
    assert.equal(result.code, 1);
    assert.ok(result.output.includes("runner engine needs helper and engine settings"), result.output);
  } finally {
    cleanup();
  }
});

test("a token file with mode 644 exits 1", async () => {
  const { configPath, cleanup } = makeConfig({ tokenMode: 0o644 });
  try {
    const result = await waitForExit(configPath);
    assert.equal(result.code, 1);
  } finally {
    cleanup();
  }
});

test("host 0.0.0.0 exits 1", async () => {
  const { configPath, cleanup } = makeConfig({ host: "0.0.0.0" });
  try {
    const result = await waitForExit(configPath);
    assert.equal(result.code, 1);
  } finally {
    cleanup();
  }
});
