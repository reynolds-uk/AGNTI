// Edge tests for the one-command trial with an invented record.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { connect, createServer } from "node:net";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { startTryIt, thingsToTry } from "./try-it.mjs";

const TOOL = fileURLToPath(new URL("./try-it.mjs", import.meta.url));
const ROOT = fileURLToPath(new URL("..", import.meta.url));

function isolated(t) {
  const dir = mkdtempSync(join(tmpdir(), "agnti-edges-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function tryFolders(dir) {
  return readdirSync(dir).filter((name) => name.startsWith("agnti-try-it-"));
}

function withTmpDir(dir, fn) {
  const saved = process.env.TMPDIR;
  process.env.TMPDIR = dir;
  return Promise.resolve().then(fn).finally(() => {
    if (saved === undefined) delete process.env.TMPDIR;
    else process.env.TMPDIR = saved;
  });
}

const COMMAND_LIMIT_MS = 30_000;

function timedOut(what) {
  const error = new Error(`${what} timed out after ${COMMAND_LIMIT_MS} ms`);
  error.code = "ETIMEDOUT";
  return error;
}

function cli(args, tmp, extraEnv = {}) {
  const result = spawnSync(process.execPath, [TOOL, ...args], {
    encoding: "utf8",
    env: { ...process.env, TMPDIR: tmp, ...extraEnv },
    timeout: COMMAND_LIMIT_MS,
  });
  if (result.error?.code === "ETIMEDOUT" || result.signal === "SIGTERM") {
    throw timedOut("the try-it command");
  }
  if (result.error) throw result.error;
  return result;
}

function holdPort() {
  return new Promise((ok, fail) => {
    const server = createServer();
    server.once("error", fail);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      ok({ port, close: () => new Promise((done) => server.close(done)) });
    });
  });
}

function freePort() {
  return new Promise((ok, fail) => {
    const server = createServer();
    server.once("error", fail);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => ok(port));
    });
  });
}

function completeLines(text) {
  const lines = text.split(/\r?\n/);
  lines.pop();
  return lines;
}

async function waitForHealth(url) {
  const response = await fetch(`${url}/api/health`, {
    signal: AbortSignal.timeout(2000),
  });
  await response.arrayBuffer();
  if (!response.ok) throw new Error(`health answered ${response.status}`);
}

function gitStatus() {
  try {
    return execFileSync("git", ["status", "--porcelain"], {
      cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: COMMAND_LIMIT_MS,
    });
  } catch (error) {
    if (error?.code === "ETIMEDOUT" || error?.signal === "SIGTERM") throw timedOut("git status");
    throw error;
  }
}

// Starts the command, waits for it to be serving, then sends Ctrl-C after its printed lines.
function startCli(args, tmp, extraEnv = {}) {
  return new Promise((ok, fail) => {
    const child = spawn(process.execPath, [TOOL, ...args], {
      env: { ...process.env, TMPDIR: tmp, ...extraEnv },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    let settled = false;
    let closed = false;
    let signalling = false;
    const failOnce = (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fail(error);
    };
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      failOnce(timedOut("the try-it command"));
    }, COMMAND_LIMIT_MS);
    const stop = async () => {
      if (signalling || settled || closed) return;
      signalling = true;
      const match = completeLines(stdout)
        .map((line) => line.match(/^Open (http:\/\/127\.0\.0\.1:\d+)$/))
        .find(Boolean);
      if (!match) return;
      try {
        await waitForHealth(match[1]);
      } catch (error) {
        failOnce(error instanceof Error ? error : new Error(String(error)));
        return;
      }
      if (settled || closed) return;
      child.kill("SIGINT");
    };
    const ready = () => {
      const lines = completeLines(stdout);
      return lines.some((line) => /^Open http:\/\/127\.0\.0\.1:\d+$/.test(line))
        && lines.some((line) => /^Sign in with (?:code: |the code in the temporary folder)/.test(line))
        && lines.some((line) => line === "Ctrl-C stops it and removes the folder")
        && lines.some((line) => line === "Things to try")
        && lines.includes(`- ${thingsToTry().at(-1)}`);
    };
    const finish = (status, signal) => {
      closed = true;
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      ok({ status, signal, stdout, stderr });
    };
    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString("utf8");
      if (ready()) void stop();
    });
    child.stderr.on("data", (chunk) => { stderr += chunk.toString("utf8"); });
    child.on("error", (error) => { failOnce(error); });
    child.on("close", finish);
  });
}

// Fault: a busy port reached the server's unhandled listen error and left its folder behind.
test("a port already in use gives a plain message, exit 1 and no leftover folder", async (t) => {
  const tmp = isolated(t);
  const web = isolated(t);
  const held = await holdPort();
  try {
    const result = cli(["--port", String(held.port)], tmp, { TRY_IT_WEB_DIST: web });
    assert.equal(result.status, 1, result.stderr);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /^port \d+ is already in use\n$/);
    assert.deepEqual(readdirSync(tmp), []);
  } finally {
    await held.close();
  }
});

test("--port with a word is refused", (t) => {
  const tmp = isolated(t);
  const result = cli(["--port", "abc"], tmp);
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /--port must be a whole number from 1 to 65535/);
  assert.deepEqual(readdirSync(tmp), []);
});

// Fault: --port 0 was accepted and silently picked a system port.
test("--port 0 is refused", (t) => {
  const tmp = isolated(t);
  const result = cli(["--port", "0"], tmp);
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /--port must be a whole number from 1 to 65535/);
  assert.deepEqual(readdirSync(tmp), []);
});

test("--port=0 is refused", (t) => {
  const tmp = isolated(t);
  const result = cli(["--port=0"], tmp);
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /--port must be a whole number from 1 to 65535/);
  assert.deepEqual(readdirSync(tmp), []);
});

test("--port 70000 is refused", (t) => {
  const tmp = isolated(t);
  const result = cli(["--port", "70000"], tmp);
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /--port must be a whole number from 1 to 65535/);
  assert.deepEqual(readdirSync(tmp), []);
});

test("--port -1 is refused", (t) => {
  const tmp = isolated(t);
  const result = cli(["--port", "-1"], tmp);
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /--port must be a whole number from 1 to 65535/);
  assert.deepEqual(readdirSync(tmp), []);
});

test("other malformed --port values are refused", (t) => {
  const tmp = isolated(t);
  for (const args of [["--port=word"], ["--port=-5"], ["--port=70000"], ["--port", "4517.5"]]) {
    const result = cli(args, tmp);
    assert.equal(result.status, 1, `${args.join(" ")}: ${result.stderr}`);
    assert.match(result.stderr, /--port must be a whole number from 1 to 65535/);
    assert.deepEqual(readdirSync(tmp), []);
  }
});

test("a missing web build is refused before any folder is made", (t) => {
  const tmp = isolated(t);
  const missing = join(tmp, "no-web-dist");
  const result = cli([], tmp, { TRY_IT_WEB_DIST: missing });
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /Run npm run build:web first/);
  assert.deepEqual(readdirSync(tmp), []);
});

test("a missing sample pack folder fails cleanly and removes the folder", async (t) => {
  const tmp = isolated(t);
  const web = isolated(t);
  const missing = join(tmp, "no-pack");
  const result = cli(["--port", String(await freePort())], tmp, { TRY_IT_PACK_DIR: missing, TRY_IT_WEB_DIST: web });
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /the pack has no readable pack.json/);
  assert.deepEqual(tryFolders(tmp), []);
  await assert.rejects(
    () => withTmpDir(tmp, () => startTryIt({ packDir: missing })),
    /the pack has no readable pack.json/,
  );
  assert.deepEqual(tryFolders(tmp), []);
});

test("a broken pack.json fails cleanly and removes the folder", async (t) => {
  const tmp = isolated(t);
  const web = isolated(t);
  const pack = join(tmp, "broken-pack");
  mkdirSync(pack);
  writeFileSync(join(pack, "pack.json"), "{not json");
  const result = cli(["--port", String(await freePort())], tmp, { TRY_IT_PACK_DIR: pack, TRY_IT_WEB_DIST: web });
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /pack.json is not valid JSON/);
  assert.deepEqual(tryFolders(tmp), []);
  await assert.rejects(
    () => withTmpDir(tmp, () => startTryIt({ packDir: pack })),
    /pack.json is not valid JSON/,
  );
  assert.deepEqual(tryFolders(tmp), []);
});

test("stopping twice resolves and removes the folder once", async (t) => {
  const tmp = isolated(t);
  const running = await withTmpDir(tmp, () => startTryIt());
  const dir = running.dataDir;
  try {
    assert.ok(existsSync(dir));
    await Promise.all([running.stop(), running.stop()]);
    assert.equal(existsSync(dir), false);
    await running.stop();
    assert.deepEqual(tryFolders(tmp), []);
  } finally {
    await running.stop();
  }
});

test("stopping while a request is in flight finishes promptly", async (t) => {
  const tmp = isolated(t);
  const running = await withTmpDir(tmp, () => startTryIt());
  const port = Number(new URL(running.url).port);
  const dir = running.dataDir;
  const socket = connect(port, "127.0.0.1");
  try {
    await new Promise((ok, fail) => {
      socket.once("connect", ok);
      socket.once("error", fail);
    });
    // Incomplete headers: the server holds this request open.
    socket.write("GET /api/health HTTP/1.1\r\nHost: 127.0.0.1\r\n");
    await new Promise((ok) => setTimeout(ok, 30));
    await running.stop();
    assert.equal(existsSync(dir), false);
  } finally {
    socket.destroy();
    await running.stop();
  }
});

test("two copies started at once use different ports and different folders", async (t) => {
  const tmp = isolated(t);
  let pair = null;
  try {
    pair = await withTmpDir(tmp, () => Promise.all([startTryIt(), startTryIt()]));
    const [a, b] = pair;
    assert.notEqual(a.dataDir, b.dataDir);
    assert.notEqual(new URL(a.url).port, new URL(b.url).port);
    for (const running of pair) {
      const response = await fetch(`${running.url}/api/health`);
      assert.equal(response.status, 200);
    }
  } finally {
    if (pair) await Promise.all(pair.map((running) => running.stop()));
  }
  assert.deepEqual(tryFolders(tmp), []);
});

test("the temporary folder is removed after a stop", async (t) => {
  const tmp = isolated(t);
  const running = await withTmpDir(tmp, () => startTryIt());
  const dir = running.dataDir;
  assert.ok(dir.startsWith(tmp));
  assert.ok(existsSync(dir));
  await running.stop();
  assert.equal(existsSync(dir), false);
  assert.deepEqual(readdirSync(tmp), []);
});

test("the temporary folder is removed after a failed start", async (t) => {
  const tmp = isolated(t);
  await assert.rejects(
    () => withTmpDir(tmp, () => startTryIt({ model: "some-model", modelUrl: "http://example.test:11434" })),
    /this machine/,
  );
  assert.deepEqual(readdirSync(tmp), []);
});

test("nothing is written inside the repository", async (t) => {
  const tmp = isolated(t);
  const web = isolated(t);
  let before;
  try {
    before = gitStatus();
  } catch (error) {
    if (error?.code === "ETIMEDOUT") throw error;
    t.skip("git is not available here");
    return;
  }
  const port = await freePort();
  const run = await startCli(["--port", String(port)], tmp, { TRY_IT_WEB_DIST: web });
  assert.equal(run.status, 0, run.stderr);
  const after = gitStatus();
  assert.equal(after, before);
  assert.deepEqual(readdirSync(tmp), []);
});

// Fault: the fallback sign-in line printed a path, which could sit inside the home folder.
test("the printed lines hold no path of the home folder", async (t) => {
  const tmp = isolated(t);
  const web = isolated(t);
  const port = await freePort();
  const result = await startCli(["--port", String(port)], tmp, { TRY_IT_WEB_DIST: web });
  assert.equal(result.status, 0, result.stderr);
  const lines = result.stdout.split("\n").filter(Boolean);
  assert.equal(lines.length, 4 + thingsToTry().length);
  assert.equal(lines[0], `Open http://127.0.0.1:${port}`);
  assert.match(lines[1], /^Sign in with code: [A-Z0-9-]+$/);
  assert.equal(lines[2], "Ctrl-C stops it and removes the folder");
  assert.equal(lines[3], "Things to try");
  assert.deepEqual(lines.slice(4), thingsToTry().map((line) => `- ${line}`));
  assert.ok(lines.includes('- Account sheet, "Factory", then open a change under "Waiting to be applied" for "Review a change"'));
  const home = homedir();
  for (const line of lines) {
    assert.equal(line.includes(home), false, `home folder path in: ${line}`);
  }
  assert.deepEqual(readdirSync(tmp), []);
});

test("--model without --model-url is refused", (t) => {
  const tmp = isolated(t);
  const result = cli(["--model", "some-model"], tmp);
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /pass both --model-url and --model/);
  const opposite = cli(["--model-url", "http://127.0.0.1:11434"], tmp);
  assert.equal(opposite.status, 1, opposite.stderr);
  assert.match(opposite.stderr, /pass both --model-url and --model/);
  assert.deepEqual(readdirSync(tmp), []);
});

test("a local model address is accepted", async (t) => {
  const tmp = isolated(t);
  const web = isolated(t);
  const port = await freePort();
  const result = await startCli(
    ["--port", String(port), "--model-url", "http://127.0.0.1:11434", "--model", "some-model"],
    tmp,
    { TRY_IT_WEB_DIST: web },
  );
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.split("\n").filter(Boolean).length, 4 + thingsToTry().length);
  assert.deepEqual(readdirSync(tmp), []);
});
