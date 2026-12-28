// A command that writes the whole record out as plain files.
// Reads the record read-only and writes local files only. Opens no network connection.
import { quietNode } from "../quiet-node.ts";
import { statSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

quietNode();

const { DatabaseSync } = await import("node:sqlite");
const { exportAll } = await import("./export-all.ts");

type Db = InstanceType<typeof DatabaseSync>;

const USAGE =
  "usage: node apps/server/src/record/export-all-cli.ts --to <folder> [--as notes] [--include-confidential]";

export const HELP = [
  USAGE,
  "",
  "Writes one Markdown file per project (and one for items in no project),",
  "or with --as notes one folder per project holding one Markdown note per item,",
  "plus record.json holding every item and every field.",
  "",
  "  --to <folder>           an empty folder, or one that does not exist yet",
  "  --as notes              write one note per item, with YAML front matter",
  "                          and wikilinks between superseded items",
  "  --include-confidential  also write items marked confidential",
  "  --help                  print this help",
  "",
  "Reads the data folder from AGNTI_DATA_DIR and never changes the record.",
].join("\n");

interface CliOptions {
  to: string;
  as: "record" | "notes";
  includeConfidential: boolean;
  help: boolean;
}

function parseOptions(args: string[]): CliOptions | null {
  if (args.includes("--help") || args.includes("-h")) {
    return { to: "", as: "record", includeConfidential: false, help: true };
  }
  let to: string | undefined;
  let as: "record" | "notes" = "record";
  let asSet = false;
  let includeConfidential = false;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--include-confidential") {
      if (includeConfidential) return null;
      includeConfidential = true;
      continue;
    }
    if (arg === "--as") {
      if (asSet) return null;
      const value = args[++i];
      if (value !== "record" && value !== "notes") return null;
      as = value;
      asSet = true;
      continue;
    }
    if (arg.startsWith("--as=")) {
      if (asSet) return null;
      const value = arg.slice("--as=".length);
      if (value !== "record" && value !== "notes") return null;
      as = value;
      asSet = true;
      continue;
    }
    if (arg === "--to") {
      if (to !== undefined) return null;
      const value = args[++i];
      if (value === undefined || value === "" || value.startsWith("--")) return null;
      to = value;
      continue;
    }
    if (arg.startsWith("--to=")) {
      if (to !== undefined) return null;
      const value = arg.slice("--to=".length);
      if (value === "") return null;
      to = value;
      continue;
    }
    return null;
  }
  if (to === undefined || to.trim() === "") return null;
  return { to, as, includeConfidential, help: false };
}

function safeMessage(error: unknown, paths: string[]): string {
  const raw = error instanceof Error ? error.message : String(error ?? "error");
  let message = (raw.split(/\r?\n/)[0] ?? "error").trim() || "error";
  const resolved = [...new Set(paths.map((path) => resolve(path)).filter((path) => path.length > 1))]
    .sort((a, b) => b.length - a.length);
  for (const path of resolved) message = message.replaceAll(path, "<folder>");
  return message;
}

function main(args: string[]): number {
  const opts = parseOptions(args);
  if (!opts) {
    console.error(USAGE);
    return 2;
  }
  if (opts.help) {
    console.log(HELP);
    return 0;
  }

  const dataSetting = process.env.AGNTI_DATA_DIR;
  if (!dataSetting || dataSetting.trim() === "") {
    console.error("Set AGNTI_DATA_DIR to the data folder.");
    return 1;
  }
  const dataDir = resolve(dataSetting);
  const target = resolve(opts.to);
  let db: Db | null = null;
  try {
    let dataInfo;
    try {
      dataInfo = statSync(dataDir);
    } catch {
      throw new Error("The data folder does not exist.");
    }
    if (!dataInfo.isDirectory()) throw new Error("The data folder does not exist.");

    const recordFile = join(dataDir, "record.sqlite");
    let recordInfo;
    try {
      recordInfo = statSync(recordFile);
    } catch {
      throw new Error("There is no record in that folder.");
    }
    if (!recordInfo.isFile()) throw new Error("There is no record in that folder.");

    db = new DatabaseSync(recordFile, { readOnly: true });
    const result = exportAll(db, target, {
      includeConfidential: opts.includeConfidential,
      as: opts.as,
    });
    for (const file of result.files) console.log(`wrote ${file}`);
    const leftOut = opts.includeConfidential
      ? ""
      : `, ${result.confidentialLeftOut} confidential left out`;
    console.log(`exported ${result.files.length} files, ${result.items} items${leftOut}`);
    return 0;
  } catch (error) {
    console.error(safeMessage(error, [target, dataDir, dataSetting]));
    return 1;
  } finally {
    if (db) {
      try {
        db.close();
      } catch {
        // The result or error has already been decided.
      }
    }
  }
}

const entry = process.argv[1] ? pathToFileURL(process.argv[1]).href : "";
if (import.meta.url === entry) {
  process.exitCode = main(process.argv.slice(2));
}
