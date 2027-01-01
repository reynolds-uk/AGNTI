#!/usr/bin/env node
// Builds the factory status file from the loop's ledger and task files.
// Reads local files only and writes one JSON file. It opens no network connection.
//
//   node tools/factory-status.mjs --ledger <file> --tasks <folder> --out <file> [--loop running|paused|stopped] [--usage <file>]
//   [--patches <folder> --chain <file>]

import { lstatSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const MAX_TASKS = 200;
export const MAX_TITLE = 120;
export const MAX_ID = 160;
export const MAX_RUNNING = 16;
export const MAX_QUEUE = 50;
export const MAX_RECENT = 30;
export const MAX_NEEDS_YOU = 30;
export const MAX_NEEDS_YOU_TASK = 120;
export const MAX_REASON = 160;
export const MAX_HELD = 200;
export const MAX_WAITING = 400;
export const MAX_PATHS = 8;
export const MAX_PATH = 200;
export const MAX_WHEN = 40;
export const MAX_SECONDS = 30 * 24 * 60 * 60;
export const CLOSED_PREFIXES = [
  "apps/helper",
  "apps/gateway",
  "packages/isolation",
  "packages/engines",
  "apps/server/src/jobs",
  "apps/server/src/auth",
  "tools/checks",
];
export const FACTORY_LOOPS = ["running", "paused", "stopped"];
export const FACTORY_TASK_STATES = ["waiting", "running", "passed", "failed", "held"];
export const NEEDS_YOU_REASONS = [
  "failed-every-try",
  "refused-when-joined",
  "stopped-by-the-time-limit",
  "held",
];
const LOOPS = new Set(FACTORY_LOOPS);
const FAILED_RESULTS = new Set(["FAIL", "ERROR", "STOPPED", "SKIPPED"]);
const RECENT_RESULTS = new Set(["PASS", ...FAILED_RESULTS]);
const REFUSED_RESULTS = new Set(["SKIPPED"]);
const STOPPED_RESULT = "STOPPED";
const RUNNING_RESULT = "RUNNING";
const HEAT_RESULT = "HEAT";
const NOT_TRIED_RESULTS = new Set(["NOT TRIED", "NOT_TRIED"]);
const PLAIN_TASK_NAME = /^[A-Za-z0-9._-]{1,120}$/;

/** The id is the part of a task name before its first lowercase word. */
export function taskId(name) {
  const base = String(name ?? "")
    .replace(/^HOLD-/, "")
    .replace(/\.md$/i, "");
  const match = /^([A-Z0-9]+(?:-[A-Z0-9]+)*)/.exec(base);
  return (match ? match[1] : base.split("-")[0]).slice(0, MAX_ID);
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

/** True when a path is in a place a reviewer must read before it is applied. */
export function isClosedPath(path) {
  const value = String(path ?? "")
    .replace(/\\/g, "/")
    .replace(/^\.\//, "")
    .replace(/^\/+/, "");
  if (value === "package.json") return true;
  return CLOSED_PREFIXES.some((prefix) => value === prefix || value.startsWith(`${prefix}/`));
}

function cleanDiffPath(raw, stripPrefix) {
  let value = String(raw ?? "").trim();
  if (value.startsWith('"') && value.endsWith('"')) value = value.slice(1, -1);
  value = value.replace(/\\/g, "/");
  if (value === "/dev/null" || value === "dev/null") return null;
  if (stripPrefix && (value.startsWith("a/") || value.startsWith("b/"))) value = value.slice(2);
  value = value.replace(/^\.\/+/, "").replace(/^\/+/, "");
  value = value.replace(/^[A-Za-z]:\//, "");
  if (value === "") return null;
  return shortenHomePaths(value).slice(0, MAX_PATH);
}

/** Counts files, added and removed lines and paths in one unified diff. */
export function parseDiff(diffText) {
  const lines = String(diffText ?? "").split(/\r?\n/);
  const entries = [];
  let current = null;
  let inHunk = false;
  let added = 0;
  let removed = 0;

  const startEntry = (path = "", oldPath = "") => {
    current = { path, oldPath, headers: false };
    entries.push(current);
    inHunk = false;
    return current;
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    if (line.startsWith("diff --git ")) {
      const rest = line.slice("diff --git ".length);
      const match = / b\/(.+)$/.exec(rest);
      const raw = match ? match[1] : rest.trim().split(/\s+/).pop() ?? "";
      startEntry(cleanDiffPath(raw, true) ?? "", "");
      continue;
    }

    if (line.startsWith("@@")) {
      if (current === null) startEntry();
      inHunk = true;
      continue;
    }

    const isHeaderPair = line.startsWith("--- ") && (lines[i + 1] ?? "").startsWith("+++ ");
    if (line.startsWith("--- ") && (!inHunk || isHeaderPair)) {
      if (current === null || current.headers || inHunk) startEntry();
      current.headers = true;
      const path = cleanDiffPath(line.slice(4), true);
      if (path !== null) current.oldPath = path;
      continue;
    }
    if (line.startsWith("+++ ") && !inHunk) {
      if (current === null) startEntry();
      current.headers = true;
      const path = cleanDiffPath(line.slice(4), true);
      if (path !== null) current.path = path;
      continue;
    }
    if (line.startsWith("rename from ") || line.startsWith("copy from ")) {
      if (current === null) startEntry();
      const path = cleanDiffPath(line.replace(/^(?:rename|copy) from /, ""), false);
      if (path !== null) current.oldPath = path;
      continue;
    }
    if (line.startsWith("rename to ") || line.startsWith("copy to ")) {
      if (current === null) startEntry();
      const path = cleanDiffPath(line.replace(/^(?:rename|copy) to /, ""), false);
      if (path !== null) current.path = path;
      continue;
    }

    if (inHunk) {
      if (line.startsWith("+")) {
        added++;
        continue;
      }
      if (line.startsWith("-")) {
        removed++;
        continue;
      }
      if (line.startsWith(" ") || line.startsWith("\\")) continue;
      inHunk = false;
    }
  }

  const paths = [];
  for (const entry of entries) {
    const path = entry.path || entry.oldPath;
    if (path === "") continue;
    paths.push(path);
  }
  const closed = entries.some((entry) =>
    (entry.path !== "" && isClosedPath(entry.path)) ||
    (entry.oldPath !== "" && isClosedPath(entry.oldPath)),
  );
  return {
    files: paths.length,
    added,
    removed,
    paths,
    closed,
  };
}

/** Reads the added-task lines of a chain file, in order. */
export function parseChain(chainText) {
  const out = [];
  for (const raw of String(chainText ?? "").split(/\r?\n/)) {
    const line = raw.trim();
    if (line === "") continue;
    const match = /^(\S+)\s+chain\s+\+\s+([^\s(]+)/.exec(line);
    if (match === null) continue;
    const task = match[2].replace(/[.,;:]+$/, "");
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(task)) continue;
    out.push({ at: clip(match[1], MAX_WHEN), task: clip(task, MAX_ID) });
  }
  return out;
}

/** Counts the waiting patch files named by a chain file. */
export function buildWaiting(chainText, diffTexts) {
  const read = (task) => {
    if (diffTexts instanceof Map) return diffTexts.get(task);
    if (diffTexts && typeof diffTexts === "object") return diffTexts[task];
    return undefined;
  };
  let files = 0;
  let added = 0;
  let removed = 0;
  const changes = [];
  for (const entry of parseChain(chainText)) {
    const diffText = read(entry.task);
    if (typeof diffText !== "string") continue;
    const parsed = parseDiff(diffText);
    files += parsed.files;
    added += parsed.added;
    removed += parsed.removed;
    changes.push({
      task: entry.task,
      at: entry.at,
      files: parsed.files,
      added: parsed.added,
      removed: parsed.removed,
      paths: parsed.paths.slice(0, MAX_PATHS),
      closed: parsed.closed,
    });
  }
  return {
    total: changes.length,
    files,
    added,
    removed,
    changes: changes.slice(-MAX_WAITING),
  };
}

function parseLedger(ledgerText, now) {
  const lines = String(ledgerText ?? "").split(/\r?\n/);
  const results = new Map();
  const events = new Map();
  const recent = [];
  let heatStopsToday = 0;
  let lastResultTime = null;
  let seq = 0;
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
    const model = fields[2].trim();
    const result = fields[3].trim().toUpperCase();
    const secondsText = fields[4] ?? "";
    const reasonText = fields[6] ?? "";

    if (result === HEAT_RESULT) {
      if (isToday(time, now)) heatStopsToday++;
      continue;
    }
    if (NOT_TRIED_RESULTS.has(result)) continue;
    if (!RECENT_RESULTS.has(result) && result !== RUNNING_RESULT) continue;

    lastResultTime = time;
    const list = events.get(id) ?? [];
    list.push({ time, model, result, seq: seq++ });
    events.set(id, list);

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
    events,
    lastResultTime,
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

function safeNeedTask(id) {
  const task = clip(id, MAX_NEEDS_YOU_TASK);
  if (!PLAIN_TASK_NAME.test(task)) return null;
  if (task === "." || task === "..") return null;
  return task;
}

function timeOrder(text) {
  const raw = String(text ?? "").trim();
  if (/^\d{4}-\d{2}-\d{2}T/.test(raw)) {
    const value = Date.parse(raw);
    if (!Number.isNaN(value)) return { kind: "date", value };
  }
  const match = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(raw);
  if (match !== null) {
    const hour = Number(match[1]);
    const minute = Number(match[2]);
    const second = match[3] === undefined ? 0 : Number(match[3]);
    if (hour <= 23 && minute <= 59 && second <= 59) {
      return { kind: "clock", value: (hour * 60 + minute) * 60 + second };
    }
  }
  return null;
}

function compareNewestFirst(a, b) {
  if (a.order !== null && b.order !== null && a.order.kind === b.order.kind) {
    if (a.order.value !== b.order.value) return b.order.value - a.order.value;
  }
  if (a.seq !== b.seq) return b.seq - a.seq;
  return 0;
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
  chainText = undefined,
  diffTexts = undefined,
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
  const waitingPatches =
    chainText !== undefined && diffTexts !== undefined
      ? buildWaiting(chainText, diffTexts)
      : null;

  const needs = [];
  for (const record of records) {
    const task = safeNeedTask(record.id);
    if (task === null) continue;
    if (record.state === "waiting" || record.state === "running") continue;
    const events = ledger.events.get(record.id) ?? [];
    const latest = events.length > 0 ? events[events.length - 1] : null;
    if (events.length === 0) {
      if (record.heldFile) {
        needs.push({
          task,
          reason: "held",
          at: updatedAt,
          order: timeOrder(updatedAt),
          seq: Number.MAX_SAFE_INTEGER,
        });
      }
      continue;
    }
    if (latest.result === "PASS") continue;
    if (record.heldFile) {
      needs.push({
        task,
        reason: "held",
        at: latest.time,
        order: timeOrder(latest.time),
        seq: latest.seq,
      });
      continue;
    }
    const passedBefore = events.some((event) => event.seq < latest.seq && event.result === "PASS");
    if (REFUSED_RESULTS.has(latest.result) && passedBefore) {
      needs.push({
        task,
        reason: "refused-when-joined",
        at: latest.time,
        order: timeOrder(latest.time),
        seq: latest.seq,
      });
      continue;
    }
    const lastByModel = new Map();
    for (const event of events) lastByModel.set(event.model, event);
    const lastResults = [...lastByModel.values()];
    if (!lastResults.every((event) => FAILED_RESULTS.has(event.result))) continue;
    const reason = lastResults.every((event) => event.result === STOPPED_RESULT)
      ? "stopped-by-the-time-limit"
      : "failed-every-try";
    needs.push({
      task,
      reason,
      at: latest.time,
      order: timeOrder(latest.time),
      seq: latest.seq,
    });
  }
  needs.sort(compareNewestFirst);
  const needsYou = needs.slice(0, MAX_NEEDS_YOU).map(({ task, reason, at }) => ({
    task,
    reason,
    at,
  }));
  const idleSince =
    running.length === 0 && waiting.length === 0 ? ledger.lastResultTime : null;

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
    ...(waitingPatches === null ? {} : { waiting: waitingPatches }),
    ...(idleSince === null ? {} : { idleSince }),
    ...(needsYou.length === 0 ? {} : { needsYou }),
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
    return lstatSync(path).isFile();
  } catch {
    return false;
  }
}

function isFolder(path) {
  try {
    return lstatSync(path).isDirectory();
  } catch {
    return false;
  }
}

const OPTIONS = new Set(["ledger", "tasks", "out", "loop", "usage", "patches", "chain"]);

function main(argv) {
  const args = parseArgs(argv);
  if (Object.keys(args).some((key) => !OPTIONS.has(key))) return fail("factory-status: one of the options is not known");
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
  if (args.patches !== undefined && (!args.patches || !isFolder(args.patches))) {
    return fail("factory-status: the patches folder could not be read");
  }
  if (args.chain !== undefined && (!args.chain || !isFile(args.chain))) {
    return fail("factory-status: the chain file could not be read");
  }

  let ledgerText;
  let taskFiles;
  let usageText;
  let chainText;
  let diffTexts;
  try {
    ledgerText = readFileSync(args.ledger, "utf8");
    taskFiles = readTaskFiles(args.tasks);
    if (args.usage !== undefined) usageText = readFileSync(args.usage, "utf8");
    if (args.patches !== undefined && args.chain !== undefined) {
      chainText = readFileSync(args.chain, "utf8");
      diffTexts = new Map();
      for (const entry of parseChain(chainText)) {
        if (diffTexts.has(entry.task)) continue;
        const diffPath = join(args.patches, `${entry.task}.diff`);
        if (!isFile(diffPath)) continue;
        try {
          diffTexts.set(entry.task, readFileSync(diffPath, "utf8"));
        } catch { /* skip an unreadable patch */ }
      }
    }
  } catch {
    return fail("factory-status: the ledger, tasks folder, chain file or patches folder could not be read");
  }

  const status = buildStatus({
    ledgerText,
    taskFiles,
    loop: args.loop ?? "stopped",
    now: new Date(),
    usageText,
    ...(chainText === undefined ? {} : { chainText, diffTexts }),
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
