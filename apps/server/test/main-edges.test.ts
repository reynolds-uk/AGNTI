import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";

const MAIN = fileURLToPath(new URL("../src/main.ts", import.meta.url));
const DIST = fileURLToPath(new URL("../../web/dist", import.meta.url));
const LIMIT = 25_000;
const WAIT_MS = 20_000;

function cleanEnv(extra: Record<string, string> = {}): Record<string, string> {
  return { PATH: process.env.PATH ?? "", ...extra };
}

function tempRoot(): string {
  return mkdtempSync(join(tmpdir(), "agnti-main-edges-"));
}

function runMain(env: Record<string, string>) {
  const child: ChildProcess = spawn(process.execPath, [MAIN], {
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
): Promise<RegExpMatchArray> {
  const matches = await waitForLines(r, which, [re], ms);
  return matches[0];
}

function assertNoStack(text: string): void {
  for (const line of text.split(/\r?\n/)) {
    assert.equal(/^\s*at\s/.test(line), false, `stack trace line in output: ${line}`);
  }
}

function killChild(child: ChildProcess): void {
  if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
}

async function waitRunning(r: ReturnType<typeof runMain>): Promise<string> {
  const m = await waitForLine(r, "output", /^AGNTI is running at (http:\/\/[^\s]+)$/);
  return m[1];
}

async function checkHealth(url: string): Promise<void> {
  const res = await fetch(`${url}/api/health`);
  assert.equal(res.status, 200);
  const body = await res.json() as { ok?: boolean };
  assert.equal(body.ok, true);
}

async function stopCleanly(r: ReturnType<typeof runMain>): Promise<void> {
  r.child.kill("SIGTERM");
  const res = await withTimeout(r.exited, 5000, "SIGTERM shutdown");
  assert.equal(res.code, 0);
}

test("without AGNTI_DATA_DIR it exits 1 with a plain sentence and no stack", { timeout: LIMIT }, async () => {
  const r = runMain(cleanEnv());
  try {
    const res = await withTimeout(r.exited, 10_000, "main.ts without AGNTI_DATA_DIR");
    assert.notEqual(res.code, 0);
    assert.match(r.errors(), /Set AGNTI_DATA_DIR to a folder outside every repository/);
    assertNoStack(r.errors());
  } finally {
    killChild(r.child);
  }
});

test("a data folder that does not exist is created and the server starts", { timeout: LIMIT }, async () => {
  const root = tempRoot();
  const data = join(root, "missing", "data");
  const r = runMain(cleanEnv({ AGNTI_DATA_DIR: data, AGNTI_PORT: "0" }));
  try {
    const url = await waitRunning(r);
    assert.equal(existsSync(data), true);
    await checkHealth(url);
    await stopCleanly(r);
  } finally {
    killChild(r.child);
    rmSync(root, { recursive: true, force: true });
  }
});

test("a data folder that is a file is refused with a plain sentence", { timeout: LIMIT }, async () => {
  const root = tempRoot();
  const file = join(root, "not-a-folder");
  writeFileSync(file, "not a folder");
  const r = runMain(cleanEnv({ AGNTI_DATA_DIR: file, AGNTI_PORT: "0" }));
  try {
    const res = await withTimeout(r.exited, 10_000, "main.ts with a data file");
    assert.notEqual(res.code, 0);
    assert.match(r.errors(), /not a folder/);
    assert.match(r.errors(), /Set AGNTI_DATA_DIR/);
    assertNoStack(r.errors());
  } finally {
    killChild(r.child);
    rmSync(root, { recursive: true, force: true });
  }
});

test("a data folder that cannot be written is refused with a plain sentence", { timeout: LIMIT }, async () => {
  const root = tempRoot();
  const data = join(root, "data");
  mkdirSync(data);
  chmodSync(data, 0o500);
  const r = runMain(cleanEnv({ AGNTI_DATA_DIR: data, AGNTI_PORT: "0" }));
  try {
    const res = await withTimeout(r.exited, 10_000, "main.ts with an unwritable folder");
    assert.notEqual(res.code, 0);
    assert.match(r.errors(), /data folder cannot be written/);
    assert.match(r.errors(), /folder you can write to/);
    assertNoStack(r.errors());
  } finally {
    killChild(r.child);
    chmodSync(data, 0o700);
    rmSync(root, { recursive: true, force: true });
  }
});

test("a port that is a word is refused with a plain sentence", { timeout: LIMIT }, async () => {
  const root = tempRoot();
  const data = join(root, "data");
  const r = runMain(cleanEnv({ AGNTI_DATA_DIR: data, AGNTI_PORT: "many" }));
  try {
    const res = await withTimeout(r.exited, 10_000, "main.ts with a word port");
    assert.notEqual(res.code, 0);
    assert.match(r.errors(), /AGNTI_PORT must be a whole number/);
    assert.match(r.errors(), /free port/);
    assertNoStack(r.errors());
  } finally {
    killChild(r.child);
    rmSync(root, { recursive: true, force: true });
  }
});

test("a port above 65535 is refused with a plain sentence", { timeout: LIMIT }, async () => {
  const root = tempRoot();
  const data = join(root, "data");
  const r = runMain(cleanEnv({ AGNTI_DATA_DIR: data, AGNTI_PORT: "70000" }));
  try {
    const res = await withTimeout(r.exited, 10_000, "main.ts with port 70000");
    assert.notEqual(res.code, 0);
    assert.match(r.errors(), /AGNTI_PORT must be a whole number from 1 to 65535/);
    assert.match(r.errors(), /free port/);
    assertNoStack(r.errors());
  } finally {
    killChild(r.child);
    rmSync(root, { recursive: true, force: true });
  }
});

test("port 0 picks a free port and the server answers health", { timeout: LIMIT }, async () => {
  const root = tempRoot();
  const data = join(root, "data");
  const r = runMain(cleanEnv({ AGNTI_DATA_DIR: data, AGNTI_PORT: "0" }));
  try {
    const url = await waitRunning(r);
    const picked = new URL(url).port;
    assert.notEqual(picked, "0");
    assert.ok(Number(picked) >= 1 && Number(picked) <= 65535);
    await checkHealth(url);
    await stopCleanly(r);
  } finally {
    killChild(r.child);
    rmSync(root, { recursive: true, force: true });
  }
});

test("a port already in use is refused with a plain sentence", { timeout: LIMIT }, async () => {
  const root = tempRoot();
  const data = join(root, "data");
  const blocker = createServer();
  await new Promise<void>((ok, fail) => {
    blocker.once("error", fail);
    blocker.listen(0, "127.0.0.1", () => ok());
  });
  const address = blocker.address();
  assert.ok(address && typeof address === "object");
  const r = runMain(cleanEnv({ AGNTI_DATA_DIR: data, AGNTI_PORT: String(address.port) }));
  try {
    const res = await withTimeout(r.exited, 10_000, "main.ts on a busy port");
    assert.notEqual(res.code, 0);
    assert.match(r.errors(), /already in use/);
    assert.match(r.errors(), /AGNTI_PORT to a free port/);
    assertNoStack(r.errors());
  } finally {
    killChild(r.child);
    await new Promise<void>((ok) => blocker.close(() => ok()));
    rmSync(root, { recursive: true, force: true });
  }
});

test("a record from a newer schema is refused with a plain sentence and no stack", { timeout: LIMIT }, async () => {
  const root = tempRoot();
  const data = join(root, "data");
  mkdirSync(data);
  const db = new DatabaseSync(join(data, "record.sqlite"));
  db.exec("PRAGMA user_version = 999");
  db.close();
  const r = runMain(cleanEnv({ AGNTI_DATA_DIR: data, AGNTI_PORT: "0" }));
  try {
    const res = await withTimeout(r.exited, 10_000, "main.ts with a newer record");
    assert.notEqual(res.code, 0);
    assert.match(r.errors(), /newer AGNTI \(schema 999/);
    assert.match(r.errors(), /Use that version or a newer one/);
    assertNoStack(r.errors());
  } finally {
    killChild(r.child);
    rmSync(root, { recursive: true, force: true });
  }
});

test("a model address that is not an address keeps the server up and says chat is off", { timeout: LIMIT }, async () => {
  const root = tempRoot();
  const data = join(root, "data");
  const r = runMain(cleanEnv({
    AGNTI_DATA_DIR: data,
    AGNTI_PORT: "0",
    AGNTI_MODEL: "small-local",
    AGNTI_MODEL_URL: "not an address",
  }));
  try {
    const url = await waitRunning(r);
    const chatOff = (await waitForLine(r, "errors", /^chat off: .*$/))[0];
    await checkHealth(url);
    assert.match(chatOff, /chat off: AGNTI_MODEL_URL is not a web address/);
    assert.match(chatOff, /Use http:\/\/127\.0\.0\.1:<port>/);
    assert.equal(r.errors().includes("not an address"), false);
    assertNoStack(r.errors());

    const code = readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();
    const signIn = await fetch(`${url}/api/session`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-AGNTI": "1" },
      body: JSON.stringify({ code }),
    });
    assert.equal(signIn.status, 200);
    const cookie = signIn.headers.get("set-cookie")!.split(";")[0];
    const chat = await fetch(`${url}/api/chat`, { headers: { cookie } });
    assert.equal(chat.status, 200);
    const body = await chat.json() as { on?: boolean; reason?: string };
    assert.equal(body.on, false);
    assert.match(body.reason ?? "", /AGNTI_MODEL_URL/);
    await stopCleanly(r);
  } finally {
    killChild(r.child);
    rmSync(root, { recursive: true, force: true });
  }
});

test("a missing web app folder still starts and says the pages are not there", { timeout: LIMIT }, async (t) => {
  if (existsSync(DIST)) {
    t.skip("the web app is built in this checkout");
    return;
  }
  const root = tempRoot();
  const data = join(root, "data");
  const r = runMain(cleanEnv({ AGNTI_DATA_DIR: data, AGNTI_PORT: "0" }));
  try {
    const url = await waitRunning(r);
    const buildLine = (await waitForLine(r, "output", /^.*pages are not there.*$/))[0];
    assert.match(buildLine, /Run: npm run build:web/);
    await checkHealth(url);
    const page = await fetch(`${url}/`);
    assert.equal(page.status, 404);
    assert.match(await page.text(), /not built|pages are not there|build:web/);
    assertNoStack(r.errors());
    await stopCleanly(r);
  } finally {
    killChild(r.child);
    rmSync(root, { recursive: true, force: true });
  }
});

test("with every setting good it starts, answers health and stops cleanly on SIGTERM", { timeout: LIMIT }, async () => {
  const root = tempRoot();
  const data = join(root, "data");
  const workers = join(root, "workers");
  mkdirSync(workers);
  const r = runMain(cleanEnv({
    AGNTI_DATA_DIR: data,
    AGNTI_HOST: "127.0.0.1",
    AGNTI_PORT: "0",
    AGNTI_SECURE: "1",
    AGNTI_ORIGINS: "https://notes.test",
    AGNTI_RP_ID: "notes.test",
    AGNTI_RELEASE: "test-release",
    AGNTI_WORKERS: workers,
    AGNTI_FACTORY_FILE: join(root, "factory.json"),
  }));
  try {
    const [running, signIn] = await waitForLines(r, "output", [
      /^AGNTI is running at (http:\/\/[^\s]+)$/,
      /^Sign-in code: in .*$/,
    ]);
    const url = running[1];
    assert.match(signIn[0], /^Sign-in code: in /);
    await checkHealth(url);
    await stopCleanly(r);
    assertNoStack(r.errors());
  } finally {
    killChild(r.child);
    rmSync(root, { recursive: true, force: true });
  }
});

test("a helper link setting error never prints the token path value", { timeout: LIMIT }, async () => {
  const root = tempRoot();
  const data = join(root, "data");
  const tokenPath = join(root, "helper-token-file");
  const r = runMain(cleanEnv({
    AGNTI_DATA_DIR: data,
    AGNTI_PORT: "0",
    AGNTI_HELPER_URL: "https://helper.test",
    AGNTI_HELPER_TOKEN_PATH: tokenPath,
    AGNTI_HELPER_EVERY_MS: "60000",
    AGNTI_HELPER_MAX_RUNNING: "1",
    AGNTI_ENGINE_RESEARCH: "research-one",
    AGNTI_ENGINE_BUILD: "build-one",
    AGNTI_ENGINE_VERSION: "1.0.0",
    AGNTI_JOB_MODELS: "model-one",
    AGNTI_JOB_TIME_LIMIT_S: "60",
  }));
  try {
    const url = await waitRunning(r);
    const helperOff = (await waitForLine(r, "errors", /^helper link off: .*$/))[0];
    assert.equal(helperOff.includes(tokenPath), false);
    assert.equal(r.errors().includes(tokenPath), false);
    assert.equal(r.output().includes(tokenPath), false);
    assertNoStack(r.errors());
    await checkHealth(url);
    await stopCleanly(r);
  } finally {
    killChild(r.child);
    rmSync(root, { recursive: true, force: true });
  }
});
