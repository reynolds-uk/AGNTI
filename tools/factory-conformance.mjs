#!/usr/bin/env node
// Checks whether a factory's shared folder keeps Contract 1.
// Reads local files only and opens no network connection.
//
//   node tools/factory-conformance.mjs --dir <folder> [--json]

import { lstatSync, readFileSync, readdirSync, realpathSync, statSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { readFactoryStatus } from "../apps/server/src/factory/status.ts";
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

function checkContent(root) {
  const absolute = [];
  const keys = [];
  const roots = allowedRoots(root);
  for (const file of walkFiles(root)) {
    const rel = relPath(root, file);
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
  const args = { dir: null, json: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--json") args.json = true;
    else if (arg === "--dir") {
      const value = argv[i + 1];
      if (value === undefined) return null;
      args.dir = value;
      i++;
    } else if (arg.startsWith("--dir=")) args.dir = arg.slice("--dir=".length);
    else return null;
  }
  return args.dir ? args : null;
}

function evaluate(root) {
  const content = checkContent(root);
  const rules = [
    { rule: "status file", problems: checkStatus(root) },
    { rule: "task files", problems: checkTasks(root) },
    { rule: "diff files", problems: checkDiffs(root) },
    { rule: "order file", problems: checkOrder(root) },
    { rule: "absolute paths", problems: content.absolute },
    { rule: "key-looking lines", problems: content.keys },
  ];
  const failed = rules.filter((item) => item.problems.length > 0).length;
  return { rules, failed };
}

function main(argv) {
  const args = parseArgs(argv);
  if (args === null) {
    process.stderr.write("factory-conformance: --dir <folder> is required\n");
    return 2;
  }
  let info;
  try {
    info = statSync(args.dir);
  } catch {
    process.stderr.write(`factory-conformance: the folder could not be read: ${args.dir}\n`);
    return 2;
  }
  if (!info.isDirectory()) {
    process.stderr.write(`factory-conformance: not a folder: ${args.dir}\n`);
    return 2;
  }

  const root = resolve(args.dir);
  const { rules, failed } = evaluate(root);
  const summary = failed === 0
    ? "Conforms to contract 1"
    : `Does not conform to contract 1: ${failed} ${failed === 1 ? "rule" : "rules"} failed`;

  if (args.json) {
    const payload = {
      contract: 1,
      conforms: failed === 0,
      failed,
      summary,
      rules: rules.map((item) => ({
        rule: item.rule,
        ok: item.problems.length === 0,
        message: item.problems.length === 0 ? "ok" : item.problems.join("; "),
      })),
    };
    process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
  } else {
    for (const item of rules) {
      const detail = item.problems.length === 0 ? "ok" : item.problems.join("; ");
      process.stdout.write(`${item.rule}: ${detail}\n`);
    }
    process.stdout.write(`${summary}\n`);
  }
  return failed === 0 ? 0 : 1;
}

const isMain = process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  process.exitCode = main(process.argv.slice(2));
}
