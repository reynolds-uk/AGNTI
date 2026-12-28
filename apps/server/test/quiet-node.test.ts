import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { RecordStore } from "../src/record/record.ts";
import { FeedbackStore } from "../src/record/feedback.ts";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const TRY_IT = join(ROOT, "tools", "try-it.mjs");
const BACKUP = join(ROOT, "apps", "server", "src", "record", "backup-cli.ts");
const RESTORE = join(ROOT, "apps", "server", "src", "record", "restore-cli.ts");
const FEEDBACK = join(ROOT, "apps", "server", "src", "record", "feedback-cli.ts");
const PACK = join(ROOT, "apps", "server", "src", "packs", "cli.ts");
const SAMPLE_PACK = join(ROOT, "packs", "sample");
const QUIET_NODE = new URL("../src/quiet-node.ts", import.meta.url).href;

function tempRoot(t: { after: (fn: () => void) => void }): string {
  const root = mkdtempSync(join(tmpdir(), "agnti-quiet-node-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

function makeRecord(dataDir: string): void {
  mkdirSync(dataDir, { recursive: true });
  const store = new RecordStore({ path: join(dataDir, "record.sqlite") });
  try {
    const source = store.addSource({
      kind: "conversation",
      title: "Chat note",
      locator: "thread/1#m1",
      content: "Use cedar cladding.",
    });
    store.save({
      kind: "decision",
      text: "Use cedar cladding.",
      origin: "said",
      sourceId: source,
      passage: "Use cedar cladding.",
    });
  } finally {
    store.close();
  }
}

function assertNoExperimentalWarning(stderr: string): void {
  for (const line of stderr.split(/\r?\n/)) {
    assert.equal(
      line.includes("ExperimentalWarning"),
      false,
      `error output holds a Node experimental warning: ${line}`,
    );
  }
}

const COMMAND_LIMIT_MS = 30_000;

function timedOut(what: string): Error {
  return new Error(`${what} timed out after ${COMMAND_LIMIT_MS} ms`);
}

function runNode(args: string[], env: Record<string, string> = {}, what = "the command") {
  const result = spawnSync(process.execPath, args, {
    encoding: "utf8",
    env: { ...process.env, ...env },
    timeout: COMMAND_LIMIT_MS,
  });
  const code = (result.error as NodeJS.ErrnoException | undefined)?.code;
  if (code === "ETIMEDOUT" || result.signal === "SIGTERM") throw timedOut(what);
  if (result.error) throw result.error;
  return result;
}

function runCommand(file: string, args: string[], env: Record<string, string> = {}) {
  return runNode([file, ...args], env, `the ${file.split("/").pop() ?? file} command`);
}

function freePort(): Promise<number> {
  return new Promise((ok, fail) => {
    const server = createServer();
    server.once("error", fail);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => ok(port));
    });
  });
}

async function waitForHealth(url: string, stopped: () => boolean): Promise<void> {
  const deadline = Date.now() + COMMAND_LIMIT_MS;
  for (;;) {
    if (stopped()) return;
    try {
      const response = await fetch(`${url}/api/health`, {
        signal: AbortSignal.timeout(2000),
      });
      await response.arrayBuffer();
      if (response.ok) return;
    } catch {
      // The command may not be serving yet.
    }
    if (stopped()) return;
    if (Date.now() >= deadline) throw timedOut("waiting for the try-it command to be ready");
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

function startTryItCommand(web: string, tmp: string, port: number) {
  return new Promise<{ status: number | null; stdout: string; stderr: string }>((ok, fail) => {
    const child = spawn(process.execPath, [TRY_IT, "--port", String(port)], {
      env: { ...process.env, TMPDIR: tmp, TRY_IT_WEB_DIST: web },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    let settled = false;
    let closing = false;
    let stopping = false;
    const failOnce = (error: Error) => {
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
      if (stopping || settled || closing) return;
      stopping = true;
      try {
        await waitForHealth(`http://127.0.0.1:${port}`, () => closing || settled);
      } catch (error) {
        failOnce(error instanceof Error ? error : new Error(String(error)));
        return;
      }
      if (settled || closing) return;
      child.kill("SIGINT");
    };
    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString("utf8");
      const lines = stdout.split("\n").filter(Boolean);
      if (lines.includes("Things to try") && lines.length >= 12) void stop();
    });
    child.stderr.on("data", (chunk) => { stderr += chunk.toString("utf8"); });
    child.on("error", (error) => { failOnce(error); });
    child.on("close", (status) => {
      closing = true;
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      ok({ status, stdout, stderr });
    });
  });
}

const PORT_TRIES = 5;

/** Starts the try-it command on a free port. Something else can take the port after freePort lets it go: when
 *  the command says so (EADDRINUSE, in its own words), and only then, it starts again on a new port. */
async function startOnFreePort(web: string, tmp: string, pick: () => Promise<number> = freePort) {
  for (let tries = 1; ; tries++) {
    const result = await startTryItCommand(web, tmp, await pick());
    if (tries >= PORT_TRIES || result.status === 0 || !/port (?:\d+ )?is already in use/.test(result.stderr)) return result;
  }
}

// Fault: Node 22's SQLite experimental warning printed before each command's own output.
test("the backup command prints no experimental warning", (t) => {
  const root = tempRoot(t);
  const data = join(root, "data");
  const backups = join(root, "backups");
  makeRecord(data);
  mkdirSync(backups);
  const result = runCommand(BACKUP, [data, backups]);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /^backed up: .*, check ok$/m);
  assertNoExperimentalWarning(result.stderr);
  assert.equal(result.stderr, "");
});

// Fault: Node 22's SQLite experimental warning printed before each command's own output.
test("the restore command prints no experimental warning", (t) => {
  const root = tempRoot(t);
  const data = join(root, "data");
  const backups = join(root, "backups");
  const target = join(root, "target");
  makeRecord(data);
  mkdirSync(backups);
  mkdirSync(target);
  const backup = runCommand(BACKUP, [data, backups]);
  assert.equal(backup.status, 0, backup.stderr);
  const backupFile = join(backups, readdirSync(backups).find((name) => name.endsWith(".sqlite")) ?? "");
  const result = runCommand(RESTORE, [backupFile, target]);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /^restored, check ok$/m);
  assertNoExperimentalWarning(result.stderr);
  assert.equal(result.stderr, "");
});

// Fault: Node 22's SQLite experimental warning printed before each command's own output.
test("the miss list command prints no experimental warning", (t) => {
  const root = tempRoot(t);
  const data = join(root, "data");
  mkdirSync(data);
  const store = new RecordStore({ path: join(data, "record.sqlite") });
  try {
    const feedback = new FeedbackStore(store.db, () => "2026-12-15T09:00:00.000Z");
    feedback.add({ kind: "answer", about: "What changed?", asked: "What changed?", answered: "Cedar." });
  } finally {
    store.close();
  }
  const result = runCommand(FEEDBACK, ["--data", data]);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /^# Miss list$/m);
  assertNoExperimentalWarning(result.stderr);
  assert.equal(result.stderr, "");
});

// Fault: Node 22's SQLite experimental warning printed before each command's own output.
test("the pack command prints no experimental warning", (t) => {
  const root = tempRoot(t);
  const pack = join(root, "pack");
  cpSync(SAMPLE_PACK, pack, { recursive: true });
  const data = join(root, "data");
  const result = runCommand(PACK, [pack, data]);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /^pack Sample garden project with measurements, supplier quotes and joinery notes:/m);
  assertNoExperimentalWarning(result.stderr);
  assert.equal(result.stderr, "");
});

// Fault: Node 22's SQLite experimental warning printed before each command's own output.
test("the try-it command prints no experimental warning", async (t) => {
  const root = tempRoot(t);
  const tmp = join(root, "tmp");
  const web = join(root, "web");
  mkdirSync(tmp);
  mkdirSync(web);
  const result = await startOnFreePort(web, tmp);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.split("\n").filter(Boolean).length, 12);
  assertNoExperimentalWarning(result.stderr);
  assert.equal(result.stderr, "");
  assert.deepEqual(readdirSync(tmp), []);
});

test("the try-it command is started again only when its port was taken, and not for ever", async (t) => {
  const root = tempRoot(t);
  const tmp = join(root, "tmp");
  const web = join(root, "web");
  mkdirSync(tmp);
  mkdirSync(web);
  const holder = createServer();
  await new Promise<void>((ok) => holder.listen(0, "127.0.0.1", () => ok()));
  try {
    const taken = (holder.address() as AddressInfo).port;
    let picks = 0;
    const takenFor = (times: number) => async (): Promise<number> => {
      picks += 1;
      return picks <= times ? taken : await freePort();
    };

    assert.equal((await startOnFreePort(web, tmp, takenFor(2))).status, 0);
    assert.equal(picks, 3, "two taken ports, then a start");

    picks = 0;
    const never = await startOnFreePort(web, tmp, takenFor(Infinity));
    assert.equal(never.status, 1);
    assert.match(never.stderr, /already in use/);
    assert.equal(picks, PORT_TRIES);

    picks = 0;
    const broken = await startOnFreePort(join(root, "missing"), tmp, takenFor(0));
    assert.equal(broken.status, 1);
    assert.equal(picks, 1, "any other failure is not tried again");
  } finally {
    holder.close();
  }
});

// Fault: filtering the SQLite warning must not hide other warnings.
test("another warning still prints", () => {
  const script = [
    `import { quietNode } from ${JSON.stringify(QUIET_NODE)};`,
    "quietNode();",
    "await import('node:sqlite');",
    "process.emitWarning('SQLite is an experimental feature and might change at any time', 'ExperimentalWarning');",
    "process.emitWarning('another feature is experimental', 'ExperimentalWarning');",
    "process.emitWarning('plain deprecation', 'DeprecationWarning');",
  ].join("\n");
  const result = runNode(["--input-type=module", "--eval", script], {}, "the warning command");
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr.includes("SQLite is an experimental feature"), false, result.stderr);
  assert.match(result.stderr, /ExperimentalWarning: another feature is experimental/);
  assert.match(result.stderr, /DeprecationWarning: plain deprecation/);
});

// Fault: the SQLite warning was printed before quiet-node installed its filter.
test("a script that statically imports quiet-node first hides only the SQLite warning", (t) => {
  const root = tempRoot(t);
  const script = join(root, "warn.mjs");
  writeFileSync(
    script,
    [
      `import ${JSON.stringify(QUIET_NODE)};`,
      "process.emitWarning('SQLite is an experimental feature and might change at any time', 'ExperimentalWarning');",
      "process.emitWarning('another feature is experimental', 'ExperimentalWarning');",
    ].join("\n") + "\n",
    "utf8",
  );
  const result = runNode([script], {}, "the static warning script");
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr.includes("SQLite is an experimental feature"), false, result.stderr);
  assert.match(result.stderr, /ExperimentalWarning: another feature is experimental/);
});
