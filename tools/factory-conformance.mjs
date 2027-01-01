#!/usr/bin/env node
// Checks whether a factory's shared folder keeps Contract 1.
// Reads local files only and opens no network connection.
//
//   node tools/factory-conformance.mjs --dir <folder> [--json]
//   node tools/factory-conformance.mjs --all <factories folder> [--json]

import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  openSync,
  readFileSync,
  readdirSync,
  readSync,
  realpathSync,
  statSync,
} from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { CHANGE_NAME } from "../apps/server/src/factory/changes.ts";
import {
  MARKS,
  MARKS_FILE,
  MAX_MARKS,
  MAX_MARKS_BYTES,
  MAX_NOTE,
  keptNote,
} from "../apps/server/src/factory/marks.ts";
import { readFactoryStatus } from "../apps/server/src/factory/status.ts";
import { FACTORY_NAME, MAX_FACTORIES } from "../apps/server/src/factory/places.ts";
import { parseChain } from "./factory-status.mjs";

const KEY_LINE = new RegExp(
  String.raw`\b[A-Za-z0-9_-]*(?:api[_-]?key|secret|password|token)[A-Za-z0-9_-]*\s*[:=]\s*["']?[A-Za-z0-9_\-+/=.]{20,}`,
  "i",
);
const POSIX_ABSOLUTE = /(?:^|[\s"'`(\[{=,:;])(\/(?!\/)[^\s"'`)\]}|<>;,]*)/g;
const WINDOWS_ABSOLUTE = /(?:^|[\s"'`(\[{=,:;])([A-Za-z]:[\\/][^\s"'`)\]}|<>;,]*)/g;

function relPath(root, file) {
  return relative(root, file).split(sep).join("/");
}

function oneLine(text) {
  return String(text ?? "").replace(/\s+/g, " ").trim();
}

function isRegularFile(path) {
  try {
    return lstatSync(path).isFile();
  } catch {
    return false;
  }
}

function exists(path) {
  try {
    lstatSync(path);
    return true;
  } catch {
    return false;
  }
}

function checkStatus(root) {
  const file = join(root, "factory-status.json");
  if (!exists(file)) return [`${relPath(root, file)}: file is missing`];
  const body = readFactoryStatus(file);
  if (!body.on) return [`${relPath(root, file)}: the file could not be read`];
  if ("problem" in body) return [`${relPath(root, file)}: ${body.problem}`];
  return [];
}

function checkTaskText(text) {
  const lines = text.split(/\r?\n/);
  const may = [];
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].startsWith("**May touch:**")) may.push(i);
  }
  if (may.length === 0) return "missing **May touch:** line";
  if (may.length > 1) return "more than one **May touch:** line";

  const done = [];
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].startsWith("**Done when:**")) done.push(i);
  }
  if (done.length === 0) return "missing **Done when:** line";
  if (done.length > 1) return "more than one **Done when:** line";

  let i = done[0] + 1;
  while (i < lines.length && lines[i].trim() === "") i++;
  if (i >= lines.length || !lines[i].trim().startsWith("```")) {
    return "**Done when:** is not followed by a fenced block";
  }
  i++;
  let closed = false;
  for (; i < lines.length; i++) {
    if (lines[i].trim().startsWith("```")) {
      closed = true;
      break;
    }
  }
  if (!closed) return "the **Done when:** fenced block is not closed";
  return null;
}

function checkTasks(root) {
  const folder = join(root, "tasks");
  if (!exists(folder)) return [];
  let info;
  try {
    info = statSync(folder);
  } catch {
    return [`${relPath(root, folder)}: could not be read`];
  }
  if (!info.isDirectory()) return [`${relPath(root, folder)}: is not a folder`];

  const problems = [];
  let entries;
  try {
    entries = readdirSync(folder, { withFileTypes: true });
  } catch {
    return [`${relPath(root, folder)}: could not be read`];
  }
  entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    if (entry.name === MARKS_FILE) continue;
    if (entry.name === "README.md" || entry.name.startsWith("_")) continue;
    const file = join(folder, entry.name);
    const rel = relPath(root, file);
    if (!entry.name.endsWith(".md")) {
      problems.push(`${rel}: not a .md file`);
      continue;
    }
    let text;
    try {
      text = readFileSync(file, "utf8");
    } catch {
      problems.push(`${rel}: could not be read`);
      continue;
    }
    const problem = checkTaskText(text);
    if (problem !== null) problems.push(`${rel}: ${problem}`);
  }
  return problems;
}

function cleanHeaderPath(raw) {
  let value = String(raw ?? "").trim().split("\t")[0].trim();
  if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
    value = value.slice(1, -1);
  }
  return value;
}

function splitHeaderTokens(rest) {
  const tokens = [];
  let i = 0;
  while (i < rest.length) {
    while (i < rest.length && /\s/.test(rest[i])) i++;
    if (i >= rest.length) break;
    if (rest[i] === '"') {
      const start = i;
      i++;
      while (i < rest.length && rest[i] !== '"') i++;
      if (i < rest.length) i++;
      tokens.push(rest.slice(start, i));
    } else {
      const start = i;
      while (i < rest.length && !/\s/.test(rest[i])) i++;
      tokens.push(rest.slice(start, i));
    }
  }
  return tokens;
}

function headerPaths(line) {
  if (line.startsWith("diff --git ")) {
    return splitHeaderTokens(line.slice("diff --git ".length)).map(cleanHeaderPath);
  }
  if (line.startsWith("--- ") || line.startsWith("+++ ")) {
    return [cleanHeaderPath(line.slice(4))];
  }
  const match = /^(?:rename|copy) (?:from|to) (.*)$/.exec(line);
  if (match) return [cleanHeaderPath(match[1])];
  return [];
}

function checkDiffPath(raw) {
  const value = cleanHeaderPath(raw);
  if (value === "/dev/null" || value === "dev/null") return null;
  if (value === "") return "an empty path";
  if (value.startsWith("/") || value.startsWith("\\") || /^[A-Za-z]:/.test(value)) {
    return `absolute path ${value}`;
  }
  if (value.replace(/\\/g, "/").split("/").includes("..")) {
    return `path outside the repository ${value}`;
  }
  return null;
}

function checkDiffText(text) {
  const lines = text.split(/\r?\n/);
  const first = lines[0] ?? "";
  if (!/^(diff --git |--- )/.test(first)) return "does not start like a unified diff";
  for (let i = 0; i < lines.length; i++) {
    for (const raw of headerPaths(lines[i])) {
      const problem = checkDiffPath(raw);
      if (problem !== null) return `line ${i + 1}: ${problem}`;
    }
  }
  return null;
}

function checkDiffs(root) {
  const folder = join(root, "changes");
  if (!exists(folder)) return [];
  let info;
  try {
    info = statSync(folder);
  } catch {
    return [`${relPath(root, folder)}: could not be read`];
  }
  if (!info.isDirectory()) return [`${relPath(root, folder)}: is not a folder`];

  let entries;
  try {
    entries = readdirSync(folder, { withFileTypes: true });
  } catch {
    return [`${relPath(root, folder)}: could not be read`];
  }
  entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const problems = [];
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith(".diff")) continue;
    const file = join(folder, entry.name);
    const rel = relPath(root, file);
    let text;
    try {
      text = readFileSync(file, "utf8");
    } catch {
      problems.push(`${rel}: could not be read`);
      continue;
    }
    const problem = checkDiffText(text);
    if (problem !== null) problems.push(`${rel}: ${problem}`);
  }
  return problems;
}

function checkOrder(root) {
  const folder = join(root, "changes");
  const file = join(folder, "order.txt");
  if (!exists(file)) return [];
  if (!isRegularFile(file)) return [`${relPath(root, file)}: is not a file`];
  let text;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    return [`${relPath(root, file)}: could not be read`];
  }
  const problems = [];
  for (const entry of parseChain(text)) {
    const diffPath = join(folder, `${entry.task}.diff`);
    if (!isRegularFile(diffPath)) {
      problems.push(`${relPath(root, file)}: ${entry.task} has no diff file`);
    }
  }
  return problems;
}

function walkFiles(root, dir = root, out = []) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  for (const entry of entries) {
    const full = join(dir, entry.name);
    let info;
    try {
      info = lstatSync(full);
    } catch {
      continue;
    }
    if (info.isDirectory()) walkFiles(root, full, out);
    else if (info.isFile()) out.push(full);
  }
  return out;
}

function allowedRoots(root) {
  const roots = new Set([resolve(root)]);
  try {
    roots.add(realpathSync(root));
  } catch { /* keep the plain path */ }
  return [...roots].map((value) => value.replace(/\\/g, "/").replace(/\/+$/, ""));
}

function isAllowedAbsolute(candidate, roots) {
  const value = String(candidate ?? "").replace(/\\/g, "/").replace(/\/+$/, "");
  if (value === "" || value === "/dev/null") return true;
  return roots.some((root) => value === root || value.startsWith(`${root}/`));
}

const MARKS_CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;

function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// Marks, when present as <inbox>/review-marks.json, are checked for Contract 1's shape.
// The file is a plain file of at most 512 KB, read once without following a link.
function readMarksFile(file) {
  let info;
  try {
    info = lstatSync(file);
  } catch (error) {
    if (error && typeof error === "object" && error.code === "ENOENT") return { missing: true };
    return { problem: "could not be read" };
  }
  if (info.isSymbolicLink()) return { problem: "is a link, not a plain file" };
  if (!info.isFile()) return { problem: "is not a plain file" };
  if (info.size > MAX_MARKS_BYTES) return { problem: "is larger than 512 KB" };
  let fd = null;
  try {
    fd = openSync(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    const opened = fstatSync(fd);
    if (!opened.isFile()) return { problem: "is not a plain file" };
    if (opened.size > MAX_MARKS_BYTES) return { problem: "is larger than 512 KB" };
    const bytes = Buffer.alloc(opened.size);
    let got = 0;
    while (got < opened.size) {
      const n = readSync(fd, bytes, got, opened.size - got, got);
      if (n <= 0) break;
      got += n;
    }
    return { text: new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, got)) };
  } catch {
    return { problem: "could not be read" };
  } finally {
    if (fd !== null) {
      try {
        closeSync(fd);
      } catch {
        // The answer is already decided.
      }
    }
  }
}

function checkMarksText(root, rel, text) {
  const problems = [];
  const notes = [];
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return { problems: [`${rel}: is not valid JSON`], notes };
  }
  if (!isRecord(data)) return { problems: [`${rel}: is not a JSON object`], notes };

  if (Object.keys(data).some((key) => key !== "version" && key !== "marks")) {
    problems.push(`${rel}: holds a field other than version and marks`);
  }
  if (data.version !== 1) problems.push(`${rel}: version must be 1`);
  if (!isRecord(data.marks)) {
    problems.push(`${rel}: marks must be an object`);
    return { problems, notes };
  }
  const entries = Object.entries(data.marks);
  if (entries.length > MAX_MARKS) {
    problems.push(`${rel}: holds more than ${MAX_MARKS} marks`);
    return { problems, notes };
  }

  const changes = join(root, "changes");
  for (const [name, value] of entries) {
    if (!CHANGE_NAME.test(name)) {
      problems.push(`${rel}: a mark name is not a task name`);
      continue;
    }
    if (!isRecord(value)) {
      problems.push(`${rel}: mark ${name} is not an object`);
      continue;
    }
    const keys = Object.keys(value);
    if (
      keys.length !== 3 ||
      !keys.includes("mark") ||
      !keys.includes("note") ||
      !keys.includes("at")
    ) {
      problems.push(`${rel}: mark ${name} must have only mark, note and at`);
      continue;
    }
    let ok = true;
    const goodMark = value.mark === null ||
      (typeof value.mark === "string" && MARKS.includes(value.mark));
    if (!goodMark) {
      problems.push(`${rel}: mark ${name}: mark must be looks-right, set-aside, needs-a-reader or null`);
      ok = false;
    }
    const goodNote = typeof value.note === "string" &&
      value.note.length <= MAX_NOTE && !MARKS_CONTROL.test(value.note) && value.note === keptNote(value.note);
    if (!goodNote) {
      problems.push(`${rel}: mark ${name}: note must be text of at most ${MAX_NOTE} characters, with no space around it`);
      ok = false;
    }
    const goodAt = typeof value.at === "string" &&
      !Number.isNaN(Date.parse(value.at)) && new Date(value.at).toISOString() === value.at;
    if (!goodAt) {
      problems.push(`${rel}: mark ${name}: at must be a time such as 2026-12-26T21:30:00.000Z`);
      ok = false;
    }
    if (ok && value.mark === null && value.note === "") {
      problems.push(`${rel}: mark ${name}: a null mark needs a note`);
      ok = false;
    }
    if (ok && !isRegularFile(join(changes, `${name}.diff`))) {
      notes.push(`${rel}: mark ${name} has no change in the changes folder`);
    }
  }
  return { problems, notes };
}

function checkMarks(root) {
  const folder = join(root, "tasks");
  let folderInfo;
  try {
    folderInfo = lstatSync(folder);
  } catch {
    return { problems: [], notes: [] };
  }
  if (folderInfo.isSymbolicLink()) {
    return { problems: [`${relPath(root, folder)}: is a link, not a plain folder`], notes: [] };
  }
  if (!folderInfo.isDirectory()) return { problems: [], notes: [] };

  const file = join(folder, MARKS_FILE);
  const rel = relPath(root, file);
  const read = readMarksFile(file);
  if (read.missing) return { problems: [], notes: [] };
  if (read.problem !== undefined) return { problems: [`${rel}: ${read.problem}`], notes: [] };
  return checkMarksText(root, rel, read.text);
}

function checkContent(root) {
  const absolute = [];
  const keys = [];
  const roots = allowedRoots(root);
  const marksRel = relPath(root, join(root, "tasks", MARKS_FILE));
  for (const file of walkFiles(root)) {
    const rel = relPath(root, file);
    if (rel === marksRel) continue;
    let text;
    try {
      text = readFileSync(file, "utf8");
    } catch {
      absolute.push(`${rel}: could not be read`);
      continue;
    }
    const lines = text.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (KEY_LINE.test(line) && !keys.some((entry) => entry.startsWith(`${rel}:`))) {
        keys.push(`${rel}: line ${i + 1} looks like a key`);
      }
      for (const pattern of [POSIX_ABSOLUTE, WINDOWS_ABSOLUTE]) {
        pattern.lastIndex = 0;
        let match;
        while ((match = pattern.exec(line)) !== null) {
          const candidate = match[1];
          if (!isAllowedAbsolute(candidate, roots)) {
            if (!absolute.some((entry) => entry.startsWith(`${rel}:`))) {
              absolute.push(`${rel}: line ${i + 1} holds the absolute path ${oneLine(candidate)}`);
            }
            break;
          }
        }
      }
    }
  }
  return { absolute, keys };
}

function parseArgs(argv) {
  const args = { dir: null, all: null, json: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--json") args.json = true;
    else if (arg === "--dir") {
      const value = argv[i + 1];
      if (value === undefined) return null;
      args.dir = value;
      i++;
    } else if (arg.startsWith("--dir=")) args.dir = arg.slice("--dir=".length);
    else if (arg === "--all") {
      const value = argv[i + 1];
      if (value === undefined) return null;
      args.all = value;
      i++;
    } else if (arg.startsWith("--all=")) args.all = arg.slice("--all=".length);
    else return null;
  }
  if ((args.dir === null) === (args.all === null)) return null;
  return args;
}

function evaluate(root) {
  const content = checkContent(root);
  const marks = checkMarks(root);
  const rules = [
    { rule: "status file", problems: checkStatus(root), notes: [] },
    { rule: "task files", problems: checkTasks(root), notes: [] },
    { rule: "marks file", problems: marks.problems, notes: marks.notes },
    { rule: "diff files", problems: checkDiffs(root), notes: [] },
    { rule: "order file", problems: checkOrder(root), notes: [] },
    { rule: "absolute paths", problems: content.absolute, notes: [] },
    { rule: "key-looking lines", problems: content.keys, notes: [] },
  ];
  const failed = rules.filter((item) => item.problems.length > 0).length;
  const notes = rules.flatMap((item) => item.notes);
  return { rules, failed, notes };
}

function summaryFor(failed) {
  return failed === 0
    ? "Conforms to contract 1"
    : `Does not conform to contract 1: ${failed} ${failed === 1 ? "rule" : "rules"} failed`;
}

function resultPayload(result) {
  return {
    conforms: result.failed === 0,
    failed: result.failed,
    summary: summaryFor(result.failed),
    notes: result.notes,
    rules: result.rules.map((item) => ({
      rule: item.rule,
      ok: item.problems.length === 0,
      message: item.problems.length === 0 ? "ok" : item.problems.join("; "),
      notes: item.notes,
    })),
  };
}

/** A file can have any name, also one that would give orders to the terminal it is shown in. */
const shown = (text) => text.replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/g, "?");

function writePlainResult(result) {
  for (const item of result.rules) {
    const detail = item.problems.length === 0 ? "ok" : item.problems.join("; ");
    process.stdout.write(shown(`${item.rule}: ${detail}\n`));
  }
  for (const note of result.notes) process.stdout.write(shown(`note: ${note}\n`));
  process.stdout.write(shown(`${summaryFor(result.failed)}\n`));
}

function runAll(folder, json) {
  let info;
  try {
    info = lstatSync(folder);
  } catch {
    process.stderr.write(shown(`factory-conformance: the folder could not be read: ${folder}\n`));
    return 2;
  }
  if (info.isSymbolicLink()) {
    process.stderr.write(shown(`factory-conformance: the folder is a link: ${folder}\n`));
    return 2;
  }
  if (!info.isDirectory()) {
    process.stderr.write(shown(`factory-conformance: not a folder: ${folder}\n`));
    return 2;
  }
  let entries;
  try {
    entries = readdirSync(folder, { withFileTypes: true });
  } catch {
    process.stderr.write(shown(`factory-conformance: the folder could not be read: ${folder}\n`));
    return 2;
  }
  entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const names = [];
  const notes = [];
  for (const entry of entries) {
    const full = join(folder, entry.name);
    let entryInfo;
    try {
      entryInfo = lstatSync(full);
    } catch {
      notes.push(`${oneLine(entry.name)}: passed over: could not be read`);
      continue;
    }
    if (entryInfo.isSymbolicLink()) {
      notes.push(`${oneLine(entry.name)}: passed over: is a link`);
      continue;
    }
    if (entryInfo.isFile()) {
      notes.push(`${oneLine(entry.name)}: passed over: is a file`);
      continue;
    }
    if (!entryInfo.isDirectory()) {
      notes.push(`${oneLine(entry.name)}: passed over: is not a folder`);
      continue;
    }
    if (!FACTORY_NAME.test(entry.name)) {
      notes.push(`${oneLine(entry.name)}: passed over: name does not fit the rule`);
      continue;
    }
    names.push(entry.name);
  }
  const checkedNames = names.slice(0, MAX_FACTORIES);
  for (const name of names.slice(MAX_FACTORIES)) {
    notes.push(`${oneLine(name)}: passed over: beyond the twentieth`);
  }
  const root = resolve(folder);
  const results = checkedNames.map((name) => ({
    name,
    ...evaluate(join(root, name)),
  }));
  const sound = results.filter((item) => item.failed === 0).length;
  const faults = results.length - sound;
  const summary = `Factories checked: ${sound} sound, ${faults} with faults`;

  if (json) {
    const payload = {
      contract: 1,
      factories: results.map((item) => ({ name: item.name, ...resultPayload(item) })),
      notes,
      sound,
      faults,
      summary,
    };
    process.stdout.write(shown(`${JSON.stringify(payload, null, 2)}\n`));
  } else {
    for (const note of notes) process.stdout.write(shown(`note: ${note}\n`));
    for (const item of results) {
      process.stdout.write(shown(`== ${item.name} ==\n`));
      writePlainResult(item);
    }
    process.stdout.write(shown(`${summary}\n`));
  }
  return faults === 0 ? 0 : 1;
}

function main(argv) {
  const args = parseArgs(argv);
  if (args === null) {
    process.stderr.write("factory-conformance: --dir <folder> or --all <factories folder> is required\n");
    return 2;
  }
  if (args.all !== null) return runAll(args.all, args.json);
  let info;
  try {
    info = lstatSync(args.dir);
  } catch {
    process.stderr.write(shown(`factory-conformance: the folder could not be read: ${args.dir}\n`));
    return 2;
  }
  if (!info.isDirectory()) {
    process.stderr.write(shown(`factory-conformance: not a folder: ${args.dir}\n`));
    return 2;
  }

  const root = resolve(args.dir);
  const result = evaluate(root);

  if (args.json) {
    const payload = {
      contract: 1,
      ...resultPayload(result),
    };
    process.stdout.write(shown(`${JSON.stringify(payload, null, 2)}\n`));
  } else {
    writePlainResult(result);
  }
  return result.failed === 0 ? 0 : 1;
}

const isMain = process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  process.exitCode = main(process.argv.slice(2));
}
