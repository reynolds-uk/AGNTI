#!/usr/bin/env node
// Builds the factory status file from the loop's ledger and task files.
// Reads local files only and writes one JSON file. It opens no network connection.
//
//   node tools/factory-status.mjs --ledger <file> --tasks <folder> --out <file> [--loop running|paused|stopped] [--usage <file>]

import { readFileSync, readdirSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const MAX_TASKS = 200;
export const MAX_TITLE = 120;
export const MAX_ID = 160;
export const MAX_RUNNING = 16;
export const MAX_QUEUE = 50;
export const MAX_RECENT = 30;
export const MAX_REASON = 160;
export const MAX_HELD = 200;
export const MAX_WHEN = 40;
export const MAX_SECONDS = 30 * 24 * 60 * 60;
export const FACTORY_LOOPS = ["running", "paused", "stopped"];
export const FACTORY_TASK_STATES = ["waiting", "running", "passed", "failed", "held"];
const LOOPS = new Set(FACTORY_LOOPS);
const FAILED_RESULTS = new Set(["FAIL", "ERROR", "STOPPED", "SKIPPED"]);
const RECENT_RESULTS = new Set(["PASS", ...FAILED_RESULTS]);
const RUNNING_RESULT = "RUNNING";
const HEAT_RESULT = "HEAT";
const NOT_TRIED_RESULTS = new Set(["NOT TRIED", "NOT_TRIED"]);

/** The id is the part of a task name before its first lowercase word. */
export function taskId(name) {
  const base = String(name ?? "")
    .replace(/^HOLD-/, "")
    .replace(/\.md$/i, "");
  const match = /^([A-Z0-9]+(?:-[A-Z0-9]+)*)/.exec(base);
  if (match) return match[1];
  return base.split("-")[0];
}

function clip(text, max) {
  return String(text ?? "").slice(0, max);
}

function titleFromFirstLine(firstLine) {
  let line = String(firstLine ?? "").split(/\r?\n/)[0].trim();
  line = line.replace(/^#\s*/, "");
  const colon = line.indexOf(":");
  if (colon !== -1) line = line.slice(colon + 1);
  return line.trim().slice(0, MAX_TITLE);
}

function parseSeconds(value) {
  const first = String(value ?? "").trim().split(/\s+/)[0] ?? "";
  if (!/^\d+(?:\.\d+)?$/.test(first)) return null;
  const seconds = Number(first);
  if (!Number.isFinite(seconds) || seconds < 0) return null;
  return Math.min(Math.floor(seconds), MAX_SECONDS);
}

function secondsForRun(secondsText, timeText, now) {
  const fromColumn = parseSeconds(secondsText);
  if (fromColumn !== null) return fromColumn;
  const raw = String(timeText ?? "").trim();
  if (/^\d{4}-\d{2}-\d{2}T/.test(raw)) {
    const started = Date.parse(raw);
    if (!Number.isNaN(started)) {
      return Math.min(MAX_SECONDS, Math.max(0, Math.floor((now.getTime() - started) / 1000)));
    }
  }
  return 0;
}

function isToday(timeText, now) {
  const raw = String(timeText ?? "").trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw);
  if (match === null) return true;
  return (
    Number(match[1]) === now.getUTCFullYear() &&
    Number(match[2]) === now.getUTCMonth() + 1 &&
    Number(match[3]) === now.getUTCDate()
  );
}

/** Cuts any path under a home folder to its last two parts so no home folder is named. */
function shortenHomePaths(text) {
  let out = String(text ?? "");
  const home = homedir().replace(/[\\/]+$/, "");
  if (home.length > 1) {
    out = out.split(`${home}/`).join("~/").split(`${home}\\`).join("~/");
  }
  const pattern =
    /(?:(?:[A-Za-z]:)?[\\/](?:Users|home)[\\/][^\\/\s]+(?:[\\/][^\s"'`<>|,;)]*)?|~[\\/][^\s"'`<>|,;)]*)/g;
  return out.replace(pattern, (match) => {
    const parts = match.replace(/\\/g, "/").split("/").filter(Boolean);
    let rest;
    if (parts[0] === "~") rest = parts.slice(1);
    else if (/^[A-Za-z]:$/.test(parts[0] ?? "")) rest = parts.slice(3);
    else rest = parts.slice(2);
    return rest.slice(-2).join("/") || "home";
  });
}

function cleanReason(value) {
  let text = String(value ?? "")
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  text = shortenHomePaths(text).trim();
  if (text.length > MAX_REASON) text = text.slice(0, MAX_REASON).trim();
  return text;
}

/** Reads the last non-empty line of a usage file and returns week and month percents. */
export function parseUsage(usageText) {
  const lines = String(usageText ?? "").split(/\r?\n/);
  let line = "";
  for (let i = lines.length - 1; i >= 0; i--) {
    if (lines[i].trim() !== "") {
      line = lines[i].trim();
      break;
    }
  }
  if (line === "") return null;

  const read = (label) => {
    const match = new RegExp(
      `${label}\\s*(?:percent)?\\s*[:=]?\\s*(-?\\d+(?:\\.\\d+)?)\\s*%?`,
      "i",
    ).exec(line);
    return match === null ? null : Number(match[1]);
  };
  let week = read("week");
  let month = read("month");
  if (week === null || month === null) {
    const percents = [...line.matchAll(/(-?\d+(?:\.\d+)?)\s*%/g)].map((match) => Number(match[1]));
    const withoutDate = line.replace(/\b\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2})?)?\b/g, " ");
    const numbers = [...withoutDate.matchAll(/-?\d+(?:\.\d+)?/g)].map((match) => Number(match[0]));
    const found = percents.length >= 2 ? percents : numbers;
    if (week === null && found.length > 0) week = found[0];
    if (month === null && found.length > 1) month = found[1];
  }
  if (week === null || month === null) return null;
  if (!Number.isFinite(week) || !Number.isFinite(month)) return null;
  if (week < 0 || week > 100 || month < 0 || month > 100) return null;
  return { week, month };
}

function parseLedger(ledgerText, now) {
  const lines = String(ledgerText ?? "").split(/\r?\n/);
  const results = new Map();
  const recent = [];
  let heatStopsToday = 0;
  // Line 1 is the header. Every other line is pipe-separated:
  // time|task|model|result|seconds|tokens|reason|run folder
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (line === "") continue;
    const fields = line.split("|");
    if (fields.length < 4) continue;
    const time = clip(fields[0].trim(), MAX_WHEN);
    const id = taskId(fields[1].trim());
    if (id.trim() === "") continue;
    const result = fields[3].trim().toUpperCase();
    const secondsText = fields[4] ?? "";
    const reasonText = fields[6] ?? "";

    if (result === HEAT_RESULT) {
      if (isToday(time, now)) heatStopsToday++;
      continue;
    }
    if (NOT_TRIED_RESULTS.has(result)) continue;
    if (!RECENT_RESULTS.has(result) && result !== RUNNING_RESULT) continue;

    const entry = results.get(id) ?? { passed: false, result: "", run: null };
    if (result === "PASS") {
      entry.passed = true;
      entry.result = "PASS";
      entry.run = null;
    } else if (result === RUNNING_RESULT) {
      if (!entry.passed) {
        entry.result = RUNNING_RESULT;
        entry.run = { time, seconds: secondsForRun(secondsText, time, now) };
      }
    } else if (FAILED_RESULTS.has(result)) {
      if (!entry.passed) {
        entry.result = result;
        entry.run = null;
      }
    }
    results.set(id, entry);

    if (RECENT_RESULTS.has(result)) {
      const passed = result === "PASS";
      const item = { task: clip(id, MAX_ID), passed, when: time };
      if (!passed) {
        const reason = cleanReason(reasonText);
        item.reason = reason === "" ? "No reason given" : reason;
      }
      recent.push(item);
    }
  }

  let passesAllTime = 0;
  for (const entry of results.values()) {
    if (entry.passed) passesAllTime++;
  }
  return {
    results,
    recent: recent.slice(-MAX_RECENT),
    heatStopsToday,
    passesAllTime,
  };
}

function isTaskFile(name) {
  if (name.startsWith("_")) return false;
  if (name === "README.md") return false;
  return true;
}

/**
 * Pure function: returns the factory status object for the given ledger text,
 * task files ({ name, firstLine }), loop state, current time and usage text.
 */
export function buildStatus({
  ledgerText = "",
  taskFiles = [],
  loop = "stopped",
  now = new Date(),
  usageText = undefined,
} = {}) {
  const updatedAt = now instanceof Date
    ? now.toISOString()
    : typeof now === "string"
      ? now
      : new Date(now).toISOString();
  const nowDate = now instanceof Date ? now : new Date(now);
  const loopValue = LOOPS.has(loop) ? loop : "stopped";
  const ledger = parseLedger(ledgerText, nowDate);

  const records = [];
  for (const file of taskFiles) {
    const name = String(file?.name ?? "");
    if (!isTaskFile(name)) continue;
    const id = taskId(name);
    if (id.trim() === "") continue;
    const fromLedger = ledger.results.get(id);
    let state = "waiting";
    if (fromLedger?.passed) state = "passed";
    else if (fromLedger?.result === RUNNING_RESULT) state = "running";
    else if (fromLedger && FAILED_RESULTS.has(fromLedger.result)) state = "failed";
    else if (name.startsWith("HOLD-")) state = "held";

    records.push({
      id,
      title: titleFromFirstLine(file?.firstLine),
      state,
      heldFile: name.startsWith("HOLD-"),
    });
  }

  records.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  const today = { passed: 0, failed: 0 };
  for (const task of records) {
    if (task.state === "passed") today.passed++;
    else if (task.state === "failed") today.failed++;
  }

  const running = [];
  for (const [id, entry] of ledger.results) {
    if (entry.passed || entry.result !== RUNNING_RESULT || entry.run === null) continue;
    running.push({
      lane: running.length + 1,
      task: clip(id, MAX_ID),
      seconds: entry.run.seconds,
    });
    if (running.length >= MAX_RUNNING) break;
  }

  const waiting = records.filter((record) => record.state === "waiting");
  const queue = {
    tasks: waiting.slice(0, MAX_QUEUE).map((record) => ({
      id: clip(record.id, MAX_ID),
      title: record.title,
    })),
    rest: Math.max(0, waiting.length - MAX_QUEUE),
  };

  const held = records
    .filter((record) => record.heldFile)
    .slice(0, MAX_HELD)
    .map((record) => ({ id: clip(record.id, MAX_ID), title: record.title }));

  const tasks = records.map(({ id, title, state }) => ({ id, title, state }));
  const kept = tasks.length > MAX_TASKS ? tasks.slice(-MAX_TASKS) : tasks;
  const usage = usageText === undefined ? null : parseUsage(usageText);

  return {
    updatedAt,
    loop: loopValue,
    today,
    tasks: kept,
    running,
    queue,
    recent: ledger.recent,
    held,
    heatStopsToday: ledger.heatStopsToday,
    ...(usage === null ? {} : { usage }),
    passesAllTime: ledger.passesAllTime,
  };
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
  if (args.usage !== undefined && (!args.usage || !isFile(args.usage))) {
    return fail("factory-status: the usage file could not be read");
  }

  let ledgerText;
  let taskFiles;
  let usageText;
  try {
    ledgerText = readFileSync(args.ledger, "utf8");
    taskFiles = readTaskFiles(args.tasks);
    if (args.usage !== undefined) usageText = readFileSync(args.usage, "utf8");
  } catch {
    return fail("factory-status: the ledger or tasks folder could not be read");
  }

  const status = buildStatus({
    ledgerText,
    taskFiles,
    loop: args.loop ?? "stopped",
    now: new Date(),
    usageText,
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
