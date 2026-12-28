#!/usr/bin/env node
// A tiny reference factory: runs waiting tasks in throwaway clones and writes Contract 1 files.
// Reads and writes local files and runs git locally; opens no network connection.
//
//   node tools/factory-reference.mjs --dir <shared folder> --repo <git repository> --run '<command>'

import {
  lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync,
  renameSync, rmSync, statSync, unlinkSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { buildStatus, parseChain, taskId } from "./factory-status.mjs";

const HEADER = "time|task|model|result|model seconds|tokens|reason|run folder";
const SAFE_TASK = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const MAX_STATUS = 256 * 1024;
const TASK_ENV = ["AGNTI", "TASK", "FILE"].join("_");
let tempCount = 0;

function fail(message, code = 2) {
  process.stderr.write(`factory-reference: ${message}\n`);
  return code;
}

function regular(path) {
  try {
    const info = lstatSync(path);
    return info.isFile() && !info.isSymbolicLink();
  } catch {
    return false;
  }
}

function realFolder(path) {
  try {
    const info = lstatSync(path);
    return info.isDirectory() && !info.isSymbolicLink();
  } catch {
    return false;
  }
}

function readSafe(path, max = Infinity) {
  const info = lstatSync(path);
  if (!info.isFile() || info.isSymbolicLink() || info.size > max) return null;
  return readFileSync(path, "utf8");
}

function writeAtomic(path, text) {
  let info = null;
  try { info = lstatSync(path); } catch { /* a new output file */ }
  if (info !== null && (!info.isFile() || info.isSymbolicLink())) {
    throw new Error("output is not a regular file");
  }
  const temp = `${path}.${process.pid}.${tempCount++}.tmp`;
  try {
    writeFileSync(temp, text, { encoding: "utf8", flag: "wx" });
    renameSync(temp, path);
  } catch (error) {
    try { unlinkSync(temp); } catch { /* nothing to remove */ }
    throw error;
  }
}

function markersProblem(text) {
  const lines = String(text).split(/\r?\n/);
  const may = lines.flatMap((line, i) => (line.startsWith("**May touch:**") ? [i] : []));
  const done = lines.flatMap((line, i) => (line.startsWith("**Done when:**") ? [i] : []));
  if (may.length === 0) return "The task file is missing its May touch line";
  if (may.length > 1) return "The task file has more than one May touch line";
  if (done.length === 0) return "The task file is missing its Done when line";
  if (done.length > 1) return "The task file has more than one Done when line";
  let i = done[0] + 1;
  while (i < lines.length && lines[i].trim() === "") i++;
  if (i >= lines.length || !lines[i].trim().startsWith("```")) {
    return "The task file has no fenced Done when block";
  }
  for (i++; i < lines.length; i++) {
    if (lines[i].trim().startsWith("```")) return null;
  }
  return "The task file's Done when block is not closed";
}

function git(args, cwd) {
  const env = { ...process.env, GIT_TERMINAL_PROMPT: "0" };
  for (const key of ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_OBJECT_DIRECTORY",
    "GIT_ALTERNATE_OBJECT_DIRECTORIES", "GIT_COMMON_DIR", "GIT_PREFIX"]) delete env[key];
  return spawnSync("git", args, { cwd, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}

function passedIds(path) {
  const out = new Set();
  try {
    const text = readSafe(path, MAX_STATUS);
    const body = text === null ? null : JSON.parse(text);
    if (body && Array.isArray(body.tasks)) {
      for (const task of body.tasks) {
        if (task && task.state === "passed" && typeof task.id === "string") out.add(task.id);
      }
    }
  } catch { /* treat an unreadable old status as none */ }
  return out;
}

function parseArgs(argv) {
  const args = { dir: null, repo: null, command: null };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--dir" || arg === "--repo" || arg === "--run") {
      const value = argv[i + 1];
      if (value === undefined) return null;
      if (arg === "--dir") args.dir = value;
      else if (arg === "--repo") args.repo = value;
      else args.command = value;
      i++;
    } else if (arg.startsWith("--dir=")) args.dir = arg.slice(6);
    else if (arg.startsWith("--repo=")) args.repo = arg.slice(7);
    else if (arg.startsWith("--run=")) args.command = arg.slice(6);
    else return null;
  }
  return args.dir && args.repo && args.command ? args : null;
}

function main(argv) {
  const args = parseArgs(argv);
  if (args === null) {
    return fail("--dir <folder>, --repo <repository> and --run '<command>' are required");
  }
  const dir = resolve(args.dir);
  if (!realFolder(dir)) return fail("the shared folder is not a real folder");
  const tasksDir = join(dir, "tasks");
  if (!realFolder(tasksDir)) return fail("the tasks folder is not a real folder");
  const repo = resolve(args.repo);
  let repoInfo;
  try { repoInfo = statSync(repo); } catch { return fail("the repository folder could not be read"); }
  if (!repoInfo.isDirectory()) return fail("the repository path is not a folder");

  const changesDir = join(dir, "changes");
  let changesInfo = null;
  try { changesInfo = lstatSync(changesDir); } catch { /* create it below */ }
  if (changesInfo === null) mkdirSync(changesDir);
  else if (!realFolder(changesDir)) return fail("the changes folder is not a real folder");

  const orderPath = join(changesDir, "order.txt");
  const statusPath = join(dir, "factory-status.json");
  for (const path of [orderPath, statusPath]) {
    let info = null;
    try { info = lstatSync(path); } catch { /* absent is fine */ }
    if (info !== null && (!info.isFile() || info.isSymbolicLink())) {
      return fail("an output file is not a regular file");
    }
  }

  const entries = readdirSync(tasksDir, { withFileTypes: true })
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const files = [];
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith(".md")) continue;
    if (entry.name === "README.md" || entry.name.startsWith("_")) continue;
    const path = join(tasksDir, entry.name);
    if (!regular(path)) continue;
    let text;
    try { text = readFileSync(path, "utf8"); } catch { continue; }
    files.push({
      name: entry.name, base: entry.name.slice(0, -3), path, text,
      firstLine: text.split(/\r?\n/)[0] ?? "",
    });
  }

  let oldOrderText = "";
  try { oldOrderText = readSafe(orderPath, MAX_STATUS) ?? ""; } catch { /* treat as empty */ }
  const oldOrder = new Set();
  for (const entry of parseChain(oldOrderText)) {
    if (regular(join(changesDir, `${entry.task}.diff`))) oldOrder.add(entry.task);
  }
  const oldPassed = passedIds(statusPath);
  const outcomes = new Map();
  const newOrder = [];
  const now = new Date();
  const stamp = now.toISOString();

  for (const file of files) {
    if (file.name.startsWith("HOLD-") || !SAFE_TASK.test(file.base)) continue;
    if (oldPassed.has(taskId(file.name)) || oldOrder.has(file.base)) {
      outcomes.set(file.base, { passed: true });
      continue;
    }
    const problem = markersProblem(file.text);
    if (problem !== null) {
      outcomes.set(file.base, { passed: false, reason: problem });
      continue;
    }
    const temp = mkdtempSync(join(tmpdir(), "agnti-factory-reference-"));
    const clone = join(temp, "repo");
    try {
      const cloned = git(["clone", "--no-hardlinks", "--quiet", repo, clone], temp);
      if (cloned.status !== 0) {
        outcomes.set(file.base, { passed: false, reason: "The repository could not be cloned" });
        continue;
      }
      const ran = spawnSync(args.command, {
        cwd: clone, env: { ...process.env, [TASK_ENV]: file.path },
        shell: true, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"],
      });
      if (ran.status !== 0) {
        const reason = ran.status === null
          ? "The task command did not finish"
          : `The task command exited with code ${ran.status}`;
        outcomes.set(file.base, { passed: false, reason });
        continue;
      }
      const status = git(["status", "--porcelain", "--untracked-files=all"], clone);
      if (status.status !== 0 || String(status.stdout).trim() === "") {
        outcomes.set(file.base, { passed: false, reason: "The task command changed nothing" });
        continue;
      }
      const added = git(["add", "-N", "."], clone);
      const diff = added.status === 0 ? git(["diff", "--no-color", "--no-ext-diff"], clone) : null;
      const diffText = diff !== null && diff.status === 0 ? String(diff.stdout) : "";
      if (diffText.trim() === "") {
        outcomes.set(file.base, { passed: false, reason: "The task command changed nothing to diff" });
        continue;
      }
      writeAtomic(join(changesDir, `${file.base}.diff`), diffText);
      newOrder.push(`${stamp.slice(11, 16)} chain + ${file.base} (reference factory)\n`);
      outcomes.set(file.base, { passed: true });
    } catch {
      outcomes.set(file.base, { passed: false, reason: "The change could not be written" });
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  }

  if (newOrder.length > 0) {
    const separator = oldOrderText !== "" && !oldOrderText.endsWith("\n") ? "\n" : "";
    writeAtomic(orderPath, oldOrderText + separator + newOrder.join(""));
  }

  const ledger = [HEADER];
  for (const file of files) {
    const outcome = outcomes.get(file.base);
    if (outcome === undefined) continue;
    const result = outcome.passed ? "PASS" : "FAIL";
    ledger.push(`${stamp}|${file.base}|reference|${result}|0||${outcome.passed ? "" : outcome.reason}|run`);
  }
  const status = buildStatus({
    ledgerText: ledger.join("\n") + "\n",
    taskFiles: files.map((file) => ({ name: file.name, firstLine: file.firstLine })),
    loop: "stopped",
    now,
  });
  writeAtomic(statusPath, `${JSON.stringify(status, null, 2)}\n`);
  return 0;
}

const isMain = process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  process.exitCode = main(process.argv.slice(2));
}
