// Edge tests for the install doctor against made-up setups in a temp folder.
import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer as createHttpServer } from "node:http";
import { createServer as createNetServer } from "node:net";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { RecordStore } from "../apps/server/src/record/record.ts";
import { runDoctor } from "./doctor.mjs";

const TOOL = fileURLToPath(new URL("./doctor.mjs", import.meta.url));

function tempRoot(t) {
  const root = mkdtempSync(join(tmpdir(), "agnti-doctor-edges-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

function install(t, { web = true } = {}) {
  const root = tempRoot(t);
  const app = join(root, "install");
  mkdirSync(join(app, "node_modules"), { recursive: true });
  writeFileSync(join(app, "package.json"), JSON.stringify({ engines: { node: ">=22.18" } }));
  if (web) {
    mkdirSync(join(app, "apps", "web", "dist"), { recursive: true });
    writeFileSync(join(app, "apps", "web", "dist", "index.html"), "<!doctype html>");
  }
  return { root, app, data: join(root, "data") };
}

function dataFolder(t, base, name = "data") {
  const data = name === "data" ? base.data : join(base.root, name);
  mkdirSync(data, { recursive: true });
  chmodSync(data, 0o700);
  return data;
}

function currentRecord(data) {
  const store = new RecordStore({ path: join(data, "record.sqlite") });
  try {
    return store.schemaVersion();
  } finally {
    store.close();
  }
}

function tokenFile(base, name, content, mode = 0o600) {
  const at = join(base.root, name);
  writeFileSync(at, content, { mode });
  chmodSync(at, mode);
  return at;
}

function helperSettings(tokenPath, overrides = {}) {
  return {
    AGNTI_HELPER_URL: "https://helper.example.test",
    AGNTI_HELPER_TOKEN_PATH: tokenPath,
    AGNTI_HELPER_EVERY_MS: "5000",
    AGNTI_HELPER_MAX_RUNNING: "1",
    AGNTI_ENGINE_RESEARCH: "research-one",
    AGNTI_ENGINE_BUILD: "build-one",
    AGNTI_ENGINE_VERSION: "1.0.0",
    AGNTI_JOB_MODELS: "model-a,model-b",
    AGNTI_JOB_TIME_LIMIT_S: "1800",
    ...overrides,
  };
}

function freePort() {
  return new Promise((ok, fail) => {
    const server = createNetServer();
    server.once("error", fail);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") return fail(new Error("no port"));
      const port = address.port;
      server.close((error) => (error ? fail(error) : ok(port)));
    });
  });
}

async function fakeModel(t, { status = 200 } = {}) {
  const server = createHttpServer((req, res) => {
    req.resume();
    req.on("end", () => {
      if (status !== 200) {
        res.writeHead(status, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "no" }));
        return;
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ choices: [{ message: { content: "ready" } }] }));
    });
  });
  await new Promise((ok, fail) => {
    server.once("error", fail);
    server.listen(0, "127.0.0.1", ok);
  });
  t.after(() => new Promise((done) => {
    server.closeAllConnections?.();
    server.close(() => done());
  }));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("no port");
  return { url: `http://127.0.0.1:${address.port}`, port: address.port };
}

async function doctor(base, env, args = []) {
  const lines = [];
  const code = await runDoctor(args, env, {
    repoRoot: base.app,
    log: (line) => lines.push(line),
  });
  return { code, lines, out: lines.join("\n") };
}

function assertPlain(lines) {
  assert.ok(lines.length >= 5, `expected several doctor lines, got ${lines.length}`);
  for (const line of lines) {
    assert.match(line, /^(ok|problem): \S/, `not a doctor line: ${line}`);
    assert.equal(/[\r\n]/.test(line), false, `line has a newline: ${line}`);
    assert.ok(line.length <= 260, `line is too long: ${line}`);
    assert.doesNotMatch(line, /^\s+at |\b(?:TypeError|ReferenceError|SyntaxError)\b/, `stack trace in: ${line}`);
  }
  for (const line of lines.filter((line) => line.startsWith("problem:") && !/^problem: \d+ things? to fix$/.test(line))) {
    assert.match(line, /; /, `problem line has no next step: ${line}`);
  }
}

function assertNoLeak(lines, values) {
  const text = lines.join("\n");
  for (const value of values) {
    if (typeof value === "string" && value.length > 0) {
      assert.equal(text.includes(value), false, "doctor output leaked a value");
    }
  }
  assert.equal(text.includes(homedir()), false, "doctor output leaked the home folder");
}

test("nothing set at all exits 1 and says the data folder is missing", async (t) => {
  const base = install(t);
  const { code, lines } = await doctor(base, {}, []);
  assert.equal(code, 1);
  assertPlain(lines);
  assert.ok(lines.some((line) => line.startsWith("problem: ") && /AGNTI_DATA_DIR/.test(line)));
  assert.ok(lines.some((line) => line.startsWith("ok: ") && /chat is off/.test(line)));
  assert.ok(lines.some((line) => /Workshop role is not set up/.test(line)));
  assert.equal(lines.some((line) => /data folder exists/.test(line)), false);
  assertNoLeak(lines, [base.root, base.data]);
});

test("only the record set exits 0 and reports the optional roles as not set up", async (t) => {
  const base = install(t);
  const data = dataFolder(t, base);
  const env = { AGNTI_PORT: String(await freePort()) };
  const { code, lines } = await doctor(base, env, [data]);
  assert.equal(code, 0, lines.join("\n"));
  assertPlain(lines);
  for (const line of lines) assert.ok(line.startsWith("ok: "), line);
  assert.ok(lines.some((line) => /record does not exist yet/.test(line)));
  const workshop = lines.find((line) => /Workshop role/.test(line));
  assert.ok(workshop);
  assert.match(workshop, /not set up/);
  assertNoLeak(lines, [base.root, data]);
});

test("the record folder missing exits 1 with the create command", async (t) => {
  const base = install(t);
  const missing = join(base.root, "missing-data");
  const env = { AGNTI_PORT: String(await freePort()), AGNTI_DATA_DIR: missing };
  const { code, lines } = await doctor(base, env, []);
  assert.equal(code, 1);
  assertPlain(lines);
  const line = lines.find((item) => item.startsWith("problem: ") && /data folder does not exist/.test(item));
  assert.ok(line, lines.join("\n"));
  assert.match(line, /mkdir -p/);
  assert.match(line, /chmod 700/);
  assertNoLeak(lines, [base.root, missing]);
});

test("a record from a newer schema exits 1 and says to update or restore", async (t) => {
  const base = install(t);
  const data = dataFolder(t, base);
  const store = new RecordStore({ path: join(data, "record.sqlite") });
  try {
    store.db.exec("PRAGMA user_version = 999");
  } finally {
    store.close();
  }
  const env = { AGNTI_PORT: String(await freePort()) };
  const { code, lines } = await doctor(base, env, [data]);
  assert.equal(code, 1);
  assertPlain(lines);
  const line = lines.find((item) => item.startsWith("problem: ") && /newer AGNTI version/.test(item));
  assert.ok(line, lines.join("\n"));
  assert.match(line, /update AGNTI|restore a backup/);
  assertNoLeak(lines, [base.root, data]);
});

test("a web app that is not built exits 0 and says to build it", async (t) => {
  const base = install(t, { web: false });
  const data = dataFolder(t, base);
  const env = { AGNTI_PORT: String(await freePort()) };
  const { code, lines } = await doctor(base, env, [data]);
  assert.equal(code, 0);
  assertPlain(lines);
  const line = lines.find((item) => item.startsWith("problem: ") && /web build is missing/.test(item));
  assert.ok(line, lines.join("\n"));
  assert.match(line, /npm run build:web/);
  assertNoLeak(lines, [base.root, data]);
});

test("a model address that refuses exits 0 and says to start the model", async (t) => {
  const base = install(t);
  const data = dataFolder(t, base);
  const env = {
    AGNTI_PORT: String(await freePort()),
    AGNTI_MODEL: "local-model",
    AGNTI_MODEL_URL: `http://127.0.0.1:${await freePort()}`,
  };
  const { code, lines } = await doctor(base, env, [data]);
  assert.equal(code, 0);
  assertPlain(lines);
  const line = lines.find((item) => item.startsWith("problem: ") && /local model/.test(item));
  assert.ok(line, lines.join("\n"));
  assert.match(line, /start the local model server|fix AGNTI_MODEL_URL/);
  assertNoLeak(lines, [base.root, data, env.AGNTI_MODEL_URL]);
});

test("every setting present and good exits 0", async (t) => {
  const base = install(t);
  const data = dataFolder(t, base);
  currentRecord(data);
  const model = await fakeModel(t);
  const tokenPath = tokenFile(base, "helper-token", "t".repeat(32) + "\n");
  const env = {
    AGNTI_PORT: String(await freePort()),
    AGNTI_MODEL: "local-model",
    AGNTI_MODEL_URL: model.url,
    AGNTI_MODEL_TIMEOUT_MS: "5000",
    AGNTI_MODEL_MAX_TOKENS: "32",
    AGNTI_CONTEXT_WORDS: "100",
    ...helperSettings(tokenPath),
  };
  const { code, lines } = await doctor(base, env, [data]);
  assert.equal(code, 0, lines.join("\n"));
  assertPlain(lines);
  for (const line of lines) assert.ok(line.startsWith("ok: "), line);
  assert.ok(lines.some((line) => /record opens and its soundness check passes/.test(line)));
  assert.ok(lines.some((line) => /local model answered/.test(line)));
  assert.ok(lines.some((line) => /Workshop role is set up/.test(line)));
  assertNoLeak(lines, [base.root, data, tokenPath, model.url, env.AGNTI_MODEL]);
});

test("the Workshop role not configured is reported as not set up, not a failure", async (t) => {
  const base = install(t);
  const data = dataFolder(t, base);
  const port = String(await freePort());
  for (const env of [
    { AGNTI_PORT: port },
    { AGNTI_PORT: port, AGNTI_HELPER_URL: "" },
  ]) {
    const { code, lines } = await doctor(base, env, [data]);
    assert.equal(code, 0, lines.join("\n"));
    assertPlain(lines);
    const line = lines.find((item) => /Workshop role/.test(item));
    assert.ok(line);
    assert.match(line, /^ok: /);
    assert.match(line, /not set up/);
    assertNoLeak(lines, [base.root, data]);
  }
});

test("a bad Workshop setting exits 0 names the setting and hides its value", async (t) => {
  const base = install(t);
  const data = dataFolder(t, base);
  const marker = "agk_" + "x".repeat(32);
  const env = {
    AGNTI_PORT: String(await freePort()),
    AGNTI_HELPER_URL: `ftp://${marker}.example.test`,
  };
  const { code, lines } = await doctor(base, env, [data]);
  assert.equal(code, 0);
  assertPlain(lines);
  const line = lines.find((item) => item.startsWith("problem: ") && /Workshop role/.test(item));
  assert.ok(line, lines.join("\n"));
  assert.match(line, /AGNTI_HELPER_URL/);
  assert.match(line, /fix the setting|unset AGNTI_HELPER_URL/);
  assertNoLeak(lines, [base.root, data, marker, env.AGNTI_HELPER_URL]);
});

test("a helper token file with group or other permissions exits 0 with the fix", async (t) => {
  const base = install(t);
  const data = dataFolder(t, base);
  const marker = "agk_" + "y".repeat(32);
  const tokenPath = tokenFile(base, "helper-token-" + marker, marker, 0o644);
  const env = {
    AGNTI_PORT: String(await freePort()),
    ...helperSettings(tokenPath),
  };
  const { code, lines } = await doctor(base, env, [data]);
  assert.equal(code, 0);
  assertPlain(lines);
  const line = lines.find((item) => item.startsWith("problem: ") && /Workshop role/.test(item));
  assert.ok(line, lines.join("\n"));
  assert.match(line, /group or other permissions/);
  assert.match(line, /fix the helper token file|unset AGNTI_HELPER_URL/);
  assertNoLeak(lines, [base.root, data, tokenPath, marker]);
});

test("output never holds a secret, a key or a path when all settings are good", async (t) => {
  const base = install(t);
  const marker = "agk_" + "z".repeat(32);
  const data = dataFolder(t, base, "data-" + marker);
  const model = await fakeModel(t);
  const tokenPath = tokenFile(base, "helper-" + marker, marker);
  const env = {
    AGNTI_PORT: String(await freePort()),
    AGNTI_MODEL: marker,
    AGNTI_MODEL_URL: model.url,
    ...helperSettings(tokenPath),
  };
  const { code, lines } = await doctor(base, env, [data]);
  assert.equal(code, 0, lines.join("\n"));
  assertPlain(lines);
  assertNoLeak(lines, [base.root, base.app, data, tokenPath, model.url, marker, env.AGNTI_MODEL]);
});

test("a data folder path under the home folder is never printed", async (t) => {
  const base = install(t);
  const marker = "agk_" + "h".repeat(32);
  const underHome = join(homedir(), ".agnti-doctor-home-" + marker);
  const env = {
    AGNTI_PORT: String(await freePort()),
    AGNTI_DATA_DIR: underHome,
  };
  const { code, lines } = await doctor(base, env, []);
  assert.equal(code, 1);
  assertPlain(lines);
  assert.ok(lines.some((line) => line.startsWith("problem: ") && /data folder does not exist/.test(line)));
  assertNoLeak(lines, [base.root, underHome, marker]);
});

test("a bad chat setting is named without printing its value", async (t) => {
  const base = install(t);
  const data = dataFolder(t, base);
  const marker = "agk_" + "c".repeat(32);
  const env = {
    AGNTI_PORT: String(await freePort()),
    AGNTI_MODEL: "local-model",
    AGNTI_MODEL_TIMEOUT_MS: marker,
  };
  const { code, lines } = await doctor(base, env, [data]);
  assert.equal(code, 0);
  assertPlain(lines);
  const line = lines.find((item) => item.startsWith("problem: ") && /chat is off/.test(item));
  assert.ok(line, lines.join("\n"));
  assert.match(line, /AGNTI_MODEL_TIMEOUT_MS/);
  assert.match(line, /fix the setting|unset AGNTI_MODEL/);
  assert.equal(lines.some((item) => /local model/.test(item)), false);
  assertNoLeak(lines, [base.root, data, marker]);
});

test("a bad port setting is refused plainly without printing its value", async (t) => {
  const base = install(t);
  const data = dataFolder(t, base);
  const marker = "agk_" + "p".repeat(32);
  const env = {
    AGNTI_PORT: "port-" + marker,
    AGNTI_DATA_DIR: data,
  };
  const { code, lines } = await doctor(base, env, []);
  assert.equal(code, 1);
  assertPlain(lines);
  const line = lines.find((item) => item.startsWith("problem: ") && /port setting is not valid/.test(item));
  assert.ok(line, lines.join("\n"));
  assert.match(line, /AGNTI_PORT/);
  assert.match(line, /whole number from 1 to 65535/);
  assertNoLeak(lines, [base.root, data, marker, env.AGNTI_PORT]);
});

test("a data folder inside a git repository exits 1 with the move advice", async (t) => {
  const base = install(t);
  const repo = join(base.root, "repo");
  mkdirSync(join(repo, ".git"), { recursive: true });
  const data = join(repo, "data");
  mkdirSync(data);
  chmodSync(data, 0o700);
  const env = { AGNTI_PORT: String(await freePort()) };
  const { code, lines } = await doctor(base, env, [data]);
  assert.equal(code, 1);
  assertPlain(lines);
  const line = lines.find((item) => item.startsWith("problem: ") && /inside a git repository/.test(item));
  assert.ok(line, lines.join("\n"));
  assert.match(line, /choose a folder outside every repository/);
  assertNoLeak(lines, [base.root, data]);
});

test("a data folder with a loose mode exits 0 with the chmod fix", async (t) => {
  const base = install(t);
  const data = dataFolder(t, base);
  chmodSync(data, 0o755);
  const env = { AGNTI_PORT: String(await freePort()) };
  const { code, lines } = await doctor(base, env, [data]);
  assert.equal(code, 0);
  assertPlain(lines);
  const line = lines.find((item) => item.startsWith("problem: ") && /private to your user/.test(item));
  assert.ok(line, lines.join("\n"));
  assert.match(line, /run chmod 700/);
  assertNoLeak(lines, [base.root, data]);
});

test("the doctor command exits 1 with plain lines and no stack trace when nothing is set", () => {
  const env = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (!key.startsWith("AGNTI_")) env[key] = value;
  }
  const result = spawnSync(process.execPath, [TOOL], { encoding: "utf8", env, timeout: 10000 });
  assert.equal(result.status, 1, result.stderr);
  assert.equal(result.signal, null);
  assert.doesNotMatch(result.stderr, /\n\s+at |\b(?:TypeError|ReferenceError|SyntaxError)\b/);
  assert.doesNotMatch(result.stdout, /\n\s+at |\b(?:TypeError|ReferenceError|SyntaxError)\b/);
  const lines = result.stdout.trim().split("\n").filter(Boolean);
  assertPlain(lines);
  assert.ok(lines.some((line) => line.startsWith("problem: ") && /AGNTI_DATA_DIR/.test(line)));
  assert.equal(result.stdout.includes(homedir()), false);
});
