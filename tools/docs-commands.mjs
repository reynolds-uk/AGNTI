#!/usr/bin/env node
// Finds commands in a docs page's fenced code blocks that name a missing npm
// script or a repository path that does not exist. Plain Node, no packages.
//
//   node tools/docs-commands.mjs <page> [<page>…] [--strict]
//
// Prints one line per finding and a count. Exits 0 unless --strict is given
// and the count is over 0, then it exits 1.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");

function scriptNames(scripts) {
  if (scripts instanceof Set) return scripts;
  if (Array.isArray(scripts)) return new Set(scripts.map(String));
  if (scripts && typeof scripts === "object") return new Set(Object.keys(scripts));
  return new Set();
}

function splitSegments(line) {
  const segments = [];
  let current = "";
  let quote = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quote) {
      current += ch;
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === "\\" && i + 1 < line.length) {
      current += ch + line[++i];
      continue;
    }
    if (ch === ";" || ch === "|") {
      if (ch === "|" && line[i + 1] === "|") i++;
      segments.push(current);
      current = "";
      continue;
    }
    if (ch === "&" && line[i + 1] === "&") {
      i++;
      segments.push(current);
      current = "";
      continue;
    }
    current += ch;
  }
  segments.push(current);
  return segments;
}

function tokenize(segment) {
  const tokens = [];
  let current = "";
  let has = false;
  let quote = null;
  for (let i = 0; i < segment.length; i++) {
    const ch = segment[i];
    if (quote) {
      if (ch === quote) quote = null;
      else current += ch;
      has = true;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      has = true;
      continue;
    }
    if (ch === "\\" && i + 1 < segment.length) {
      current += segment[++i];
      has = true;
      continue;
    }
    if (/\s/.test(ch)) {
      if (has) {
        tokens.push(current);
        current = "";
        has = false;
      }
      continue;
    }
    current += ch;
    has = true;
  }
  if (has) tokens.push(current);
  return tokens;
}

function isInstallerPath(path) {
  return path.startsWith("~") || path.startsWith("/") || path.startsWith("$");
}

function looksLikePath(path) {
  return path !== "" && path !== "-" && !path.startsWith("-") && !path.startsWith("<");
}

function operands(args) {
  const out = [];
  let endOptions = false;
  for (const arg of args) {
    if (!endOptions && arg === "--") {
      endOptions = true;
      continue;
    }
    if (!endOptions && arg.startsWith("-") && arg !== "-") continue;
    out.push(arg);
  }
  return out;
}

function firstOperand(args, optionsWithValue = []) {
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--") return args[i + 1] ?? null;
    if (arg.startsWith("-")) {
      if (optionsWithValue.includes(arg)) i++;
      continue;
    }
    return arg;
  }
  return null;
}

function hasInlineCodeOption(cmd, args) {
  if (cmd === "node") {
    return args.some((arg) => /^(?:-[ep]|--eval|--print)$/.test(arg));
  }
  if (cmd === "bash") {
    return args.some((arg) => /^-[a-z]*c[a-z]*$/.test(arg));
  }
  return false;
}

/**
 * Pure function: text is the docs page content, scripts the root package.json
 * scripts, and exists a function that says whether a repository path exists.
 * Returns a list of { line, command, why }.
 */
export function findMissing({ text, scripts, exists } = {}) {
  const names = scriptNames(scripts);
  const pathExists = typeof exists === "function" ? exists : () => true;
  const lines = String(text ?? "").split(/\r?\n/);
  const found = [];
  let fence = null;

  const checkPath = (lineNumber, command, path) => {
    if (!looksLikePath(path) || isInstallerPath(path)) return;
    if (!pathExists(path)) found.push({ line: lineNumber, command, why: "path not found" });
  };

  for (let index = 0; index < lines.length; index++) {
    const rawLine = lines[index];
    const lineNumber = index + 1;
    const marker = /^ {0,3}(`{3,}|~{3,})/.exec(rawLine);

    if (fence) {
      if (
        marker &&
        marker[1][0] === fence.char &&
        marker[1].length >= fence.length &&
        /^ {0,3}(?:`{3,}|~{3,})[ \t]*$/.test(rawLine)
      ) {
        fence = null;
        continue;
      }
      for (const rawSegment of splitSegments(rawLine)) {
        const command = rawSegment.trim();
        if (command === "" || command.startsWith("#")) continue;
        const tokens = tokenize(rawSegment);
        let start = 0;
        while (start < tokens.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(tokens[start])) start++;
        if (start >= tokens.length) continue;
        const cmd = tokens[start];
        const args = tokens.slice(start + 1);

        if (cmd === "npm" && args[0] === "run") {
          const name = firstOperand(args.slice(1));
          if (name !== null && !names.has(name)) {
            found.push({ line: lineNumber, command, why: "script not found" });
          }
        } else if ((cmd === "node" || cmd === "bash") && !hasInlineCodeOption(cmd, args)) {
          const path = firstOperand(args);
          if (path !== null) checkPath(lineNumber, command, path);
        } else if (cmd === "cat" || cmd === "source") {
          for (const path of operands(args)) checkPath(lineNumber, command, path);
        } else if (cmd === "cp") {
          const paths = operands(args);
          const sources = paths.length >= 2 ? paths.slice(0, -1) : paths;
          for (const path of sources) checkPath(lineNumber, command, path);
        }
      }
      continue;
    }

    if (marker) {
      fence = { char: marker[1][0], length: marker[1].length };
    }
  }

  return found;
}

function parseArgs(argv) {
  const args = { strict: false, pages: [] };
  for (const arg of argv) {
    if (arg === "--strict") args.strict = true;
    else if (arg === "--") continue;
    else if (arg.startsWith("-")) return null;
    else args.pages.push(arg);
  }
  if (args.pages.length === 0) return null;
  return args;
}

function main(argv) {
  const args = parseArgs(argv);
  if (!args) {
    process.stderr.write("docs-commands: usage: node tools/docs-commands.mjs <page> [<page>…] [--strict]\n");
    return 1;
  }

  let scripts;
  try {
    const manifest = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
    scripts = manifest.scripts ?? {};
  } catch {
    process.stderr.write("docs-commands: package.json could not be read\n");
    return 1;
  }

  const exists = (path) => existsSync(join(ROOT, path));
  let total = 0;
  for (const page of args.pages) {
    let text;
    try {
      text = readFileSync(page, "utf8");
    } catch {
      process.stderr.write(`docs-commands: ${page} could not be read\n`);
      return 1;
    }
    const missing = findMissing({ text, scripts, exists });
    for (const item of missing) {
      process.stdout.write(`${page}:${item.line}: ${item.command} (${item.why})\n`);
    }
    total += missing.length;
  }
  process.stdout.write(`${total} missing command${total === 1 ? "" : "s"}\n`);
  return args.strict && total > 0 ? 1 : 0;
}

const isMain = process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  process.exitCode = main(process.argv.slice(2));
}
