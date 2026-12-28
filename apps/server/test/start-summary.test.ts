// T51-08: the block that says where things stand when the Record role starts, and --check.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { createServer as createHttpServer } from "node:http";
import { createServer as createNetServer } from "node:net";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { RecordStore } from "../src/record/record.ts";
import { writeBackupMarker } from "../src/record/backup-marker.ts";
import { releaseName } from "../src/settings/release.ts";

const MAIN = fileURLToPath(new URL("../src/main.ts", import.meta.url));
const PACKAGE = fileURLToPath(new URL("../../../package.json", import.meta.url));
const LIMIT = 25_000;
const WAIT_MS = 20_000;
const PACKAGE_VERSION = String(JSON.parse(readFileSync(PACKAGE, "utf8")).version);

function cleanEnv(extra: Record<string, string> = {}): Record<string, string> {
  return { PATH: process.env.PATH ?? "", ...extra };
}

function tempRoot(t: { after: (fn: () => void) => void }): string {
  const root = mkdtempSync(join(tmpdir(), "agnti-start-summary-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

function runMain(env: Record<string, string>, args: string[] = []) {
  const child: ChildProcess = spawn(process.execPath, [MAIN, ...args], {
    env,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let out = "";
  let err = "";
  let closed = false;
  child.stdout!.on("data", (d: Buffer) => { out += d.toString(); });
  child.stderr!.on("data", (d: Buffer) => { err += d.toString(); });
  const exited = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve) => {
    child.on("close", (code, signal) => {
      closed = true;
      resolve({ code, signal });
    });
  });
  return { child, exited, output: () => out, errors: () => err, isClosed: () => closed };
}

function stripRuntimeWarnings(text: string): string {
  const lines = text.split(/\r?\n/);
  const kept: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (/^\(node:\d+\) \w*Warning: /.test(lines[i])) {
      if (lines[i + 1]?.startsWith("(Use ")) i++;
      continue;
    }
    kept.push(lines[i]);
  }
  return kept.join("\n");
}

test("runtime warning lines are removed from captured error output and other text is unchanged", () => {
  const warned = [
    "(node:1234) ExperimentalWarning: SQLite is an experimental feature and might change at any time",
    "(Use `node --trace-warnings ...` to show where the warning was created)",
    "Error: real reason",
    "",
  ].join("\n");
  assert.equal(stripRuntimeWarnings(warned), "Error: real reason\n");
  const plain = "Error: real reason\n";
  assert.equal(stripRuntimeWarnings(plain), plain);
});

function completeLines(text: string, closed: boolean): string[] {
  const lines = text.split(/\r?\n/);
  const last = lines.pop() ?? "";
  if (closed && last.length > 0) lines.push(last);
  return lines;
}

function waitForLines(
  r: ReturnType<typeof runMain>,
  which: "output" | "errors",
  patterns: RegExp[],
  ms = WAIT_MS,
): Promise<RegExpMatchArray[]> {
  const read = which === "output" ? r.output : r.errors;
  const describe = () => `stdout:\n${r.output() || "(empty)"}\nstderr:\n${r.errors() || "(empty)"}`;
  return new Promise((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let finished = false;
    const find = (closed: boolean): RegExpMatchArray[] | null => {
      const lines = completeLines(read(), closed);
      const matches: RegExpMatchArray[] = [];
      for (const re of patterns) {
        let found: RegExpMatchArray | null = null;
        for (const line of lines) {
          const m = re.exec(line);
          if (m) {
            found = m;
            break;
          }
        }
        if (!found) return null;
        matches.push(found);
      }
      return matches;
    };
    const cleanup = () => {
      if (timer !== undefined) clearTimeout(timer);
      r.child.stdout!.off("data", check);
      r.child.stderr!.off("data", check);
      r.child.off("close", onClose);
    };
    const resolveOnce = (matches: RegExpMatchArray[]) => {
      if (finished) return;
      finished = true;
      cleanup();
      resolve(matches);
    };
    const rejectOnce = (error: Error) => {
      if (finished) return;
      finished = true;
      cleanup();
      reject(error);
    };
    function check() {
      if (finished) return;
      const matches = find(false);
      if (matches) resolveOnce(matches);
    }
    function onClose() {
      if (finished) return;
      const matches = find(true);
      if (matches) resolveOnce(matches);
      else rejectOnce(new Error(`the child exited before every line matched ${patterns.join(", ")}; ${describe()}`));
    }
    const now = find(false);
    if (now) {
      resolve(now);
      return;
    }
    if (r.isClosed()) {
      const final = find(true);
      if (final) {
        resolve(final);
        return;
      }
      reject(new Error(`the child exited before every line matched ${patterns.join(", ")}; ${describe()}`));
      return;
    }
    r.child.stdout!.on("data", check);
    r.child.stderr!.on("data", check);
    r.child.once("close", onClose);
    timer = setTimeout(() => {
      rejectOnce(new Error(`timed out after ${ms} ms waiting for lines matching ${patterns.join(", ")}; ${describe()}`));
    }, ms);
    check();
  });
}

async function waitForLine(
  r: ReturnType<typeof runMain>,
  which: "output" | "errors",
  re: RegExp,
  ms = WAIT_MS,
): Promise<string> {
  const matches = await waitForLines(r, which, [re], ms);
  return matches[0][0];
}

function assertNoStack(text: string): void {
  for (const line of text.split(/\r?\n/)) {
    assert.equal(/^\s*at\s/.test(line), false, `stack trace line in output: ${line}`);
  }
}

function killChild(child: ChildProcess): void {
  if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
}

async function stopCleanly(r: ReturnType<typeof runMain>): Promise<void> {
  r.child.kill("SIGTERM");
  const res = await r.exited;
  assert.equal(res.code, 0, r.errors());
}

function seedRecord(data: string, texts: string[]): void {
  mkdirSync(data, { recursive: true });
  const store = new RecordStore({ path: join(data, "record.sqlite") });
  try {
    const source = store.addSource({
      kind: "conversation",
      title: "Chat note",
      locator: "thread/1#m1",
      content: "Made-up notes.",
    });
    for (const text of texts) {
      store.save({
        kind: "note",
        text,
        origin: "said",
        sourceId: source,
        passage: text,
      });
    }
  } finally {
    store.close();
  }
}

function writeProfile(folder: string, id: string, lane: "research" | "build"): void {
  writeFileSync(join(folder, `${id}.json`), JSON.stringify({
    profileVersion: 1,
    id,
    role: lane === "research" ? "Researcher" : "Builder",
    lane,
    adapter: "local-worker",
    model: null,
    budgetPence: 0,
    timeLimitSeconds: 300,
    mayAskFor: [],
  }));
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createNetServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}

test("starting prints the six plain lines after the address and sign-in lines", { timeout: LIMIT }, async (t) => {
  const root = tempRoot(t);
  const data = join(root, "data");
  const r = runMain(cleanEnv({
    AGNTI_DATA_DIR: data,
    AGNTI_PORT: "0",
    AGNTI_RELEASE: "2026.12.25",
  }));
  try {
    await waitForLines(r, "output", [
      /^AGNTI is running at http:\/\/127\.0\.0\.1:\d+$/,
      /^Sign-in code: in .*sign-in-code\.txt$/,
      /^Version: 2026\.12\.25$/,
      /^Record: sound, 0 items$/,
      /^Chat model: not set$/,
      /^Workers: none$/,
      /^Last backup: none yet$/,
      /^Settings: 0 problems$/,
    ]);
    const lines = completeLines(r.output(), false);
    const at = (re: RegExp): number => lines.findIndex((line) => re.test(line));
    const running = at(/^AGNTI is running at /);
    const signIn = at(/^Sign-in code: in /);
    const version = at(/^Version: /);
    const backup = at(/^Last backup: /);
    const settings = at(/^Settings: /);
    assert.ok(running >= 0 && signIn > running && version > signIn, lines.join("\n"));
    assert.ok(backup > version && settings > backup, lines.join("\n"));
    const block = lines.slice(version, settings + 1);
    assert.equal(block.length, 6);
    assert.ok(block.length <= 8);
    assertNoStack(r.errors());
    await stopCleanly(r);
  } finally {
    killChild(r.child);
  }
});

test("the block counts current items and names the last backup from the marker", { timeout: LIMIT }, async (t) => {
  const root = tempRoot(t);
  const data = join(root, "data");
  seedRecord(data, ["Use cedar cladding.", "Order the oak bench."]);
  const backupTime = new Date(Date.now() - 60_000).toISOString();
  assert.equal(writeBackupMarker(data, {
    time: backupTime,
    file: "record-backup.sqlite",
    bytes: 2048,
  }), true);
  const r = runMain(cleanEnv({ AGNTI_DATA_DIR: data, AGNTI_PORT: "0" }));
  try {
    await waitForLines(r, "output", [
      /^AGNTI is running at /,
      /^Record: sound, 2 items$/,
      new RegExp(`^Last backup: ${backupTime.replace(/[.]/g, "\\.")}$`),
    ]);
    assertNoStack(r.errors());
    await stopCleanly(r);
  } finally {
    killChild(r.child);
  }
});

test("an answering chat model and worker profiles are named in the block", { timeout: LIMIT }, async (t) => {
  const root = tempRoot(t);
  const data = join(root, "data");
  const workers = join(root, "workers");
  mkdirSync(workers);
  writeProfile(workers, "alpha-worker", "build");
  writeProfile(workers, "zeta-worker", "research");
  const model = createHttpServer((req, res) => {
    req.resume();
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end("{\"data\":[]}");
  });
  await new Promise<void>((resolve, reject) => {
    model.once("error", reject);
    model.listen(0, "127.0.0.1", () => resolve());
  });
  t.after(() => new Promise<void>((resolve) => {
    model.close(() => resolve());
    model.closeAllConnections();
  }));
  const address = model.address();
  const modelPort = typeof address === "object" && address ? address.port : 0;
  const r = runMain(cleanEnv({
    AGNTI_DATA_DIR: data,
    AGNTI_PORT: "0",
    AGNTI_MODEL: "local-chat-model",
    AGNTI_MODEL_URL: `http://127.0.0.1:${modelPort}`,
    AGNTI_WORKERS: workers,
  }));
  try {
    await waitForLines(r, "output", [
      /^AGNTI is running at /,
      /^Chat model: local-chat-model answering$/,
      /^Workers: 2 workers$/,
      /^Settings: 0 problems$/,
    ]);
    assertNoStack(r.errors());
    await stopCleanly(r);
  } finally {
    killChild(r.child);
  }
});

test("an unreachable chat model is said within the two-second check and the server starts", { timeout: LIMIT }, async (t) => {
  const root = tempRoot(t);
  const data = join(root, "data");
  const silent = createHttpServer(() => {
    // Accept the request and never answer; the summary must stop waiting.
  });
  await new Promise<void>((resolve, reject) => {
    silent.once("error", reject);
    silent.listen(0, "127.0.0.1", () => resolve());
  });
  t.after(() => new Promise<void>((resolve) => {
    silent.close(() => resolve());
    silent.closeAllConnections();
  }));
  const address = silent.address();
  const silentPort = typeof address === "object" && address ? address.port : 0;
  const r = runMain(cleanEnv({
    AGNTI_DATA_DIR: data,
    AGNTI_PORT: "0",
    AGNTI_MODEL: "slow-model",
    AGNTI_MODEL_URL: `http://127.0.0.1:${silentPort}`,
  }));
  try {
    const running = await waitForLine(r, "output", /^AGNTI is running at (http:\/\/127\.0\.0\.1:\d+)$/);
    await waitForLine(r, "output", /^Chat model: not reachable \(slow-model\)$/, 6000);
    const url = /^AGNTI is running at (http:\/\/127\.0\.0\.1:\d+)$/.exec(running)![1];
    const health = await fetch(`${url}/api/health`);
    assert.equal(health.status, 200);
    assertNoStack(r.errors());
    await stopCleanly(r);
  } finally {
    killChild(r.child);
  }
});

test("a bad setting shows how many problems there are and says run the doctor", { timeout: LIMIT }, async (t) => {
  const root = tempRoot(t);
  const data = join(root, "data");
  const r = runMain(cleanEnv({
    AGNTI_DATA_DIR: data,
    AGNTI_PORT: "0",
    AGNTI_CONTEXT_WORDS: "many",
  }));
  try {
    await waitForLines(r, "output", [
      /^AGNTI is running at /,
      /^Settings: 1 problem; run npm run doctor$/,
    ]);
    assert.equal(r.output().includes("many"), false);
    assertNoStack(r.errors());
    await stopCleanly(r);
  } finally {
    killChild(r.child);
  }
});

test("--check prints the same block, exits 0 and does not listen or make a folder", { timeout: LIMIT }, async (t) => {
  const root = tempRoot(t);
  const data = join(root, "data");
  const result = spawnSync(process.execPath, [MAIN, "--check"], {
    encoding: "utf8",
    env: cleanEnv({
      AGNTI_DATA_DIR: data,
      AGNTI_PORT: "0",
      AGNTI_RELEASE: "2026.12.25",
    }),
    timeout: 30_000,
  });
  assert.equal(result.error, undefined);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(stripRuntimeWarnings(result.stderr), "");
  const lines = result.stdout.split("\n").filter(Boolean);
  assert.equal(lines.length, 6);
  assert.equal(lines[0], "Version: 2026.12.25");
  assert.equal(lines[1], "Record: sound, 0 items");
  assert.equal(lines[2], "Chat model: not set");
  assert.equal(lines[3], "Workers: none");
  assert.equal(lines[4], "Last backup: none yet");
  assert.equal(lines[5], "Settings: 0 problems");
  assert.equal(result.stdout.includes("AGNTI is running at"), false);
  assert.equal(existsSync(data), false);
  assertNoStack(result.stderr);
});

test("--check exits 1 with the reason first when the data folder is not set", { timeout: LIMIT }, () => {
  const result = spawnSync(process.execPath, [MAIN, "--check"], {
    encoding: "utf8",
    env: cleanEnv({ AGNTI_PORT: "0" }),
    timeout: 30_000,
  });
  assert.equal(result.error, undefined);
  assert.equal(result.status, 1, result.stderr);
  assert.match(stripRuntimeWarnings(result.stderr).split(/\r?\n/)[0] ?? "", /Set AGNTI_DATA_DIR to a folder outside every repository/);
  // A release puts a VERSION file at the repository's root, so the line is that name when it is there.
  const expected = releaseName({}, dirname(PACKAGE)) ?? PACKAGE_VERSION;
  assert.equal(result.stdout.split(/\r?\n/)[0], `Version: ${expected}`);
  assert.equal(result.stdout.includes("AGNTI is running at"), false);
  assert.match(result.stdout, /^Record: has a problem /m);
  assertNoStack(result.stderr);
});

test("--check exits 1 with the reason first for a record from a newer version", { timeout: LIMIT }, (t) => {
  const root = tempRoot(t);
  const data = join(root, "data");
  mkdirSync(data);
  const db = new DatabaseSync(join(data, "record.sqlite"));
  try {
    db.exec("PRAGMA user_version = 999");
  } finally {
    db.close();
  }
  const checked = spawnSync(process.execPath, [MAIN, "--check"], {
    encoding: "utf8",
    env: cleanEnv({ AGNTI_DATA_DIR: data, AGNTI_PORT: "0" }),
    timeout: 30_000,
  });
  assert.equal(checked.error, undefined);
  assert.equal(checked.status, 1, checked.stderr);
  assert.match(stripRuntimeWarnings(checked.stderr).split(/\r?\n/)[0] ?? "", /newer AGNTI \(schema 999/);
  assert.match(checked.stdout, /^Record: has a problem /m);
  assertNoStack(checked.stderr);
});

test("--check exits 1 with the reason first when the port is in use", { timeout: LIMIT }, async (t) => {
  const root = tempRoot(t);
  const data = join(root, "data");
  const port = await freePort();
  const blocker = createNetServer();
  await new Promise<void>((resolve, reject) => {
    blocker.once("error", reject);
    blocker.listen(port, "127.0.0.1", () => resolve());
  });
  t.after(() => new Promise<void>((resolve) => blocker.close(() => resolve())));
  const result = spawnSync(process.execPath, [MAIN, "--check"], {
    encoding: "utf8",
    env: cleanEnv({ AGNTI_DATA_DIR: data, AGNTI_PORT: String(port) }),
    timeout: 30_000,
  });
  assert.equal(result.error, undefined);
  assert.equal(result.status, 1, result.stderr);
  assert.match(stripRuntimeWarnings(result.stderr).split(/\r?\n/)[0] ?? "", /already in use/);
  assert.match(result.stderr, /AGNTI_PORT to a free port/);
  assert.equal(result.stdout.includes("AGNTI is running at"), false);
  assertNoStack(result.stderr);
});
