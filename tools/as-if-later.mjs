#!/usr/bin/env node
// Runs a command as if the machine's clock were some days ahead, and names tests that fail only then.
// Reads the test runner's TAP lines (`not ok <n> - <name>`) and the spec reporter's lines.

import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
export const SHIM = resolve(HERE, "as-if-later-shim.mjs");
export const DEFAULT_DAYS = [1, 7, 370];

export function parseArgs(argv) {
  let days = DEFAULT_DAYS;
  let i = 0;
  while (i < argv.length && argv[i] !== "--") {
    if (argv[i] !== "--days") return { error: `unknown argument: ${argv[i]}` };
    const value = argv[i + 1];
    if (value === undefined) return { error: "--days needs a comma-separated list" };
    const parsed = value.split(",").map((part) => Number(part.trim()));
    if (parsed.length === 0 || parsed.some((day) => !Number.isInteger(day) || day <= 0)) {
      return { error: `bad days: ${value}` };
    }
    days = parsed;
    i += 2;
  }
  if (argv[i] !== "--") return { error: "use -- before the command to run" };
  const command = argv.slice(i + 1);
  if (command.length === 0) return { error: "no command given after --" };
  return { days, command };
}

const ANSI = /\x1b\[[0-9;]*m/g;

function withoutDirective(raw) {
  return raw.replace(/\s+#\s*(?:SKIP|TODO)\b.*$/i, "").trim();
}

function hasDirective(raw) {
  return /#\s*(?:SKIP|TODO)\b/i.test(raw);
}

function withoutDuration(raw) {
  return raw.replace(/\s+\(\d+(?:\.\d+)?(?:ms|s)\)$/, "").trim();
}

export function parseResults(output) {
  const passed = new Set();
  const failed = new Set();
  for (const rawLine of String(output).split(/\r?\n/)) {
    const line = rawLine.replace(ANSI, "");
    const tapFail = /^\s*not ok \d+ - (.+?)\s*$/.exec(line);
    if (tapFail) {
      if (!hasDirective(tapFail[1])) failed.add(withoutDirective(tapFail[1]));
      continue;
    }
    const tapPass = /^\s*ok \d+ - (.+?)\s*$/.exec(line);
    if (tapPass) {
      if (!hasDirective(tapPass[1])) passed.add(withoutDirective(tapPass[1]));
      continue;
    }
    const specFail = /^\s*✖\s+(.+?)\s*$/.exec(line);
    if (specFail) {
      const name = withoutDuration(specFail[1]);
      if (name && !/^failing tests:?$/i.test(name)) failed.add(name);
      continue;
    }
    const specPass = /^\s*✔\s+(.+?)\s*$/.exec(line);
    if (specPass) {
      const name = withoutDuration(specPass[1]);
      if (name) passed.add(name);
    }
  }
  return { passed, failed };
}

function run(command, env) {
  const result = spawnSync(command[0], command.slice(1), {
    encoding: "utf8",
    env,
    maxBuffer: 64 * 1024 * 1024,
  });
  return {
    status: result.status,
    signal: result.signal,
    error: result.error,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
  };
}

function failedRun(label, result) {
  const detail = result.error ? result.error.message : `exit ${result.status ?? result.signal}`;
  process.stderr.write(`The command failed ${label} (${detail}).\n`);
  if (result.stdout.trim()) process.stderr.write(`${result.stdout.trimEnd()}\n`);
  if (result.stderr.trim()) process.stderr.write(`${result.stderr.trimEnd()}\n`);
}

export function main(argv) {
  const options = parseArgs(argv);
  if (options.error) {
    process.stderr.write(`as-if-later: ${options.error}\n`);
    return 2;
  }
  const { days, command } = options;

  const baseEnv = { ...process.env };
  delete baseEnv.SHIFT_DAYS;
  delete baseEnv.NODE_TEST_CONTEXT;
  const baseline = run(command, baseEnv);
  if (baseline.error || baseline.status !== 0) {
    failedRun("with no shift", baseline);
    return 2;
  }
  const before = parseResults(baseline.stdout);
  const dependent = new Set();

  for (const day of days) {
    const env = { ...baseEnv, SHIFT_DAYS: String(day) };
    const option = `--import ${SHIM}`;
    const existing = env.NODE_OPTIONS?.trim();
    env.NODE_OPTIONS = existing ? `${existing} ${option}` : option;
    const result = run(command, env);
    const after = parseResults(result.stdout);
    if (result.error || (result.status !== 0 && after.failed.size === 0)) {
      failedRun(`with ${day} ${day === 1 ? "day" : "days"} ahead`, result);
      return 2;
    }
    const names = [...after.failed].filter(
      (name) => before.passed.has(name) || before.passed.size === 0,
    );
    const label = `${day} ${day === 1 ? "day" : "days"} ahead`;
    if (names.length === 0) {
      process.stdout.write(`${label}: no test fails\n`);
      continue;
    }
    process.stdout.write(`${label}:\n`);
    for (const name of names) {
      process.stdout.write(`  ${name}\n`);
      dependent.add(name);
    }
  }

  if (dependent.size === 0) {
    process.stdout.write("No test depends on the date.\n");
    return 0;
  }
  process.stdout.write(`${dependent.size} tests depend on the date.\n`);
  return 1;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) process.exitCode = main(process.argv.slice(2));
