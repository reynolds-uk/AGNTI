// Tests for listing, explaining and checking the settings from the command line.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { SETTINGS } from "../apps/server/src/settings/registry.ts";

const TOOL = fileURLToPath(new URL("./settings.mjs", import.meta.url));
const EXAMPLE = fileURLToPath(new URL("../deploy/record/record.env.example", import.meta.url));
const CONFIG_PAGE = fileURLToPath(new URL("../docs/site/src/content/docs/run/configuration.md", import.meta.url));

function run(args, options = {}) {
  return spawnSync(process.execPath, [TOOL, ...args], {
    encoding: "utf8",
    timeout: 30_000,
    ...options,
  });
}

function tempFile(t, name, text) {
  const root = mkdtempSync(join(tmpdir(), "agnti-settings-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const path = join(root, name);
  writeFileSync(path, text, "utf8");
  return path;
}

function cleanEnv(extra = {}) {
  const env = {};
  for (const [name, value] of Object.entries(process.env)) {
    if (!name.startsWith("AGNTI_")) env[name] = value;
  }
  return { ...env, ...extra };
}

test("list prints every setting in groups with its type, default and what it does", () => {
  const result = run(["list"]);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, "");
  for (const title of ["Record", "Chat", "Jobs", "Workshop", "Phone notices", "Sign-in", "Other"]) {
    assert.match(result.stdout, new RegExp(`^${title}$`, "m"));
  }
  for (const setting of SETTINGS) {
    const line = result.stdout.split("\n").find((entry) => entry.trimStart().startsWith(`${setting.label}  ${setting.name}  `));
    assert.ok(line, `${setting.name} is listed`);
    assert.ok(line.indexOf(setting.label) < line.indexOf(setting.name), `${setting.name} label comes first`);
    assert.ok(line.includes(setting.type), `${setting.name} type`);
    assert.ok(line.includes(`default: ${setting.default ?? "none"}`), `${setting.name} default`);
    assert.ok(line.includes(setting.what), `${setting.name} what`);
  }
});

test("list --json prints the same rows as JSON", () => {
  const result = run(["list", "--json"]);
  assert.equal(result.status, 0, result.stderr);
  const rows = JSON.parse(result.stdout);
  assert.equal(Array.isArray(rows), true);
  assert.equal(rows.length, SETTINGS.length);
  for (const row of rows) {
    assert.deepEqual(Object.keys(row).sort(), ["default", "group", "label", "name", "type", "what"]);
    const definition = SETTINGS.find((setting) => setting.name === row.name);
    assert.ok(definition, row.name);
    assert.equal(row.label, definition.label);
    assert.equal(row.group, definition.group);
    assert.equal(row.type, definition.type);
    assert.equal(row.default, definition.default);
    assert.equal(row.what, definition.what);
  }
});

test("explain prints one setting in full with its label first and an example line", () => {
  const result = run(["explain", "AGNTI_PORT"]);
  assert.equal(result.status, 0, result.stderr);
  const lines = result.stdout.split("\n");
  assert.equal(lines[0], "Port");
  assert.match(result.stdout, /^AGNTI_PORT$/m);
  assert.match(result.stdout, /type: number/);
  assert.match(result.stdout, /default: 4317/);
  assert.match(result.stdout, /limits: from 1 to 65535/);
  assert.match(result.stdout, /needs restart: yes/);
  assert.match(result.stdout, /AGNTI_PORT=4317/);
});

test("explain never prints a secret value and names an example placeholder", () => {
  const hidden = ["/" + "hidden", "folder", "key"].join("-");
  const result = run(["explain", "AGNTI_HELPER_TOKEN_PATH"], {
    env: cleanEnv({ AGNTI_HELPER_TOKEN_PATH: hidden }),
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /secret: yes/);
  assert.match(result.stdout, /required: yes, when AGNTI_HELPER_URL is set/);
  assert.match(result.stdout, /AGNTI_HELPER_TOKEN_PATH=<path>/);
  assert.equal(result.stdout.includes(hidden), false);
});

test("an unknown name exits 1 and suggests the nearest known name", () => {
  const result = run(["explain", "AGNTI_DAT_DIR"]);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /AGNTI_DAT_DIR/);
  assert.match(result.stderr, /AGNTI_DATA_DIR/);
});

test("check --file passes the record environment example and shows secrets only as set or not set", () => {
  const result = run(["check", "--file", EXAMPLE]);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /AGNTI_HELPER_TOKEN_PATH: set/);
  assert.match(result.stdout, /AGNTI_MODEL_KEY_PATH: not set/);
  assert.match(result.stdout, /ok: every setting is valid/);
  assert.equal(result.stdout.includes("/Users/example/tok"), false);
});

test("check --file reports wrong types and values out of range", (t) => {
  const file = tempFile(t, "bad.env", [
    "AGNTI_DATA_DIR=/example/agnti-data",
    "AGNTI_PORT=not-a-number",
    "AGNTI_HELPER_EVERY_MS=999999",
    "AGNTI_SECURE=maybe",
    "",
  ].join("\n"));
  const result = run(["check", "--file", file]);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /AGNTI_PORT must be a whole number/);
  assert.match(result.stdout, /AGNTI_HELPER_EVERY_MS must be a whole number from 1000 to 60000/);
  assert.match(result.stdout, /AGNTI_SECURE must be true, false, 1 or 0/);
  assert.match(result.stdout, /3 problems found/);
});

test("check --file reports unknown names with the nearest known name", (t) => {
  const file = tempFile(t, "unknown.env", [
    "AGNTI_DATA_DIR=/example/agnti-data",
    "AGNTI_PORTT=4317",
    "",
  ].join("\n"));
  const result = run(["check", "--file", file]);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /AGNTI_PORTT is not a setting; did you mean AGNTI_PORT\?/);
});

test("check --file requires the data folder and the helper link settings together", (t) => {
  const missingData = tempFile(t, "no-data.env", "AGNTI_PORT=4317\n");
  const noData = run(["check", "--file", missingData]);
  assert.equal(noData.status, 1);
  assert.match(noData.stdout, /AGNTI_DATA_DIR is required/);

  const partial = tempFile(t, "partial.env", [
    "AGNTI_DATA_DIR=/example/agnti-data",
    "AGNTI_HELPER_URL=https://helper.example.test",
    "",
  ].join("\n"));
  const missing = run(["check", "--file", partial]);
  assert.equal(missing.status, 1);
  for (const name of [
    "AGNTI_HELPER_TOKEN_PATH",
    "AGNTI_ENGINE_RESEARCH",
    "AGNTI_ENGINE_BUILD",
    "AGNTI_ENGINE_VERSION",
    "AGNTI_JOB_MODELS",
  ]) {
    assert.match(missing.stdout, new RegExp(`${name} is required when AGNTI_HELPER_URL is set`));
  }

  const complete = tempFile(t, "complete.env", [
    "# a complete helper link test setup",
    "export AGNTI_DATA_DIR=\"/example/agnti-data\"",
    "AGNTI_HELPER_URL=https://helper.example.test",
    "AGNTI_HELPER_TOKEN_PATH=/keys/helper-token",
    "AGNTI_ENGINE_RESEARCH=example-research",
    "AGNTI_ENGINE_BUILD=example-build",
    "AGNTI_ENGINE_VERSION=1.0.0",
    "AGNTI_JOB_MODELS=example-model",
    "",
  ].join("\n"));
  const good = run(["check", "--file", complete]);
  assert.equal(good.status, 0, good.stdout + good.stderr);
  assert.match(good.stdout, /ok: every setting is valid/);
});

test("check never prints a secret value, even when another setting is wrong", (t) => {
  const hidden = ["/" + "private", "folder", "helper"].join("-");
  const file = tempFile(t, "secret.env", [
    "AGNTI_DATA_DIR=/example/agnti-data",
    "AGNTI_HELPER_URL=https://helper.example.test",
    `AGNTI_HELPER_TOKEN_PATH=${hidden}`,
    "AGNTI_HELPER_EVERY_MS=10",
    "",
  ].join("\n"));
  const result = run(["check", "--file", file]);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /AGNTI_HELPER_TOKEN_PATH: set/);
  assert.match(result.stdout, /AGNTI_HELPER_EVERY_MS/);
  assert.equal(result.stdout.includes(hidden), false);
  assert.equal(result.stderr.includes(hidden), false);
});

test("check reads the environment when --file is not given", () => {
  const good = run(["check"], {
    env: cleanEnv({ AGNTI_DATA_DIR: "/example/agnti-data", AGNTI_PORT: "4317" }),
  });
  assert.equal(good.status, 0, good.stdout + good.stderr);
  assert.match(good.stdout, /AGNTI_HELPER_TOKEN_PATH: not set/);
  assert.match(good.stdout, /ok: every setting is valid/);

  const bad = run(["check"], {
    env: cleanEnv({ AGNTI_DATA_DIR: "/example/agnti-data", AGNTI_PORT: "70000" }),
  });
  assert.equal(bad.status, 1);
  assert.match(bad.stdout, /AGNTI_PORT must be a whole number from 1 to 65535/);
});

test("diagnostics prints the bug-report summary from the environment without secrets", () => {
  const hidden = "agk_" + "x".repeat(32);
  const home = ["/" + "private", "folder"].join("-");
  const result = run(["diagnostics"], {
    env: cleanEnv({
      HOME: home,
      AGNTI_RELEASE: "2026.12.25",
      AGNTI_DATA_DIR: `${home}/agnti-data`,
      AGNTI_HELPER_TOKEN_PATH: `${home}/helper-key`,
      AGNTI_MODEL_HEADERS: `Authorization: Bearer ${hidden}`,
      AGNTI_HOST: "records.example.test",
    }),
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /^AGNTI diagnostics\n/);
  assert.match(result.stdout, /Version: 2026\.12\.25/);
  assert.match(result.stdout, /Schema: not known/);
  assert.match(result.stdout, new RegExp(`Node version: ${process.version.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`));
  assert.match(result.stdout, new RegExp(`Platform: ${process.platform}`));
  assert.match(result.stdout, /Your notes: not known/);
  assert.match(result.stdout, /AGNTI_DATA_DIR=~\/agnti-data/);
  assert.match(result.stdout, /AGNTI_HELPER_TOKEN_PATH=\(set\)/);
  assert.match(result.stdout, /AGNTI_MODEL_HEADERS=\(set\)/);
  assert.match(result.stdout, /AGNTI_HOST=\(set\)/);
  assert.equal(result.stdout.includes(hidden), false);
  assert.equal(result.stdout.includes(home), false);
  assert.equal(result.stdout.includes("records.example.test"), false);
});

test("diagnostics refuses extra arguments and the usage line names it", () => {
  const result = run(["diagnostics", "extra"]);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /node tools\/settings\.mjs diagnostics/);
});

test("the configuration page opens with the three commands", () => {
  const text = readFileSync(CONFIG_PAGE, "utf8").replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, "");
  assert.match(text, /^\s*```\nnode tools\/settings\.mjs list\nnode tools\/settings\.mjs explain AGNTI_DATA_DIR\nnode tools\/settings\.mjs check --file deploy\/record\/record\.env\.example\n```/);
});
