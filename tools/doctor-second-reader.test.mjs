// Second-reader tests for the install doctor and its settings checks.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { createServer as createNetServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { RecordStore } from "../apps/server/src/record/record.ts";
import { runDoctor } from "./doctor.mjs";

const TOOL = fileURLToPath(new URL("./doctor.mjs", import.meta.url));

function tempRoot(t) {
  const root = mkdtempSync(join(tmpdir(), "agnti-doctor-second-reader-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

function install(t) {
  const root = tempRoot(t);
  const app = join(root, "install");
  mkdirSync(join(app, "node_modules"), { recursive: true });
  writeFileSync(join(app, "package.json"), JSON.stringify({ engines: { node: ">=22.18" } }));
  mkdirSync(join(app, "apps", "web", "dist"), { recursive: true });
  writeFileSync(join(app, "apps", "web", "dist", "index.html"), "<!doctype html>");
  return { root, app };
}

function dataFolder(base, name = "data", mode = 0o700) {
  const data = join(base.root, name);
  mkdirSync(data, { recursive: true });
  chmodSync(data, mode);
  return data;
}

function writeKey(base, name, content, mode = 0o600) {
  const at = join(base.root, name);
  writeFileSync(at, content, { mode });
  chmodSync(at, mode);
  return at;
}

function marker(ch) {
  return "agk_" + ch.repeat(32);
}

function writeEnvFile(base, lines, name = "record.env") {
  const file = join(base.root, name);
  writeFileSync(file, `${lines.join("\n")}\n`, "utf8");
  return file;
}

function helperEnv(path) {
  return {
    AGNTI_HELPER_URL: "https://helper.example.test",
    AGNTI_HELPER_TOKEN_PATH: path,
    AGNTI_ENGINE_RESEARCH: "research-one",
    AGNTI_ENGINE_BUILD: "build-one",
    AGNTI_ENGINE_VERSION: "1.0.0",
    AGNTI_JOB_MODELS: "model-a",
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

async function doctor(base, env, args = []) {
  const lines = [];
  const code = await runDoctor(args, env, {
    repoRoot: base.app,
    log: (line) => lines.push(line),
  });
  return { code, lines, out: lines.join("\n") };
}

function lastLine(lines) {
  return lines.at(-1) ?? "";
}

function assertPlain(lines, min = 1) {
  assert.ok(lines.length >= min, `expected at least ${min} doctor lines, got ${lines.length}`);
  for (const line of lines) {
    assert.match(line, /^(ok|problem): \S/, `not a doctor line: ${line}`);
    assert.equal(/[\r\n]/.test(line), false, "line has a newline");
    assert.ok(line.length <= 260, `line is too long: ${line.length}`);
    assert.doesNotMatch(line, /^\s+at |\b(?:TypeError|ReferenceError|SyntaxError)\b/, `stack trace in: ${line}`);
  }
  for (const line of lines.filter((line) => line.startsWith("problem:") && !/^problem: \d+ things? to fix$/.test(line))) {
    assert.match(line, /; /, `problem line has no next step: ${line}`);
  }
}

function assertNoValues(text, values) {
  for (const value of values) {
    if (typeof value === "string" && value.length > 0) {
      assert.equal(text.includes(value), false, "doctor output repeated a value it must hide");
    }
  }
}

test("secret settings and key files never print their markers in environment or file mode", async (t) => {
  const base = install(t);
  const data = dataFolder(base);
  const port = String(await freePort());
  const pModel = marker("a");
  const cModel = marker("b");
  const pMcp = marker("c");
  const cMcp = marker("d");
  const pHelper = marker("e");
  const cHelper = marker("f");
  const modelKeyFile = writeKey(base, pModel + ".key", cModel);
  const mcpKeyFile = writeKey(base, pMcp + ".key", cMcp);
  const helperTokenFile = writeKey(base, pHelper + "-token", cHelper);
  const modelUrl = `http://127.0.0.1:${await freePort()}`;
  const env = {
    AGNTI_PORT: port,
    AGNTI_MODEL: "local-model",
    AGNTI_MODEL_URL: modelUrl,
    AGNTI_MODEL_KEY_PATH: modelKeyFile,
    AGNTI_MCP: "on",
    AGNTI_MCP_KEY_PATH: mcpKeyFile,
    ...helperEnv(helperTokenFile),
  };
  const markers = [
    pModel, cModel, pMcp, cMcp, pHelper, cHelper,
    modelKeyFile, mcpKeyFile, helperTokenFile, base.root,
  ];

  const fromEnv = await doctor(base, env, [data]);
  assert.equal(fromEnv.code, 0, fromEnv.out);
  assertPlain(fromEnv.lines);
  assertNoValues(fromEnv.out, markers);
  assert.match(fromEnv.out, /AGNTI_MODEL_KEY_PATH: set/);
  assert.match(fromEnv.out, /AGNTI_MCP_KEY_PATH: set/);
  assert.match(fromEnv.out, /AGNTI_HELPER_TOKEN_PATH: set/);
  assert.match(fromEnv.out, /Workshop role is set up/);

  const pBadPath = marker("g");
  const cBadKey = marker("h");
  const badTokenFile = writeKey(base, pBadPath + "-open", cBadKey, 0o644);
  const fromFailure = await doctor(base, { ...env, AGNTI_HELPER_TOKEN_PATH: badTokenFile }, [data]);
  assert.equal(fromFailure.code, 0, fromFailure.out);
  assertPlain(fromFailure.lines);
  assert.ok(fromFailure.lines.some((line) => line.startsWith("problem: ") && /Workshop role/.test(line)));
  assertNoValues(fromFailure.out, [...markers, pBadPath, cBadKey, badTokenFile]);

  const file = writeEnvFile(base, [
    `AGNTI_DATA_DIR=${data}`,
    `AGNTI_PORT=${port}`,
    "AGNTI_MODEL=local-model",
    `AGNTI_MODEL_URL=${modelUrl}`,
    `AGNTI_MODEL_KEY_PATH=${modelKeyFile}`,
    "AGNTI_MCP=on",
    `AGNTI_MCP_KEY_PATH=${mcpKeyFile}`,
    `AGNTI_HELPER_URL=${env.AGNTI_HELPER_URL}`,
    `AGNTI_HELPER_TOKEN_PATH=${helperTokenFile}`,
    `AGNTI_ENGINE_RESEARCH=${env.AGNTI_ENGINE_RESEARCH}`,
    `AGNTI_ENGINE_BUILD=${env.AGNTI_ENGINE_BUILD}`,
    `AGNTI_ENGINE_VERSION=${env.AGNTI_ENGINE_VERSION}`,
    `AGNTI_JOB_MODELS=${env.AGNTI_JOB_MODELS}`,
  ]);
  const fromFile = await doctor(base, {}, ["--env-file", file]);
  assert.equal(fromFile.code, 0, fromFile.out);
  assertPlain(fromFile.lines);
  assertNoValues(fromFile.out, markers);
});

test("the doctor command line prints no secret marker on stdout or stderr", async (t) => {
  const base = install(t);
  const data = dataFolder(base);
  const port = String(await freePort());
  const pModel = marker("i");
  const cModel = marker("j");
  const pMcp = marker("k");
  const cMcp = marker("l");
  const pHelper = marker("m");
  const cHelper = marker("n");
  const modelKeyFile = writeKey(base, pModel + ".key", cModel);
  const mcpKeyFile = writeKey(base, pMcp + ".key", cMcp);
  const helperTokenFile = writeKey(base, pHelper + "-token", cHelper);
  const env = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (!key.startsWith("AGNTI_")) env[key] = value;
  }
  env.AGNTI_DATA_DIR = data;
  env.AGNTI_PORT = port;
  env.AGNTI_MODEL = "local-model";
  env.AGNTI_MODEL_URL = `http://127.0.0.1:${await freePort()}`;
  env.AGNTI_MODEL_KEY_PATH = modelKeyFile;
  env.AGNTI_MCP = "on";
  env.AGNTI_MCP_KEY_PATH = mcpKeyFile;
  env.AGNTI_HELPER_URL = "https://helper.example.test";
  env.AGNTI_HELPER_TOKEN_PATH = helperTokenFile;
  env.AGNTI_ENGINE_RESEARCH = "research-one";
  env.AGNTI_ENGINE_BUILD = "build-one";
  env.AGNTI_ENGINE_VERSION = "1.0.0";
  env.AGNTI_JOB_MODELS = "model-a";

  const result = spawnSync(process.execPath, [TOOL], {
    encoding: "utf8",
    env,
    timeout: 15000,
  });
  assert.equal(result.signal, null, result.stderr);
  assert.ok(result.status === 0 || result.status === 1, result.stderr);
  const both = result.stdout + result.stderr;
  assertNoValues(both, [
    pModel, cModel, pMcp, cMcp, pHelper, cHelper,
    modelKeyFile, mcpKeyFile, helperTokenFile, base.root,
  ]);
  assert.doesNotMatch(both, /\n\s+at |\b(?:TypeError|ReferenceError|SyntaxError)\b/);
});

test("every helper token file failure is reported without its path, marker or key content", async (t) => {
  const base = install(t);
  const data = dataFolder(base);
  const port = String(await freePort());
  const mPath = marker("o");
  const mContent = marker("p");
  const missingPath = join(base.root, mPath + "-missing");
  const dirPath = join(base.root, mPath + "-dir");
  mkdirSync(dirPath);
  const targetPath = writeKey(base, "target-" + mPath, mContent);
  const linkPath = join(base.root, mPath + "-link");
  symlinkSync(targetPath, linkPath);
  const openPath = writeKey(base, mPath + "-open", mContent, 0o644);
  const shortPath = writeKey(base, mPath + "-short", "short");
  const longPath = writeKey(base, mPath + "-long", mContent + "z".repeat(200));
  const cases = [
    { path: missingPath, pattern: /cannot be read/ },
    { path: dirPath, pattern: /not a regular file/ },
    { path: linkPath, pattern: /symbolic link/ },
    { path: openPath, pattern: /group or other permissions/ },
    { path: shortPath, pattern: /20 to 200 characters/ },
    { path: longPath, pattern: /20 to 200 characters/ },
  ];
  for (const entry of cases) {
    const env = { AGNTI_PORT: port, ...helperEnv(entry.path) };
    const result = await doctor(base, env, [data]);
    assert.equal(result.code, 0, result.out);
    assertPlain(result.lines);
    const line = result.lines.find((item) => item.startsWith("problem: ") && /Workshop role/.test(item));
    assert.ok(line, result.out);
    assert.match(line, entry.pattern);
    assertNoValues(result.out, [mPath, mContent, entry.path, targetPath, base.root]);
  }
});

test("a 10 MB settings file is handled plainly without crashing or leaking its content", async (t) => {
  const base = install(t);
  const data = dataFolder(base);
  const port = String(await freePort());
  const file = writeEnvFile(base, [
    "#" + "a".repeat(10 * 1024 * 1024),
    `AGNTI_DATA_DIR=${data}`,
    `AGNTI_PORT=${port}`,
  ], "large.env");
  const result = await doctor(base, {}, ["--env-file", file]);
  assert.equal(result.code, 0, result.out);
  assertPlain(result.lines);
  assert.equal(lastLine(result.lines), "ok: Ready");
  assertNoValues(result.out, [base.root, data]);
});

test("a settings file line of 1 MB is reported in a short line without its value", async (t) => {
  const base = install(t);
  const data = dataFolder(base);
  const port = String(await freePort());
  const hidden = marker("q");
  const file = writeEnvFile(base, [
    `AGNTI_DATA_DIR=${data}`,
    `AGNTI_PORT=${port}`,
    `AGNTI_RP_ID=${hidden}${"R".repeat(1024 * 1024)}`,
  ]);
  const result = await doctor(base, {}, ["--env-file", file]);
  assert.equal(result.code, 0, result.out);
  assertPlain(result.lines);
  assert.match(result.out, /Settings: AGNTI_RP_ID is too long/);
  assertNoValues(result.out, [hidden, "R".repeat(100), base.root]);
});

// Fault: an unknown setting's name was printed whole however long it was, twice in one line.
test("a 1 MB unknown setting name is reported in a short plain line", async (t) => {
  const base = install(t);
  const data = dataFolder(base);
  const port = String(await freePort());
  const name = "AGNTI_" + "A".repeat(1024 * 1024);
  const file = writeEnvFile(base, [
    `AGNTI_DATA_DIR=${data}`,
    `AGNTI_PORT=${port}`,
    `${name}=1`,
  ]);
  const result = await doctor(base, {}, ["--env-file", file]);
  assert.equal(result.code, 0, result.out);
  for (const line of result.lines) assert.ok(line.length <= 260, `line is ${line.length} characters`);
  assert.match(result.out, /is not a setting/);
  assert.match(result.out, /problem: Settings: AGNTI_A{54}\.\.\. \(name cut short\) is not a setting; .*; fix the setting or see/);

  // A name of 60 characters is printed whole, and one of 61 is cut.
  for (const [length, cut] of [[60, false], [61, true]]) {
    const env = { AGNTI_PORT: port, ["AGNTI_" + "B".repeat(length - 6)]: "1" };
    const named = await doctor(base, env, [data]);
    assertPlain(named.lines);
    assert.equal(named.out.includes("name cut short"), cut, named.out);
    assert.ok(named.out.includes("AGNTI_" + "B".repeat(54)));
  }
});

test("a settings file that is not UTF-8 is reported without the bad bytes or marker", async (t) => {
  const base = install(t);
  const data = dataFolder(base);
  const port = String(await freePort());
  const first = marker("r");
  const second = marker("s");
  const valueFile = join(base.root, "bad-bytes-value.env");
  writeFileSync(valueFile, Buffer.concat([
    Buffer.from(`AGNTI_DATA_DIR=${data}\nAGNTI_PORT=${port}\nAGNTI_SECURE=`),
    Buffer.from([0xff, 0xfe, 0x80]),
    Buffer.from(first),
    Buffer.from("\nAGNTI_RP_ID="),
    Buffer.from([0xc3, 0x28]),
    Buffer.from(second),
    Buffer.from("\n"),
  ]));
  const valueResult = await doctor(base, {}, ["--env-file", valueFile]);
  assert.equal(valueResult.code, 0, valueResult.out);
  assertPlain(valueResult.lines);
  assert.match(valueResult.out, /AGNTI_SECURE must be true, false, 1 or 0/);
  assertNoValues(valueResult.out, [first, second, "\ufffd", base.root]);

  const nameFile = join(base.root, "bad-bytes-name.env");
  writeFileSync(nameFile, Buffer.concat([
    Buffer.from(`AGNTI_DATA_DIR=${data}\nAGNTI_PORT=${port}\n`),
    Buffer.from([0xff, 0xfe]),
    Buffer.from(`=${first}\n`),
  ]));
  const nameResult = await doctor(base, {}, ["--env-file", nameFile]);
  assert.equal(nameResult.code, 1, nameResult.out);
  assertPlain(nameResult.lines);
  assert.match(nameResult.out, /settings file line 3 has an invalid setting name/);
  assertNoValues(nameResult.out, [first, "\ufffd", base.root]);
});

test("a settings file that sets the same setting twice uses the last value and leaks neither", async (t) => {
  const base = install(t);
  const data = dataFolder(base);
  const port = String(await freePort());
  const first = marker("t");
  const second = marker("u");
  const firstKey = join(base.root, first + ".key");
  const secondKey = join(base.root, second + ".key");
  const file = writeEnvFile(base, [
    `AGNTI_DATA_DIR=${data}`,
    "AGNTI_PORT=not-a-port",
    `AGNTI_PORT=${port}`,
    `AGNTI_MODEL_KEY_PATH=${firstKey}`,
    `AGNTI_MODEL_KEY_PATH=${secondKey}`,
  ]);
  const result = await doctor(base, {}, ["--env-file", file]);
  assert.equal(result.code, 0, result.out);
  assertPlain(result.lines);
  assert.equal(result.out.includes("AGNTI_PORT must be"), false, result.out);
  assert.match(result.out, /AGNTI_MODEL_KEY_PATH: set/);
  assertNoValues(result.out, [first, second, firstKey, secondKey, base.root]);
});

test("values holding command substitution or backticks are never run or expanded", async (t) => {
  const base = install(t);
  const data = dataFolder(base);
  const port = String(await freePort());
  const touched = join(base.root, "touched-by-shell");
  const command = "$(touch " + touched + ")";
  const ticked = "`touch " + touched + "`";
  const file = writeEnvFile(base, [
    `AGNTI_DATA_DIR=${data}`,
    `AGNTI_PORT=${port}`,
    `AGNTI_RP_ID=${command}`,
    `AGNTI_RELEASE=${ticked}`,
  ]);
  const fromFile = await doctor(base, {}, ["--env-file", file]);
  assert.equal(fromFile.code, 0, fromFile.out);
  assertPlain(fromFile.lines);
  assert.equal(existsSync(touched), false);
  assertNoValues(fromFile.out, [touched, command, ticked, base.root]);

  const fromEnv = await doctor(base, {
    AGNTI_PORT: port,
    AGNTI_DATA_DIR: command,
    AGNTI_RP_ID: ticked,
  }, []);
  assert.equal(fromEnv.code, 1, fromEnv.out);
  assertPlain(fromEnv.lines);
  assert.equal(existsSync(touched), false);
  assertNoValues(fromEnv.out, [touched, command, ticked, base.root]);
});

test("paths with spaces and quotation marks work and are never printed", async (t) => {
  const base = install(t);
  const port = String(await freePort());
  const quotedName = `data 'single' "double" folder`;
  const data = join(base.root, quotedName);
  mkdirSync(data, { recursive: true });
  chmodSync(data, 0o700);
  const direct = await doctor(base, { AGNTI_PORT: port }, [data]);
  assert.equal(direct.code, 0, direct.out);
  assertPlain(direct.lines);
  assert.equal(lastLine(direct.lines), "ok: Ready");
  assertNoValues(direct.out, [data, quotedName, base.root]);

  const envName = `data "double" spaces`;
  const envData = join(base.root, envName);
  mkdirSync(envData, { recursive: true });
  chmodSync(envData, 0o700);
  const file = writeEnvFile(base, [
    `AGNTI_DATA_DIR='${envData}'`,
    `AGNTI_PORT=${port}`,
  ]);
  const fromFile = await doctor(base, {}, ["--env-file", file]);
  assert.equal(fromFile.code, 0, fromFile.out);
  assertPlain(fromFile.lines);
  assert.equal(lastLine(fromFile.lines), "ok: Ready");
  assertNoValues(fromFile.out, [envData, envName, base.root]);
});

test("a missing, unreadable or file data folder is refused and skips the record check", async (t) => {
  const base = install(t);
  const port = String(await freePort());
  const recordCheck = /record (?:opens|does not exist|could not|did not)/;
  const missing = join(base.root, "missing-data");
  let result = await doctor(base, { AGNTI_PORT: port }, [missing]);
  assert.equal(result.code, 1, result.out);
  assertPlain(result.lines);
  assert.ok(result.lines.some((line) => line.startsWith("problem: ") && /data folder does not exist/.test(line)), result.out);
  assert.equal(result.lines.some((line) => recordCheck.test(line)), false, result.out);
  assertNoValues(result.out, [missing, base.root]);

  const filePath = join(base.root, "data-is-a-file");
  writeFileSync(filePath, "not a folder");
  result = await doctor(base, { AGNTI_PORT: port }, [filePath]);
  assert.equal(result.code, 1, result.out);
  assertPlain(result.lines);
  assert.ok(result.lines.some((line) => line.startsWith("problem: ") && /not a folder/.test(line)), result.out);
  assert.equal(result.lines.some((line) => recordCheck.test(line)), false, result.out);
  assertNoValues(result.out, [filePath, base.root]);

  const blocked = join(base.root, "blocked");
  mkdirSync(blocked);
  const hidden = join(blocked, "data");
  chmodSync(blocked, 0o000);
  try {
    result = await doctor(base, { AGNTI_PORT: port }, [hidden]);
  } finally {
    chmodSync(blocked, 0o700);
  }
  assert.equal(result.code, 1, result.out);
  assertPlain(result.lines);
  assert.ok(result.lines.some((line) => line.startsWith("problem: ") && /cannot be read/.test(line)), result.out);
  assert.equal(result.lines.some((line) => recordCheck.test(line)), false, result.out);
  assertNoValues(result.out, [hidden, blocked, base.root]);
});

test("a data folder link to a file or a missing target is refused", async (t) => {
  const base = install(t);
  const port = String(await freePort());
  const targetFile = join(base.root, "target-file.txt");
  writeFileSync(targetFile, "x");
  const linkToFile = join(base.root, "link-to-file");
  symlinkSync(targetFile, linkToFile);
  let result = await doctor(base, { AGNTI_PORT: port }, [linkToFile]);
  assert.equal(result.code, 1, result.out);
  assertPlain(result.lines);
  assert.ok(result.lines.some((line) => line.startsWith("problem: ") && /not a folder/.test(line)), result.out);
  assertNoValues(result.out, [targetFile, linkToFile, base.root]);

  const missingTarget = join(base.root, "no-such-target");
  const dangling = join(base.root, "dangling-link");
  symlinkSync(missingTarget, dangling);
  result = await doctor(base, { AGNTI_PORT: port }, [dangling]);
  assert.equal(result.code, 1, result.out);
  assertPlain(result.lines);
  assert.ok(result.lines.some((line) => line.startsWith("problem: ") && /data folder does not exist/.test(line)), result.out);
  assertNoValues(result.out, [missingTarget, dangling, base.root]);

  const realData = dataFolder(base, "real-data");
  const linkToDir = join(base.root, "link-to-dir");
  symlinkSync(realData, linkToDir, "dir");
  result = await doctor(base, { AGNTI_PORT: port }, [linkToDir]);
  assert.equal(result.code, 0, result.out);
  assertPlain(result.lines);
  assert.equal(lastLine(result.lines), "ok: Ready");
  assertNoValues(result.out, [realData, linkToDir, base.root]);
});

// Fault: only the link's own path was checked, so a data folder link into a repository passed.
test("a data folder link that points into a repository is refused", async (t) => {
  const base = install(t);
  const port = String(await freePort());
  const repo = join(base.root, "repo");
  mkdirSync(join(repo, ".git"), { recursive: true });
  const actual = join(repo, "actual-data");
  mkdirSync(actual);
  chmodSync(actual, 0o700);
  const link = join(base.root, "linked-data");
  symlinkSync(actual, link, "dir");
  const result = await doctor(base, { AGNTI_PORT: port }, [link]);
  assert.equal(result.code, 1, result.out);
  assertPlain(result.lines);
  assert.ok(result.lines.some((line) => line.startsWith("problem: ") && /inside a git repository/.test(line)), result.out);
  assertNoValues(result.out, [actual, link, base.root]);

  // A folder that is not there yet, under the link, would be made inside the repository.
  const below = await doctor(base, { AGNTI_PORT: port }, [join(link, "new", "data")]);
  assert.ok(below.lines.some((line) => /inside a git repository/.test(line)), below.out);
});

test("a malformed settings file line exits 1 and never repeats the line", async (t) => {
  const base = install(t);
  const data = dataFolder(base);
  const port = String(await freePort());
  const hidden = marker("v");
  const file = writeEnvFile(base, [
    `AGNTI_DATA_DIR=${data}`,
    `AGNTI_PORT=${port}`,
    hidden,
    `bad name=${hidden}`,
  ]);
  const result = await doctor(base, {}, ["--env-file", file]);
  assert.equal(result.code, 1, result.out);
  assertPlain(result.lines);
  assert.match(result.out, /settings file line 3 is not NAME=value/);
  assert.match(result.out, /settings file line 4 has an invalid setting name/);
  assert.equal(lastLine(result.lines), "problem: 2 things to fix");
  assertNoValues(result.out, [hidden, `bad name=${hidden}`, base.root]);
});

test("an unreadable or directory settings file exits 1 without printing its path", async (t) => {
  const base = install(t);
  const hidden = marker("w");
  const dir = join(base.root, hidden + "-dir");
  mkdirSync(dir);
  let result = await doctor(base, {}, ["--env-file", dir]);
  assert.equal(result.code, 1, result.out);
  assertPlain(result.lines);
  assert.match(result.out, /could not read the settings file/);
  assertNoValues(result.out, [dir, hidden, base.root]);

  const file = join(base.root, hidden + "-file");
  writeFileSync(file, "AGNTI_DATA_DIR=/example/data\n");
  chmodSync(file, 0o000);
  try {
    result = await doctor(base, {}, ["--env-file", file]);
  } finally {
    chmodSync(file, 0o600);
  }
  assert.equal(result.code, 1, result.out);
  assertPlain(result.lines);
  assert.match(result.out, /could not read the settings file/);
  assertNoValues(result.out, [file, hidden, base.root]);
});

test("the exit code is 1 only for fatal findings and 0 for the rest", async (t) => {
  const base = install(t);
  const data = dataFolder(base);
  const port = String(await freePort());
  const cases = [
    { env: { AGNTI_PORTT: "1" }, expected: 0, pattern: /is not a setting/ },
    { env: { AGNTI_SECURE: "maybe" }, expected: 0, pattern: /AGNTI_SECURE must be true, false, 1 or 0/ },
    { env: { AGNTI_HOST: "https://bad" }, expected: 1, pattern: /AGNTI_HOST is not a valid network address/ },
    { env: { AGNTI_ORIGINS: "x".repeat(4001) }, expected: 1, pattern: /AGNTI_ORIGINS is too long/ },
    { env: { AGNTI_PORT: "70000" }, expected: 1, pattern: /AGNTI_PORT must be a whole number/ },
    {
      env: helperEnv(join(base.root, "missing-token")),
      expected: 0,
      pattern: /Workshop role is not set up correctly/,
    },
  ];
  for (const entry of cases) {
    const env = { AGNTI_PORT: port, ...entry.env };
    const result = await doctor(base, env, [data]);
    assert.equal(result.code, entry.expected, result.out);
    assertPlain(result.lines);
    assert.ok(
      result.lines.some((line) => line.startsWith("problem: ") && entry.pattern.test(line)),
      result.out,
    );
  }
});

test("the doctor does not create a missing data folder or anything beside it", async (t) => {
  const base = install(t);
  const port = String(await freePort());
  const missing = join(base.root, "not-created");
  const before = readdirSync(base.root).sort();
  const result = await doctor(base, {
    AGNTI_PORT: port,
    AGNTI_DATA_DIR: missing,
  }, []);
  assert.equal(result.code, 1, result.out);
  assertPlain(result.lines);
  assert.equal(existsSync(missing), false);
  assert.deepEqual(readdirSync(base.root).sort(), before);
  assertNoValues(result.out, [missing, base.root]);
});

function snapshotFolder(dir) {
  const out = {};
  for (const name of readdirSync(dir).sort()) {
    const at = join(dir, name);
    const info = statSync(at);
    out[name] = {
      mode: info.mode & 0o777,
      content: readFileSync(at).toString("base64"),
    };
  }
  return out;
}

// Fault: checking a record left two side files beside it in the data folder.
test("the doctor leaves the data folder and record exactly as they were", async (t) => {
  const base = install(t);
  const data = dataFolder(base);
  const store = new RecordStore({ path: join(data, "record.sqlite") });
  store.close();
  const port = String(await freePort());
  const before = snapshotFolder(data);
  const result = await doctor(base, { AGNTI_PORT: port }, [data]);
  assert.equal(result.code, 0, result.out);
  assertPlain(result.lines);
  assert.deepEqual(snapshotFolder(data), before);
});

// The record is open while AGNTI runs, and can be left part-way by a stop or a copy.
test("a record that is open, or was left part-way, is checked as it is now and no file is added or taken away", async (t) => {
  const base = install(t);
  const port = String(await freePort());
  const live = dataFolder(base, "live");
  const store = new RecordStore({ path: join(live, "record.sqlite") });
  const copied = dataFolder(base, "copied");
  try {
    // A newer schema number that is only in the side file: a reader that misses it says all is well.
    store.db.exec("PRAGMA user_version = 9999");
    for (const end of ["", "-wal"]) copyFileSync(join(live, `record.sqlite${end}`), join(copied, `record.sqlite${end}`));
    const names = readdirSync(live).sort();
    assert.deepEqual(names, ["record.sqlite", "record.sqlite-shm", "record.sqlite-wal"]);
    const open = await doctor(base, { AGNTI_PORT: port }, [live]);
    assert.match(open.out, /record is from a newer AGNTI version/);
    assert.deepEqual(readdirSync(live).sort(), names);

    const before = snapshotFolder(copied);
    const copies = () => readdirSync(tmpdir()).filter((name) => name.startsWith("agnti-doctor-copy-"));
    const scratch = copies();
    const left = await doctor(base, { AGNTI_PORT: port }, [copied]);
    assert.match(left.out, /record is from a newer AGNTI version/);
    assert.deepEqual(snapshotFolder(copied), before);
    assert.deepEqual(copies(), scratch, "the private copy is taken away");
    store.db.exec("PRAGMA user_version = " + (await import("../apps/server/src/record/schema.ts")).MIGRATIONS.length);
    assert.equal((await doctor(base, { AGNTI_PORT: port }, [live])).code, 0);
  } finally {
    store.close();
  }
});

// Fault: a header's name, which is part of the setting's value, was repeated in the problem line.
test("a chat header error never prints part of the AGNTI_MODEL_HEADERS value", async (t) => {
  const base = install(t);
  const data = dataFolder(base);
  const port = String(await freePort());
  const hidden = marker("x");
  const env = {
    AGNTI_PORT: port,
    AGNTI_MODEL: "local-model",
    AGNTI_MODEL_URL: `http://127.0.0.1:${await freePort()}`,
    AGNTI_MODEL_HEADERS: hidden + ": \x01",
  };
  const result = await doctor(base, env, [data]);
  assert.equal(result.code, 0, result.out);
  assertPlain(result.lines);
  assert.ok(result.lines.some((line) => line.startsWith("problem: ") && /chat is off/.test(line)), result.out);
  assertNoValues(result.out, [hidden, base.root]);
  assert.match(result.out, /AGNTI_MODEL_HEADERS has a header with an invalid value/);

  env.AGNTI_MODEL_HEADERS = "AuthoriZation: x";
  const reserved = await doctor(base, env, [data]);
  assertPlain(reserved.lines);
  assert.match(reserved.out, /AGNTI_MODEL_HEADERS must not set a header that the client sets itself/);
  assertNoValues(reserved.out, ["AuthoriZation"]);
});
