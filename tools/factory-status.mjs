#!/usr/bin/env node
// Builds the factory status file from the loop's ledger and task files.
// Reads local files only and writes one JSON file. It opens no network connection.
//
//   node tools/factory-status.mjs --ledger <file> --tasks <folder> --out <file> [--loop running|paused|stopped]

import { readFileSync, readdirSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const MAX_TASKS = 200;
export const MAX_TITLE = 120;
export const FACTORY_LOOPS = ["running", "paused", "stopped"];
export const FACTORY_TASK_STATES = ["waiting", "running", "passed", "failed", "held"];
const LOOPS = new Set(FACTORY_LOOPS);
const FAILED_RESULTS = new Set(["FAIL", "ERROR", "SKIPPED"]);
const RUNNING_RESULT = "RUNNING";

/** The id is the part of a task name before its first lowercase word. */
export function taskId(name) {
  const base = String(name ?? "")
    .replace(/^HOLD-/, "")
    .replace(/\.md$/i, "");
  const match = /^([A-Z0-9]+(?:-[A-Z0-9]+)*)/.exec(base);
  if (match) return match[1];
  return base.split("-")[0];
}

function titleFromFirstLine(firstLine) {
  let line = String(firstLine ?? "").split(/\r?\n/)[0].trim();
  line = line.replace(/^#\s*/, "");
  const colon = line.indexOf(":");
  if (colon !== -1) line = line.slice(colon + 1);
  return line.trim().slice(0, MAX_TITLE);
}

function parseLedger(ledgerText) {
  const lines = String(ledgerText ?? "").split(/\r?\n/);
  const results = new Map();
  // Line 1 is the header. Every other line is pipe-separated.
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (line === "") continue;
    const fields = line.split("|");
    if (fields.length < 4) continue;
    const id = taskId(fields[1]);
    if (id.trim() === "") continue;
    const result = fields[3].trim().toUpperCase();
    if (result !== "PASS" && result !== RUNNING_RESULT && !FAILED_RESULTS.has(result)) continue;

    const entry = results.get(id) ?? { passed: false, result: "" };
    if (result === "PASS") {
      entry.passed = true;
      entry.result = "PASS";
    } else if (!entry.passed) {
      // The last line wins, except that a PASS line always wins.
      entry.result = result;
    }
    results.set(id, entry);
  }
  return results;
}

function isTaskFile(name) {
  if (name.startsWith("_")) return false;
  if (name === "README.md") return false;
  return true;
}

/**
 * Pure function: returns the factory status object for the given ledger text,
 * task files ({ name, firstLine }), loop state and current time.
 */
export function buildStatus({ ledgerText = "", taskFiles = [], loop = "stopped", now = new Date() } = {}) {
  const updatedAt = now instanceof Date
    ? now.toISOString()
    : typeof now === "string"
      ? now
      : new Date(now).toISOString();
  const loopValue = LOOPS.has(loop) ? loop : "stopped";
  const ledger = parseLedger(ledgerText);

  const tasks = [];
  for (const file of taskFiles) {
    const name = String(file?.name ?? "");
    if (!isTaskFile(name)) continue;
    const id = taskId(name);
    if (id.trim() === "") continue;
    const fromLedger = ledger.get(id);
    let state = "waiting";
    if (fromLedger?.passed) state = "passed";
    else if (fromLedger?.result === RUNNING_RESULT) state = "running";
    else if (fromLedger && FAILED_RESULTS.has(fromLedger.result)) state = "failed";
    else if (name.startsWith("HOLD-")) state = "held";

    tasks.push({ id, title: titleFromFirstLine(file?.firstLine), state });
  }

  tasks.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  const today = { passed: 0, failed: 0 };
  for (const task of tasks) {
    if (task.state === "passed") today.passed++;
    else if (task.state === "failed") today.failed++;
  }

  const kept = tasks.length > MAX_TASKS ? tasks.slice(-MAX_TASKS) : tasks;
  return { updatedAt, loop: loopValue, today, tasks: kept };
}

function readTaskFiles(folder) {
  const entries = readdirSync(folder, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    if (!entry.name.endsWith(".md")) continue;
    const text = readFileSync(join(folder, entry.name), "utf8");
    files.push({ name: entry.name, firstLine: text.split(/\r?\n/)[0] ?? "" });
  }
  return files;
}

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith("--")) continue;
    const eq = arg.indexOf("=");
    if (eq !== -1) {
      args[arg.slice(2, eq)] = arg.slice(eq + 1);
    } else {
      const key = arg.slice(2);
      const value = argv[i + 1];
      if (value !== undefined && !value.startsWith("--")) {
        args[key] = value;
        i++;
      } else {
        args[key] = "";
      }
    }
  }
  return args;
}

function fail(message) {
  process.stderr.write(`${message}\n`);
  return 1;
}

function isFile(path) {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

function isFolder(path) {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

function main(argv) {
  const args = parseArgs(argv);
  if (!args.ledger) return fail("factory-status: --ledger is required");
  if (!args.tasks) return fail("factory-status: --tasks is required");
  if (!args.out) return fail("factory-status: --out is required");
  if (args.loop !== undefined && !LOOPS.has(args.loop)) {
    return fail("factory-status: --loop must be running, paused or stopped");
  }
  if (!isFile(args.ledger)) return fail("factory-status: the ledger file could not be read");
  if (!isFolder(args.tasks)) return fail("factory-status: the tasks folder could not be read");

  let ledgerText;
  let taskFiles;
  try {
    ledgerText = readFileSync(args.ledger, "utf8");
    taskFiles = readTaskFiles(args.tasks);
  } catch {
    return fail("factory-status: the ledger or tasks folder could not be read");
  }

  const status = buildStatus({
    ledgerText,
    taskFiles,
    loop: args.loop ?? "stopped",
    now: new Date(),
  });
  const text = `${JSON.stringify(status, null, 2)}\n`;
  const outPath = resolve(args.out);
  const folder = dirname(outPath);
  const tempPath = join(folder, `.${basename(outPath)}.${process.pid}.${Date.now()}.tmp`);
  try {
    writeFileSync(tempPath, text, "utf8");
    renameSync(tempPath, outPath);
  } catch {
    try {
      unlinkSync(tempPath);
    } catch { /* nothing to remove */ }
    return fail("factory-status: the status file could not be written");
  }
  return 0;
}

const isMain = process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  process.exitCode = main(process.argv.slice(2));
}
