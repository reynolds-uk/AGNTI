// Writes a pack.json for an existing folder of Markdown notes.
// Reads local files only, changes none of the notes and opens no network connection.
import { quietNode } from "../quiet-node.ts";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { ReadAs } from "./from-folder.ts";

quietNode();

const { assertOutsideRepository } = await import("../http/server.ts");
const { leftOutLine, packFromFolder, scanNote, tangled } = await import("./from-folder.ts");

const USAGE =
  "usage: node apps/server/src/packs/from-folder-cli.ts --folder <path> [--project <name>] [--life work|personal] [--confidential] [--paragraphs] [--write]";

export const HELP = [
  USAGE,
  "",
  "Writes pack.json for a folder of Markdown notes, leaving every note as it is.",
  "",
  "  --folder <path>        the notes folder (required)",
  "  --project <name>       the project to put the imported items in",
  "  --life work|personal   the life for the project (default personal)",
  "  --confidential         mark the imported items confidential",
  "  --paragraphs           bring in paragraphs too, not only bullet points and numbered lines",
  "  --write                write pack.json; without it, print what would be written",
  "  --help                 print this help",
].join("\n");

export interface Options {
  folder: string;
  project: string | null;
  life: "work" | "personal";
  confidential: boolean;
  paragraphs: boolean;
  write: boolean;
  help: boolean;
}

function takeValue(
  args: string[],
  index: number,
  name: string,
): { value: string; next: number } | null {
  const arg = args[index];
  if (arg.startsWith(`${name}=`)) {
    const value = arg.slice(name.length + 1);
    if (value === "") return null;
    return { value, next: index };
  }
  const value = args[index + 1];
  if (value === undefined || value === "" || value.startsWith("--")) return null;
  return { value, next: index + 1 };
}

export function parseOptions(args: string[]): Options | null {
  if (args.includes("--help") || args.includes("-h")) {
    if (args.length !== 1) return null;
    return {
      folder: "",
      project: null,
      life: "personal",
      confidential: false,
      paragraphs: false,
      write: false,
      help: true,
    };
  }

  let folder: string | undefined;
  let project: string | undefined;
  let life: "work" | "personal" = "personal";
  let lifeGiven = false;
  let confidential = false;
  let paragraphs = false;
  let write = false;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--confidential") {
      if (confidential) return null;
      confidential = true;
      continue;
    }
    if (arg === "--paragraphs") {
      if (paragraphs) return null;
      paragraphs = true;
      continue;
    }
    if (arg === "--write") {
      if (write) return null;
      write = true;
      continue;
    }
    if (arg === "--folder" || arg.startsWith("--folder=")) {
      if (folder !== undefined) return null;
      const taken = takeValue(args, i, "--folder");
      if (!taken) return null;
      folder = taken.value;
      i = taken.next;
      continue;
    }
    if (arg === "--project" || arg.startsWith("--project=")) {
      if (project !== undefined) return null;
      const taken = takeValue(args, i, "--project");
      if (!taken) return null;
      project = taken.value;
      i = taken.next;
      continue;
    }
    if (arg === "--life" || arg.startsWith("--life=")) {
      if (lifeGiven) return null;
      const taken = takeValue(args, i, "--life");
      if (!taken) return null;
      if (taken.value !== "work" && taken.value !== "personal") return null;
      life = taken.value;
      lifeGiven = true;
      i = taken.next;
      continue;
    }
    return null;
  }

  if (folder === undefined || folder.trim() === "") return null;
  return {
    folder,
    project: project === undefined ? null : project,
    life,
    confidential,
    paragraphs,
    write,
    help: false,
  };
}

function shellWord(value: string): string {
  if (/^[A-Za-z0-9_./:@%+=-]+$/.test(value)) return value;
  return `'${value.replace(/'/g, "'\\''")}'`;
}

export function nextCommands(folder: string): { check: string; load: string } {
  const where = shellWord(resolve(folder));
  return {
    check: `node apps/server/src/packs/cli.ts check ${where}`,
    load: `node apps/server/src/packs/cli.ts ${where} <data folder>`,
  };
}

/** Refuses here what the check and the load would refuse, before anything is written. */
function requireOutsideRepository(folder: string): void {
  try {
    assertOutsideRepository(folder);
  } catch {
    throw new Error(
      "the notes folder is inside a repository; move or copy the notes folder outside any repository and run again",
    );
  }
}

/** One line for each listed file that would lose lines when the pack is loaded. */
function leftOutLines(folder: string, paths: string[], readAs: ReadAs): string[] {
  const lines: string[] = [];
  for (const path of paths) {
    let text: string;
    try {
      text = readFileSync(join(folder, path), "utf8");
    } catch {
      continue;
    }
    if (tangled(text)) { lines.push(`${path}: a line in it has thousands of brackets, so it can't be read. Take it out of the folder, or mend that line.`); continue; }
    const note = scanNote(text, "note", { paragraphs: readAs === "paragraphs" });
    const line = leftOutLine(path, note.items.length, note.leftOut, readAs);
    if (line !== null) lines.push(line);
  }
  return lines;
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

  const folder = resolve(opts.folder);
  try {
    requireOutsideRepository(folder);
    if (opts.write && existsSync(join(folder, "pack.json"))) {
      throw new Error("pack.json already exists in that folder; it was not overwritten");
    }

    const result = packFromFolder(folder, {
      project: opts.project,
      life: opts.life,
      confidential: opts.confidential,
      paragraphs: opts.paragraphs,
    });

    for (const file of result.skipped) {
      console.error(`left out ${file.path}: ${file.reason}`);
    }

    const text = `${JSON.stringify(result.manifest, null, 2)}\n`;
    if (opts.write) {
      try {
        writeFileSync(join(folder, "pack.json"), text, {
          encoding: "utf8",
          mode: 0o600,
          flag: "wx",
        });
      } catch (error) {
        const code = (error as { code?: unknown }).code;
        if (code === "EEXIST") {
          throw new Error("pack.json already exists in that folder; it was not overwritten");
        }
        throw new Error("pack.json could not be written; check the folder and run again");
      }
      console.log("wrote pack.json");
    } else {
      process.stdout.write(text);
    }

    for (const line of leftOutLines(folder, result.manifest.files.map((file) => file.path), result.manifest.readAs)) {
      console.error(line);
    }

    const commands = nextCommands(folder);
    if (!opts.write) console.log("");
    console.log(`next: ${commands.check}`);
    console.log(`next: ${commands.load}`);
    return 0;
  } catch (error) {
    const message = error instanceof Error ? error.message : "error";
    console.error(message.replace(/[\r\n]+/g, " ").trim() || "error");
    return 1;
  }
}

const entry = process.argv[1] ? pathToFileURL(process.argv[1]).href : "";
if (import.meta.url === entry) {
  process.exitCode = main(process.argv.slice(2));
}
