// Tests for the Settings section of the install doctor.
import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { runDoctor, settingsOfSetup } from "./doctor.mjs";

const TOOL = fileURLToPath(new URL("./doctor.mjs", import.meta.url));

function tempRoot(t) {
  const root = mkdtempSync(join(tmpdir(), "agnti-doctor-settings-"));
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
  const data = join(root, "data");
  mkdirSync(data, { recursive: true });
  chmodSync(data, 0o700);
  return { root, app, data };
}

function freePort() {
  return new Promise((ok, fail) => {
    const server = createServer();
    server.once("error", fail);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") return fail(new Error("no port"));
      const port = address.port;
      server.close((error) => (error ? fail(error) : ok(port)));
    });
  });
}

function writeEnvFile(t, base, lines) {
  const file = join(base.root, "record.env");
  writeFileSync(file, `${lines.join("\n")}\n`, "utf8");
  return file;
}

async function doctor(base, argv, env = {}) {
  const lines = [];
  const code = await runDoctor(argv, env, {
    repoRoot: base.app,
    log: (line) => lines.push(line),
  });
  return { code, lines, out: lines.join("\n") };
}

function lastLine(lines) {
  return lines.at(-1) ?? "";
}

test("an env file is checked and secrets show only set or not set", async (t) => {
  const base = install(t);
  const port = await freePort();
  const marker = "agk_" + "s".repeat(32);
  const keyPath = join(base.root, "model-key-" + marker);
  const file = writeEnvFile(t, base, [
    "# a complete record environment",
    `AGNTI_DATA_DIR=${base.data}`,
    `AGNTI_PORT=${port}`,
    "AGNTI_MODEL_URL=http://127.0.0.1:11434",
    `AGNTI_MODEL_KEY_PATH=${keyPath}`,
  ]);
  const { code, lines, out } = await doctor(base, ["--env-file", file], {});
  assert.equal(code, 0, out);
  assert.equal(lastLine(lines), "ok: Ready");
  assert.ok(lines.some((line) => line.startsWith("ok: Settings: ")), out);
  assert.match(out, /AGNTI_MODEL_KEY_PATH: set/);
  assert.match(out, /AGNTI_HELPER_TOKEN_PATH: not set/);
  assert.equal(out.includes(marker), false);
  assert.equal(out.includes(keyPath), false);
  assert.equal(out.includes(base.data), false);
  assert.equal(/worth setting AGNTI_MODEL_URL/.test(out), false);
});

test("an unknown setting suggests the nearest known name and does not stop starting", async (t) => {
  const base = install(t);
  const port = await freePort();
  const marker = "agk_" + "u".repeat(32);
  const file = writeEnvFile(t, base, [
    `AGNTI_DATA_DIR=${base.data}`,
    `AGNTI_PORT=${port}`,
    `AGNTI_PORTT=${marker}`,
    "",
  ]);
  const { code, lines, out } = await doctor(base, ["--env-file", file], {});
  assert.equal(code, 0, out);
  assert.match(out, /problem: Settings: AGNTI_PORTT is not a setting; did you mean AGNTI_PORT\?/);
  assert.match(lastLine(lines), /^problem: \d+ things? to fix$/);
  assert.equal(out.includes(marker), false);
});

test("wrong types and out-of-range values are named without their values", async (t) => {
  const base = install(t);
  const port = await freePort();
  const marker = "agk_" + "r".repeat(32);
  const file = writeEnvFile(t, base, [
    `AGNTI_DATA_DIR=${base.data}`,
    `AGNTI_PORT=${port}`,
    `AGNTI_SECURE=${marker}`,
    "AGNTI_HELPER_EVERY_MS=999999",
    "",
  ]);
  const { code, lines, out } = await doctor(base, ["--env-file", file], {});
  assert.equal(code, 0, out);
  assert.match(out, /AGNTI_SECURE must be true, false, 1 or 0/);
  assert.match(out, /AGNTI_HELPER_EVERY_MS must be a whole number from 1000 to 60000/);
  assert.equal(lastLine(lines), "problem: 2 things to fix");
  assert.equal(out.includes(marker), false);
});

test("a bad startup setting exits 1", async (t) => {
  const base = install(t);
  const file = writeEnvFile(t, base, [
    `AGNTI_DATA_DIR=${base.data}`,
    "AGNTI_PORT=99999",
    "",
  ]);
  const { code, lines, out } = await doctor(base, ["--env-file", file], {});
  assert.equal(code, 1, out);
  assert.match(out, /AGNTI_PORT must be a whole number from 1 to 65535/);
  assert.match(lastLine(lines), /^problem: \d+ things? to fix$/);
});

test("a problem that does not stop starting exits 0 and says how many to fix", async (t) => {
  const base = install(t);
  const port = await freePort();
  const marker = "agk_" + "o".repeat(32);
  const file = writeEnvFile(t, base, [
    `AGNTI_DATA_DIR=${base.data}`,
    `AGNTI_PORT=${port}`,
    "AGNTI_MODEL=local-model",
    `AGNTI_MODEL_URL=${marker}`,
    "",
  ]);
  const { code, lines, out } = await doctor(base, ["--env-file", file], {});
  assert.equal(code, 0, out);
  assert.match(out, /problem: (.*chat is off|Settings: AGNTI_MODEL_URL.*not a valid web address)/);
  assert.match(lastLine(lines), /^problem: \d+ things? to fix$/);
  assert.equal(out.includes(marker), false);
});

test("missing chat model address and backup place are suggested with docs pages", async (t) => {
  const base = install(t);
  const port = await freePort();
  const file = writeEnvFile(t, base, [
    `AGNTI_DATA_DIR=${base.data}`,
    `AGNTI_PORT=${port}`,
    "",
  ]);
  const { code, lines, out } = await doctor(base, ["--env-file", file], {});
  assert.equal(code, 0, out);
  const suggestion = lines.find((line) => /worth setting AGNTI_MODEL_URL/.test(line));
  assert.ok(suggestion, out);
  assert.match(suggestion, /AGNTI_MODEL_URL/);
  assert.match(suggestion, /\/run\/models\/|\/run\/configuration\//);
  const backup = lines.find((line) => /backup folder/.test(line));
  assert.ok(backup, out);
  assert.match(backup, /\/run\/backups\/|\/run\/nightly-backup\//);
  assert.equal(lastLine(lines), "ok: Ready");
});

test("the command uses --env-file instead of the process environment and stays quiet", async (t) => {
  const base = install(t);
  const port = await freePort();
  const marker = "agk_" + "q".repeat(32);
  const tokenPath = join(base.root, "helper-token-" + marker);
  const file = writeEnvFile(t, base, [
    `AGNTI_DATA_DIR=${base.data}`,
    `AGNTI_PORT=${port}`,
    "AGNTI_MODEL_URL=http://127.0.0.1:11434",
    `AGNTI_HELPER_TOKEN_PATH=${tokenPath}`,
    "",
  ]);
  const env = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (!key.startsWith("AGNTI_")) env[key] = value;
  }
  env.AGNTI_DATA_DIR = join(base.root, "missing-data");
  env.AGNTI_PORT = "not-a-port";
  const result = spawnSync(process.execPath, [TOOL, "--env-file", file], {
    encoding: "utf8",
    env,
    timeout: 15000,
  });
  assert.equal(result.signal, null, result.stderr);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /Settings: /);
  assert.match(result.stdout, /AGNTI_HELPER_TOKEN_PATH: set/);
  assert.match(result.stdout, /^(ok: Ready|problem: \d+ things? to fix)$/m);
  assert.equal(result.stdout.includes(marker), false);
  assert.equal(result.stderr.includes("Warning"), false, result.stderr);
  assert.equal(result.stderr.includes("warning"), false, result.stderr);
});

test("an unreadable env file is reported plainly and exits 1", async (t) => {
  const base = install(t);
  const missing = join(base.root, "missing.env");
  const { code, lines, out } = await doctor(base, ["--env-file", missing], {});
  assert.equal(code, 1, out);
  assert.match(out, /problem: could not read the settings file/);
  assert.match(lastLine(lines), /^problem: 1 thing to fix$/);
  assert.equal(out.includes(missing), false);
  assert.equal(out.includes(base.root), false);
});

// Fault: the guide says to run the doctor and nothing more, and it then looked at nothing that ./setup had made.
test("with nothing said, the settings that ./setup wrote are the ones checked", async (t) => {
  const base = install(t);
  assert.equal(settingsOfSetup(base.root), null);
  assert.equal(settingsOfSetup(undefined), null);

  const usual = join(base.root, ".agnti-data");
  mkdirSync(usual, { mode: 0o700 });
  writeFileSync(join(usual, "settings.env"), `AGNTI_DATA_DIR=${usual}\nAGNTI_PORT=${await freePort()}\n`);
  assert.equal(settingsOfSetup(base.root), join(usual, "settings.env"));

  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("AGNTI_")));
  const result = spawnSync(process.execPath, [TOOL], { encoding: "utf8", env: { ...env, HOME: base.root }, timeout: 15000 });
  assert.match(result.stdout, /^ok: data folder is set$/m);

  // A record kept in a folder of the person's own choosing.
  mkdirSync(join(base.root, ".config", "agnti"), { recursive: true });
  writeFileSync(join(base.root, ".config", "agnti", "setup.json"), JSON.stringify({ data: base.data }));
  assert.equal(settingsOfSetup(base.root), null);
  writeFileSync(join(base.data, "settings.env"), "");
  assert.equal(settingsOfSetup(base.root), join(base.data, "settings.env"));
});
