#!/usr/bin/env node
// Lists the waiting factory changes with the marks a person put on them.
// Reads local files only, writes nothing and opens no network connection.
//
//   node tools/factory-marks.mjs --dir <shared folder> [--only looks-right|set-aside|needs-a-reader] [--json]

import { closeSync, constants, fstatSync, lstatSync, openSync, readSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { MARKS_FILE, MAX_MARKS_BYTES, parseMarks } from "../apps/server/src/factory/marks.ts";
import { parseChain } from "./factory-status.mjs";

const MARKS = ["looks-right", "set-aside", "needs-a-reader"];
const MARK_WORDS = {
  "looks-right": "Looks right",
  "set-aside": "Set aside",
  "needs-a-reader": "Needs a reader",
  null: "Not marked",
};
const GROUP_KEYS = {
  "looks-right": "looks-right",
  "set-aside": "set-aside-or-needs-a-reader",
  "needs-a-reader": "set-aside-or-needs-a-reader",
  null: "not-marked",
};
const MAX_ORDER_BYTES = 512 * 1024;

const USAGE = [
  "Usage: node tools/factory-marks.mjs --dir <shared folder> [--only looks-right|set-aside|needs-a-reader] [--json]",
  "",
  "Lists the waiting changes in changes/order.txt with the marks kept in tasks/review-marks.json,",
  "grouped under Looks right, Not marked and Set aside or needs a reader.",
  "",
  "  --dir <folder>    The shared factory folder holding changes/ and tasks/.",
  "  --only <mark>     Print only task names with that mark, one a line, in order.",
  "  --json            Print the same as JSON data.",
  "  --help            Print this help.",
  "",
  "Reads files only: it applies nothing, writes nothing and never follows a link.",
].join("\n");

function fail(message, code = 1) {
  process.stderr.write(`factory-marks: ${message}\n`);
  return code;
}

function lstat(path) {
  try {
    return lstatSync(path);
  } catch (error) {
    if (error && typeof error === "object" && error.code === "ENOENT") return null;
    throw error;
  }
}

function regularNoLink(path) {
  try {
    const info = lstatSync(path);
    return info.isFile() && !info.isSymbolicLink();
  } catch {
    return false;
  }
}

/** Reads one regular file without following a link, or returns missing or null when unsafe. */
function readRegular(path, max) {
  const info = lstat(path);
  if (info === null) return { missing: true, text: null };
  if (info.isSymbolicLink() || !info.isFile() || info.size > max) return { missing: false, text: null };
  let fd = null;
  try {
    fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    const opened = fstatSync(fd);
    if (!opened.isFile() || opened.size > max) return { missing: false, text: null };
    const bytes = Buffer.alloc(opened.size);
    let got = 0;
    while (got < opened.size) {
      const n = readSync(fd, bytes, got, opened.size - got, got);
      if (n <= 0) break;
      got += n;
    }
    return { missing: false, text: new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, got)) };
  } catch {
    return { missing: false, text: null };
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

function parseArgs(argv) {
  const args = { dir: null, only: null, json: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") {
      args.help = true;
    } else if (arg === "--json") {
      args.json = true;
    } else if (arg === "--dir" || arg === "--only") {
      const value = argv[i + 1];
      if (value === undefined) return null;
      if (arg === "--dir") args.dir = value;
      else args.only = value;
      i++;
    } else if (arg.startsWith("--dir=")) {
      args.dir = arg.slice("--dir=".length);
    } else if (arg.startsWith("--only=")) {
      args.only = arg.slice("--only=".length);
    } else {
      return null;
    }
  }
  if (args.help) return args;
  if (args.dir === null || args.dir === "") return null;
  if (args.only !== null && !MARKS.includes(args.only)) return null;
  return args;
}

function readMarks(dir) {
  const inbox = join(dir, "tasks");
  const inboxInfo = lstat(inbox);
  if (inboxInfo === null) return new Map();
  if (inboxInfo.isSymbolicLink() || !inboxInfo.isDirectory()) return null;
  const file = join(inbox, MARKS_FILE);
  const info = lstat(file);
  if (info === null) return new Map();
  if (info.isSymbolicLink() || !info.isFile() || info.size > MAX_MARKS_BYTES) return null;
  const read = readRegular(file, MAX_MARKS_BYTES);
  if (read.missing || read.text === null) return null;
  try {
    return parseMarks(read.text);
  } catch {
    return null;
  }
}

function readOrder(dir) {
  const changes = join(dir, "changes");
  const changesInfo = lstat(changes);
  if (changesInfo === null) return { ok: true, text: "", folder: changes };
  if (changesInfo.isSymbolicLink() || !changesInfo.isDirectory()) return { ok: false };
  const read = readRegular(join(changes, "order.txt"), MAX_ORDER_BYTES);
  if (read.missing) return { ok: true, text: "", folder: changes };
  if (read.text === null) return { ok: false };
  return { ok: true, text: read.text, folder: changes };
}

function noteText(note) {
  return note.split("\n").join("\n  ");
}

function markLine(change) {
  const words = MARK_WORDS[change.mark] ?? "Not marked";
  return change.note === "" ? `${change.task}: ${words}` : `${change.task}: ${words} - ${noteText(change.note)}`;
}

function main(argv) {
  const args = parseArgs(argv);
  if (args === null) return fail("usage: node tools/factory-marks.mjs --dir <shared folder> [--only <mark>] [--json]", 2);
  if (args.help) {
    process.stdout.write(`${USAGE}\n`);
    return 0;
  }

  const root = resolve(args.dir);
  let rootInfo = null;
  try {
    rootInfo = lstat(root);
  } catch {
    rootInfo = null;
  }
  if (rootInfo === null || rootInfo.isSymbolicLink() || !rootInfo.isDirectory()) {
    return fail("the shared folder could not be read", 2);
  }

  let order;
  try {
    order = readOrder(root);
  } catch {
    order = { ok: false };
  }
  if (!order.ok) return fail("the order file could not be read");

  let marks;
  try {
    marks = readMarks(root);
  } catch {
    marks = null;
  }
  if (marks === null) return fail("no marks could be read");

  const waiting = [];
  const seen = new Set();
  for (const entry of parseChain(order.text)) {
    if (seen.has(entry.task)) continue;
    if (!regularNoLink(join(order.folder, `${entry.task}.diff`))) continue;
    seen.add(entry.task);
    const kept = marks.get(entry.task);
    const mark = kept === undefined ? null : kept.mark;
    waiting.push({
      task: entry.task,
      mark,
      words: MARK_WORDS[mark],
      note: kept === undefined ? "" : kept.note,
      markedAt: kept === undefined ? null : kept.at,
      group: GROUP_KEYS[mark],
    });
  }

  let ignored = 0;
  for (const name of marks.keys()) {
    if (!seen.has(name)) ignored++;
  }

  if (args.only !== null) {
    const names = waiting.filter((change) => change.mark === args.only).map((change) => change.task);
    if (args.json) process.stdout.write(`${JSON.stringify(names, null, 2)}\n`);
    else if (names.length > 0) process.stdout.write(`${names.join("\n")}\n`);
    return 0;
  }

  const groups = {
    "looks-right": waiting.filter((change) => change.group === "looks-right"),
    "not-marked": waiting.filter((change) => change.group === "not-marked"),
    "set-aside-or-needs-a-reader": waiting.filter((change) => change.group === "set-aside-or-needs-a-reader"),
  };
  const counts = {
    looksRight: groups["looks-right"].length,
    notMarked: groups["not-marked"].length,
    setAsideOrNeedsAReader: groups["set-aside-or-needs-a-reader"].length,
  };

  if (args.json) {
    const payload = {
      changes: waiting.map((change) => ({
        task: change.task,
        mark: change.mark,
        words: change.words,
        note: change.note,
        markedAt: change.markedAt,
        group: change.group,
      })),
      groups: {
        "looks-right": groups["looks-right"].map((change) => change.task),
        "not-marked": groups["not-marked"].map((change) => change.task),
        "set-aside-or-needs-a-reader": groups["set-aside-or-needs-a-reader"].map((change) => change.task),
      },
      counts,
      ignored,
      ignoredMarks: ignored,
    };
    process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
    return 0;
  }

  const out = [];
  out.push("Looks right");
  for (const change of groups["looks-right"]) out.push(markLine(change));
  out.push("");
  out.push("Not marked");
  for (const change of groups["not-marked"]) out.push(markLine(change));
  out.push("");
  out.push("Set aside or needs a reader");
  for (const change of groups["set-aside-or-needs-a-reader"]) out.push(markLine(change));
  out.push("");
  out.push(`Marks for changes no longer waiting left out: ${ignored}.`);
  out.push(
    `Counts: ${counts.looksRight} looks right, ${counts.notMarked} not marked, ${counts.setAsideOrNeedsAReader} set aside or needs a reader.`,
  );
  process.stdout.write(`${out.join("\n")}\n`);
  return 0;
}

const isMain = process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  process.exitCode = main(process.argv.slice(2));
}
