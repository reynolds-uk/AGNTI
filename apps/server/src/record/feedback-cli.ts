// A command that reads the record's "this was wrong" notes and prints them as Markdown.
// Reads only. Opens no network connection and needs no sign-in.
import { quietNode } from "../quiet-node.ts";
import { statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

quietNode();

const { DatabaseSync } = await import("node:sqlite");
const { listMisses } = await import("./feedback.ts");

type Db = InstanceType<typeof DatabaseSync>;
type Miss = import("./feedback.ts").Miss;

const USAGE =
  "usage: node apps/server/src/record/feedback-cli.ts --data <folder> [--since YYYY-MM-DD] [--out <file>]";

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

interface Options {
  data: string;
  since?: string;
  out?: string;
}

export function ordinal(n: number): string {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  return `${n}${["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
}

/** "the 5th of December" in UTC, so the words do not depend on the machine's timezone. */
export function missDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `the ${ordinal(d.getUTCDate())} of ${MONTHS[d.getUTCMonth()]}`;
}

function oneLine(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

/** Escape Markdown syntax so the record's own words show as text, not as layout. */
function asText(value: string): string {
  return value.replace(/[\\`*_\[\]<>()#+|~!]/g, "\\$&");
}

function text(value: string): string {
  return asText(oneLine(value));
}

/** Cut by code points, so a long answer never ends in half an emoji. */
function clip(value: string, max: number): string {
  const chars = Array.from(value);
  return chars.length > max ? chars.slice(0, max).join("") : value;
}

/** The misses as plain Markdown, newest first, with each answer cut to 400 characters. */
export function renderMisses(misses: Miss[]): string {
  const lines = ["# Miss list", ""];
  if (misses.length === 0) {
    lines.push("No misses are recorded.");
    return lines.join("\n") + "\n";
  }
  misses.forEach((miss, index) => {
    if (index > 0) lines.push("");
    lines.push(`## ${text(missDate(miss.createdAt))}`);
    lines.push("");
    lines.push(`- Kind: ${text(String(miss.kind))}`);
    lines.push(`- What was asked: ${miss.asked ? text(miss.asked) : "(not recorded)"}`);
    const answered = miss.answered ? asText(clip(oneLine(miss.answered), 400)) : "(not recorded)";
    lines.push(`- What was answered: ${answered}`);
    if (miss.note) lines.push(`- Note: ${text(miss.note)}`);
    if (miss.model) lines.push(`- Model: ${text(miss.model)}`);
  });
  return lines.join("\n") + "\n";
}

function validDay(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
}

function parseOptions(args: string[]): Options | null {
  const values: { data?: string; since?: string; out?: string } = {};
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    let name = arg;
    let value: string | undefined;
    const equals = arg.indexOf("=");
    if (arg.startsWith("--") && equals !== -1) {
      name = arg.slice(0, equals);
      value = arg.slice(equals + 1);
    }
    if (name !== "--data" && name !== "--since" && name !== "--out") return null;
    if (value === undefined) {
      value = args[++i];
      if (value === undefined) return null;
    }
    if (value.length === 0) return null;
    const key = name.slice(2) as "data" | "since" | "out";
    if (values[key] !== undefined) return null;
    values[key] = value;
  }
  if (!values.data) return null;
  if (values.since !== undefined && !validDay(values.since)) return null;
  return { data: values.data, since: values.since, out: values.out };
}

function main(args: string[]): number {
  const opts = parseOptions(args);
  if (!opts) {
    console.error(USAGE);
    return 1;
  }
  const folder = resolve(opts.data);
  let folderStat;
  try {
    folderStat = statSync(folder);
  } catch {
    folderStat = null;
  }
  if (!folderStat || !folderStat.isDirectory()) {
    console.error("The data folder does not exist.");
    return 1;
  }
  const recordFile = join(folder, "record.sqlite");
  let recordStat;
  try {
    recordStat = statSync(recordFile);
  } catch {
    recordStat = null;
  }
  if (!recordStat || !recordStat.isFile()) {
    console.error("There is no record in that folder.");
    return 1;
  }

  let db: Db | null = null;
  let text: string;
  try {
    db = new DatabaseSync(recordFile, { readOnly: true });
    const hasFeedback = db
      .prepare("SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = 'feedback'")
      .get();
    if (!hasFeedback) {
      console.error("That record does not keep feedback.");
      return 1;
    }
    text = renderMisses(listMisses(db, { since: opts.since }));
  } catch {
    // Never print a path or raw database error, which could hold the data folder's path.
    console.error("The record could not be read.");
    return 1;
  } finally {
    if (db) {
      try {
        db.close();
      } catch {
        /* the output or the error already decided the result */
      }
    }
  }

  if (opts.out) {
    try {
      writeFileSync(resolve(opts.out), text, { encoding: "utf8", flag: "wx" });
    } catch (error) {
      if ((error as { code?: string }).code === "EEXIST") {
        console.error("The output file already exists.");
      } else {
        console.error("The output file could not be written.");
      }
      return 1;
    }
  }
  process.stdout.write(text);
  return 0;
}

const entry = process.argv[1] ? pathToFileURL(process.argv[1]).href : "";
if (import.meta.url === entry) {
  process.exitCode = main(process.argv.slice(2));
}
