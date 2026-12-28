#!/usr/bin/env node
// Runs every standing check as a child process and prints one table.
// Plain Node, no packages.
//
//   node tools/check-all.mjs [--only <name>] [--list] [--json] [--timeout <seconds>]
//
// Each tool runs with its strict option where it has one, unless a flagged
// note in the tool or its test says a pair is knowingly under its mark. A tool
// whose script or needed files are missing is reported as not present, not
// failed. Output of a failed tool is shown in full after the summary.
// Exit 0 only when nothing failed.
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");
export const DEFAULT_TIMEOUT_MS = 120 * 1000;

function markdownFiles(dir) {
  if (!existsSync(dir)) return [];
  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...markdownFiles(full));
    else if (entry.name.endsWith(".md")) files.push(full);
  }
  return files.sort();
}

function docsPages(root) {
  const siteDocs = join(root, "docs", "site", "src", "content", "docs");
  const topDocs = join(root, "docs");
  const files = [...markdownFiles(siteDocs)];
  if (existsSync(topDocs)) {
    for (const entry of readdirSync(topDocs, { withFileTypes: true })) {
      if (entry.isFile() && entry.name.endsWith(".md")) files.push(join(topDocs, entry.name));
    }
  }
  return files.sort().map((file) => relative(root, file).split(sep).join("/"));
}

function toolTestFiles(root) {
  const dir = join(root, "tools");
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => name.endsWith(".test.mjs"))
    .sort()
    .map((name) => `tools/${name}`);
}

/** The standing tools and the one run of every tools/*.test.mjs file. */
export function defaultTools(root = ROOT) {
  const contrastArgs = hasFlaggedNoteIn("tools/contrast-check.mjs", root) ? [] : ["--strict"];
  return [
    { name: "design-check", script: "tools/design-check.mjs", args: ["--strict"] },
    { name: "words-check", script: "tools/words-check.mjs", args: [] },
    { name: "a11y-check", script: "tools/a11y-check.mjs", args: ["--strict"] },
    {
      name: "contrast-check",
      script: "tools/contrast-check.mjs",
      args: contrastArgs,
      strictWhenNotFlagged: true,
    },
    { name: "docs-links", script: "tools/docs-links.mjs", args: ["--strict"] },
    { name: "docs-commands", script: "tools/docs-commands.mjs", args: [...docsPages(root), "--strict"] },
    {
      name: "settings",
      script: "tools/settings.mjs",
      args: ["check", "--file", "deploy/record/record.env.example"],
      aliases: ["settings-check"],
      requires: {
        path: "deploy/record/record.env.example",
        missing: "deploy/record/record.env.example not found",
      },
    },
    {
      name: "web-size",
      script: "tools/web-size.mjs",
      args: [],
      requires: { path: "apps/web/dist/assets", missing: "the built web app (run npm run build:web)" },
    },
    { name: "tools-tests", kind: "tests", files: toolTestFiles(root) },
  ];
}

export function parseArgs(argv) {
  const args = { only: null, json: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--json") {
      args.json = true;
    } else if (arg === "--list") {
      args.list = true;
    } else if (arg === "--only") {
      const value = argv[i + 1];
      if (value === undefined || value.startsWith("-")) return null;
      args.only = value;
      i++;
    } else if (arg.startsWith("--only=")) {
      const value = arg.slice("--only=".length);
      if (!value) return null;
      args.only = value;
    } else if (arg === "--timeout") {
      const value = Number(argv[i + 1]);
      if (!Number.isFinite(value) || value <= 0) return null;
      args.timeoutMs = value * 1000;
      i++;
    } else if (arg.startsWith("--timeout=")) {
      const value = Number(arg.slice("--timeout=".length));
      if (!Number.isFinite(value) || value <= 0) return null;
      args.timeoutMs = value * 1000;
    } else {
      return null;
    }
  }
  return args;
}

function lastLineOf(text) {
  const lines = String(text ?? "")
    .split(/\r?\n/)
    .map((line) => line.trimEnd())
    .filter((line) => line.trim() !== "");
  return lines.length > 0 ? lines[lines.length - 1].trim() : "";
}

/** Reads the finding count from a tool's last line, or 0 when it has none. */
export function countFindings(lastLine) {
  const match = /^(\d+)\s+(?:findings?|broken links?|missing commands?)\b/i.exec(String(lastLine ?? "").trim());
  return match ? Number(match[1]) : 0;
}

function testFailures(text) {
  const match = /^(?:ℹ|#) fail (\d+)\s*$/m.exec(String(text ?? ""));
  return match ? Number(match[1]) : 0;
}

function scriptPathFor(tool, root) {
  return isAbsolute(tool.script) ? tool.script : resolve(root, tool.script);
}

function notPresentRow(tool, why) {
  return {
    name: tool.name,
    status: "not present",
    exitCode: null,
    findings: 0,
    seconds: 0,
    lastLine: `not present: ${why}`,
    output: "",
  };
}

// A flagged note in a check or its test means a known failing pair is already
// written down, so that check runs without --strict until the note is gone.
function hasFlaggedNoteIn(script, root) {
  const scriptPath = isAbsolute(script) ? script : resolve(root, script);
  const testFile = scriptPath.replace(/\.mjs$/, ".test.mjs");
  for (const path of [scriptPath, testFile]) {
    if (!existsSync(path)) continue;
    if (/^\s*\/\/\s*Flagged:.+/im.test(readFileSync(path, "utf8"))) return true;
  }
  return false;
}

function hasFlaggedPairNote(tool, root) {
  if (!tool.strictWhenNotFlagged) return false;
  return hasFlaggedNoteIn(tool.script, root);
}

function argsFor(tool, root) {
  const args = [...(tool.args ?? [])];
  if (hasFlaggedPairNote(tool, root)) return args.filter((arg) => arg !== "--strict");
  return args;
}

function runOne(tool, options) {
  const { root } = options;
  if (tool.kind === "tests") {
    const files = tool.files ?? [];
    if (files.length === 0) return notPresentRow(tool, "no tools/*.test.mjs files");
    return spawnTool(tool, options.node, ["--test", ...files], options);
  }
  const scriptPath = scriptPathFor(tool, root);
  if (!existsSync(scriptPath)) return notPresentRow(tool, `${tool.script} not found`);
  if (tool.requires && !existsSync(resolve(root, tool.requires.path))) {
    return notPresentRow(tool, tool.requires.missing);
  }
  return spawnTool(tool, scriptPath, argsFor(tool, root), options);
}

function spawnTool(tool, target, args, options) {
  const { root, timeoutMs, node } = options;
  const start = process.hrtime.bigint();
  let run;
  if (tool.kind === "tests") {
    run = spawnSync(node, args, {
      cwd: tool.cwd ?? root,
      encoding: "utf8",
      timeout: timeoutMs,
      killSignal: "SIGKILL",
      maxBuffer: 32 * 1024 * 1024,
    });
  } else {
    run = spawnSync(node, [target, ...args], {
      cwd: tool.cwd ?? root,
      encoding: "utf8",
      timeout: timeoutMs,
      killSignal: "SIGKILL",
      maxBuffer: 32 * 1024 * 1024,
    });
  }
  const elapsed = Number(process.hrtime.bigint() - start) / 1e9;
  const seconds = Number(elapsed.toFixed(3));
  const stdout = run.stdout ?? "";
  const stderr = run.stderr ?? "";
  const output = `${stdout}${stderr}`;

  if (run.error?.code === "ETIMEDOUT") {
    return {
      name: tool.name,
      status: "failed",
      exitCode: null,
      findings: 0,
      seconds,
      lastLine: `timed out after ${seconds.toFixed(1)} seconds`,
      output,
    };
  }
  if (run.error) {
    return {
      name: tool.name,
      status: "failed",
      exitCode: run.status ?? null,
      findings: 0,
      seconds,
      lastLine: run.error.message,
      output,
    };
  }

  const lastLine = lastLineOf(stdout) || lastLineOf(stderr);
  const findings = tool.kind === "tests"
    ? testFailures(`${stdout}\n${stderr}`)
    : countFindings(lastLine);
  return {
    name: tool.name,
    status: run.status === 0 ? "passed" : "failed",
    exitCode: run.status,
    findings,
    seconds,
    lastLine,
    output,
  };
}

function totalsFor(rows) {
  const passed = rows.filter((row) => row.status === "passed").length;
  const failed = rows.filter((row) => row.status === "failed").length;
  const notPresent = rows.filter((row) => row.status === "not present").length;
  return {
    total: rows.length,
    passed,
    failed,
    notPresent,
    findings: rows.reduce((sum, row) => sum + row.findings, 0),
    seconds: Number(rows.reduce((sum, row) => sum + row.seconds, 0).toFixed(3)),
  };
}

/** Runs the chosen tools and returns rows, totals and whether nothing failed. */
export function runChecks(options = {}) {
  const root = options.root ?? ROOT;
  const tools = options.tools ?? defaultTools(root);
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const node = options.node ?? process.execPath;
  const runOptions = { root, timeoutMs, node };
  const rows = tools.map((tool) => runOne(tool, runOptions));
  const totals = totalsFor(rows);
  return { ok: totals.failed === 0, tools: rows, totals };
}

function plural(count, word) {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

export function formatTable(result) {
  const header = ["tool", "status", "findings", "seconds", "last line"];
  const body = result.tools.map((row) => [
    row.name,
    row.status,
    row.status === "not present" ? "-" : String(row.findings),
    row.seconds.toFixed(2),
    row.lastLine,
  ]);
  const widths = header.map((value, index) => Math.max(value.length, ...body.map((row) => row[index].length)));
  const formatRow = (row) => row
    .map((value, index) => (index === 2 ? value.padStart(widths[index]) : value.padEnd(widths[index])))
    .join("  ")
    .trimEnd();
  const lines = [
    formatRow(header),
    widths.map((width) => "-".repeat(width)).join("  "),
    ...body.map(formatRow),
  ];
  const t = result.totals;
  lines.push(
    `totals: ${plural(t.total, "tool")}, ${t.passed} passed, ${t.failed} failed, ${t.notPresent} not present, ` +
    `${plural(t.findings, "finding")}, ${t.seconds.toFixed(2)} seconds`,
  );
  const failed = result.tools.filter((row) => row.status === "failed");
  if (failed.length > 0) {
    lines.push("", "failed output:");
    for (const row of failed) {
      lines.push(`--- ${row.name} ---`);
      const text = String(row.output ?? "").replace(/\n+$/, "");
      lines.push(text || "(no output)");
    }
  }
  return `${lines.join("\n")}\n`;
}

function toolMatches(tool, name) {
  return tool.name === name || (tool.aliases ?? []).includes(name);
}

export function runCli(argv, options = {}) {
  const write = options.write ?? ((text) => process.stdout.write(text));
  const writeErr = options.writeErr ?? ((text) => process.stderr.write(text));
  const parsed = parseArgs(argv);
  if (!parsed) {
    writeErr("check-all: usage: node tools/check-all.mjs [--only <name>] [--list] [--json] [--timeout <seconds>]\n");
    return 1;
  }
  const root = options.root ?? ROOT;
  const tools = options.tools ?? defaultTools(root);
  if (parsed.list) {
    write(`${tools.map((tool) => tool.name).join("\n")}\n`);
    return 0;
  }
  let selected = tools;
  if (parsed.only !== null) {
    selected = tools.filter((tool) => toolMatches(tool, parsed.only));
    if (selected.length === 0) {
      writeErr(`check-all: no tool named ${parsed.only}\n`);
      return 1;
    }
  }
  const result = runChecks({
    root,
    tools: selected,
    timeoutMs: parsed.timeoutMs ?? options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
  });
  write(parsed.json ? `${JSON.stringify(result, null, 2)}\n` : formatTable(result));
  return result.ok ? 0 : 1;
}

const isMain = process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  process.exitCode = runCli(process.argv.slice(2));
}
