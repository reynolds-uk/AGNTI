// C4: loads a Project Pack from a folder on the Record machine into its record.
// Also checks a pack before loading it, and writes a project back out as a pack.
// Reads local files and writes the local record. Opens no network connection.
import { quietNode } from "../quiet-node.ts";
import { mkdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

quietNode();

const { checkPack } = await import("../../../../packages/shared/src/pack.ts");
const { assertOutsideRepository } = await import("../http/server.ts");
const { RecordStore } = await import("../record/record.ts");
const { keepBeforeChange } = await import("../record/keep-before-change.ts");
const { exportPack } = await import("./export.ts");
const { importPack, parsePack } = await import("./import.ts");
const { leftOutLines, readPack } = await import("./read-pack.ts");

type Store = InstanceType<typeof RecordStore>;

class PackRefusal extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PackRefusal";
  }
}

function tidy(text: string): string {
  return text.replace(/[\s\u0000-\u001f\u007f]+/g, " ").trim();
}

function ownValue(map: Record<string, string>, key: string): string | undefined {
  return Object.prototype.hasOwnProperty.call(map, key) ? map[key] : undefined;
}

function requireOutsideRepository(dir: string, which: string): void {
  try {
    assertOutsideRepository(dir);
  } catch {
    throw new PackRefusal(
      `the ${which} is inside a repository; move the ${which} outside any repository and run again`,
    );
  }
}

// An empty path would mean the folder the command is run from, which nobody asked for.
function requireNamed(folder: string, which: string): void {
  if (folder.trim() === "") {
    throw new PackRefusal(`no ${which} was given; name the ${which} and run again`);
  }
}

// Turns a refusal from checkPack or readPack into plain words: the rule that
// was broken, then what to do about it. Always one line, never file content.
function explainPackProblem(rawInput: string): string {
  const raw = tidy(rawInput);

  const fileMatch = /^file (\d+):? (.*)$/.exec(raw);
  if (fileMatch) {
    const where = `file ${fileMatch[1]}`;
    const rest = fileMatch[2];
    if (rest === "must be an object") {
      return `${where}: each file entry must be an object; write it as {"path": "notes.md", "kind": "note"} in pack.json`;
    }
    const unknown = /^unknown key "(.*)"$/.exec(rest);
    if (unknown) {
      return `${where}: unknown key "${unknown[1]}"; remove that key from the file entry (only path and kind are allowed)`;
    }
    const duplicate = /^path "(.*)" appears more than once$/.exec(rest);
    if (duplicate) {
      return `${where}: path "${duplicate[1]}" appears more than once; list each file only once in pack.json`;
    }
    const entryFixes: Record<string, string> = {
      "path is required": "add a path ending in .md to this file entry in pack.json",
      "path must be text": "write the path as text in pack.json",
      "path must not be empty": "give the file a name ending in .md in pack.json",
      "path must be at most 200 characters": "shorten the path in pack.json to 200 characters or fewer",
      'path must not start with "/"': 'remove the leading "/" so the path is relative to the pack folder',
      'path must not contain "\\"': "use a plain path with no backslash (for example notes.md)",
      'path must not contain ".."': 'keep the file inside the pack folder and remove ".." from its path in pack.json',
      'path must end with ".md"': 'change the path in pack.json to end with ".md"',
      "kind is required": "add a kind to this file entry in pack.json",
      "kind must be note, decision, fact or commitment":
        "change the kind in pack.json to note, decision, fact or commitment",
    };
    const fix = ownValue(entryFixes, rest);
    if (fix) return `${where}: ${rest}; ${fix}`;
    return `${where}: ${rest}; check this file entry in pack.json and run again`;
  }

  const topFixes: Record<string, string> = {
    "the pack must be an object":
      "write pack.json as one JSON object with packVersion, name, life, confidential and files",
    "packVersion is required": 'add "packVersion": 1 to pack.json',
    "packVersion must be 1": 'set "packVersion" to 1 in pack.json',
    'readAs must be "notes" or "paragraphs"': 'set "readAs" to "notes" or "paragraphs" in pack.json, or remove it to read the files as written',
    "name is required": "add a name of 1 to 80 characters to pack.json",
    "name must be text": "set name to text in pack.json",
    "name must be 1 to 80 characters": "use a name of 1 to 80 characters in pack.json",
    "project must be text": "set project to text or remove project from pack.json",
    "project must be 1 to 80 characters": "use a project name of 1 to 80 characters or remove project from pack.json",
    "life is required": 'add "life" to pack.json as "work" or "personal"',
    'life must be "work" or "personal"': 'set life to "work" or "personal" in pack.json',
    "confidential must be given as true or false": 'add "confidential": true or false to pack.json',
    "confidential must be true or false": "set confidential to true or false in pack.json",
    "files is required": 'add a "files" list to pack.json',
    "files must be a list": "set files to a list of file entries in pack.json",
    "files must have at least 1 file": "list at least 1 file in pack.json",
    "files must have at most 500 files": "list at most 500 files in pack.json",
    "the pack has no readable pack.json": "put a readable pack.json in the pack folder and run again",
    "pack.json is not valid JSON": "fix the JSON syntax in pack.json (check commas, quotes and brackets)",
    "pack.json must be a JSON object": "write pack.json as one JSON object",
    "pack.json is missing a name": 'add a non-empty "name" to pack.json',
    'pack.json life must be "work" or "personal"': 'set "life" in pack.json to "work" or "personal"',
    "pack.json is missing confidential": 'add "confidential": true or false to pack.json',
    "pack.json project must be a string": 'set "project" to text or remove it from pack.json',
    "pack.json is missing files": 'add a "files" list to pack.json',
    "pack.json has an invalid file entry": 'make each entry in "files" an object with path and kind',
    "pack.json has a file entry without a path": "give every file entry a path ending in .md",
    "pack.json has a file entry without a kind":
      "give every file entry a kind: note, decision, fact or commitment",
    "the pack folder cannot be read": "check the pack folder exists and can be read",
    "the pack is over 20 MB in all": "split it into smaller packs of 20 MB or less",
  };
  const topFix = ownValue(topFixes, raw);
  if (topFix) return `${raw}; ${topFix}`;

  const topUnknown = /^unknown key "(.*)"$/.exec(raw);
  if (topUnknown) {
    return `${raw}; remove that key from pack.json (allowed keys are packVersion, name, project, life, confidential, readAs and files)`;
  }

  const missing = /^pack file is missing: (.*)$/.exec(raw);
  if (missing) {
    return `${raw}; add that file to the pack folder or remove it from pack.json`;
  }
  const outside = /^pack file resolves outside the pack folder: (.*)$/.exec(raw);
  if (outside) {
    return `${raw}; keep the file inside the pack folder and use a path without ".." in pack.json`;
  }
  const link = /^pack file is a symbolic link: (.*)$/.exec(raw);
  if (link) {
    return `${raw}; replace the link with a real file inside the pack folder (links are not allowed)`;
  }
  const notFile = /^pack file is not a regular file: (.*)$/.exec(raw);
  if (notFile) {
    return `${raw}; use a plain .md file, not a folder`;
  }
  const cannotRead = /^pack file cannot be read: (.*)$/.exec(raw);
  if (cannotRead) {
    return `${raw}; check the file is readable and inside the pack folder`;
  }
  const overOne = /^pack file is over 1 MB: (.*)$/.exec(raw);
  if (overOne) {
    return `${raw}; split it into files of 1 MB or less`;
  }

  return `${raw}; check the pack folder and run again`;
}

function errorCode(error: unknown): string | undefined {
  if (error === null || typeof error !== "object" || !("code" in error)) return undefined;
  const code = (error as { code?: unknown }).code;
  return typeof code === "string" ? code : undefined;
}

function problemText(error: unknown): string {
  if (error instanceof PackRefusal) return tidy(error.message);
  if (error instanceof Error) {
    if (errorCode(error) !== undefined) {
      return "pack file cannot be read; check the file is readable and inside the pack folder";
    }
    return explainPackProblem(error.message);
  }
  return explainPackProblem(String(error));
}

function readManifestJson(packDir: string): unknown {
  let raw: string;
  try {
    raw = readFileSync(join(packDir, "pack.json"), "utf8");
  } catch {
    throw new Error("the pack has no readable pack.json");
  }

  try {
    return JSON.parse(raw);
  } catch {
    throw new Error("pack.json is not valid JSON");
  }
}

function readManifest(packDir: string): void {
  const data = readManifestJson(packDir);
  const result = checkPack(data);
  if (!result.ok) {
    throw new PackRefusal(
      `pack.json is not valid: ${result.errors.map(explainPackProblem).join("; ")}`,
    );
  }
}

export interface PackCheckResult {
  ready: boolean;
  lines: string[];
}

function header(name: string, files: number, items: number): string {
  return `pack ${tidy(name) || "unknown"}: ${files} files, ${items} items`;
}

export function runPackCheckCli(packFolder: string): PackCheckResult {
  let packDir: string;
  try {
    if (typeof packFolder !== "string") {
      throw new PackRefusal("the pack folder path must be text; check the pack folder and run again");
    }
    packDir = resolve(packFolder);
    requireOutsideRepository(packDir, "pack folder");
  } catch (error) {
    return {
      ready: false,
      lines: [header("unknown", 0, 0), `problem: ${problemText(error)}`],
    };
  }

  let data: unknown;
  try {
    data = readManifestJson(packDir);
  } catch (error) {
    return {
      ready: false,
      lines: [header("unknown", 0, 0), `problem: ${problemText(error)}`],
    };
  }

  const checked = checkPack(data);
  const obj =
    data !== null && typeof data === "object" && !Array.isArray(data)
      ? (data as Record<string, unknown>)
      : {};
  const rawName = typeof obj.name === "string" && obj.name.length > 0 ? obj.name : "unknown";
  const rawFiles = Array.isArray(obj.files) ? obj.files.length : 0;

  if (!checked.ok) {
    return {
      ready: false,
      lines: [
        header(rawName, rawFiles, 0),
        ...checked.errors.map((error) => `problem: ${explainPackProblem(error)}`),
      ],
    };
  }

  try {
    const pack = readPack(packDir);
    // Read as it is when it is loaded, so that "ready to load" is so. What is wrong is named by its file and line.
    try {
      parsePack(pack);
    } catch (error) {
      const at = /^file (\d+), item (\d+): (.*)$/s.exec(error instanceof Error ? error.message : "");
      const file = at === null ? undefined : pack.files[Number(at[1]) - 1];
      const item = file?.items[Number(at?.[2]) - 1];
      if (file === undefined || item === undefined) throw error;
      throw new Error(`${file.path}, line ${item.line}: ${at![3]}`);
    }
    const files = pack.files.length;
    const items = pack.files.reduce((total, file) => total + file.items.length, 0);
    return {
      ready: true,
      lines: [header(pack.name, files, items), ...leftOutLines(pack), "ready to load"],
    };
  } catch (error) {
    return {
      ready: false,
      lines: [
        header(checked.pack.name, checked.pack.files.length, 0),
        `problem: ${problemText(error)}`,
      ],
    };
  }
}

export function runPackCli(packFolder: string, dataFolder: string): string {
  try {
    if (typeof packFolder !== "string") {
      throw new PackRefusal("the pack folder path must be text; check the pack folder and run again");
    }
    if (typeof dataFolder !== "string") {
      throw new PackRefusal("the data folder path must be text; check the data folder and run again");
    }
    requireNamed(dataFolder, "data folder");
    const packDir = resolve(packFolder);
    const dataDir = resolve(dataFolder);

    requireOutsideRepository(packDir, "pack folder");
    requireOutsideRepository(dataDir, "data folder");

    readManifest(packDir);
    const pack = readPack(packDir);

    try {
      mkdirSync(dataDir, { recursive: true, mode: 0o700 });
    } catch {
      throw new PackRefusal("the data folder cannot be created; check the data folder path and run again");
    }
    keepBeforeChange(join(dataDir, "record.sqlite"));
    let store: Store;
    try {
      store = new RecordStore({ path: join(dataDir, "record.sqlite") });
    } catch {
      throw new PackRefusal(
        "the record cannot be opened in the data folder; check the data folder can be written and run again",
      );
    }
    try {
      const counts = importPack(store, pack);
      const line = `pack ${tidy(pack.name) || "unknown"}: ${counts.files} files, ${counts.items} items, ${counts.skipped} unchanged`;
      // A run that loaded nothing left nothing out, so a second run says only what is unchanged.
      return counts.files === 0 ? line : [line, ...leftOutLines(pack)].join("\n");
    } finally {
      try {
        store.close();
      } catch {
        // Keep the plain result or error the run already produced.
      }
    }
  } catch (error) {
    throw new Error(`refused: ${problemText(error)}`);
  }
}

export function runPackExportCli(
  project: string,
  outFolder: string,
  dataFolder: string,
  includeConfidential: boolean,
): string {
  if (typeof project !== "string") throw new Error("project name must be text");
  if (typeof outFolder !== "string") throw new Error("the out folder must be text");
  if (typeof dataFolder !== "string") throw new Error("the data folder must be text");
  if (typeof includeConfidential !== "boolean") {
    throw new Error("includeConfidential must be true or false");
  }

  requireNamed(outFolder, "out folder");
  requireNamed(dataFolder, "data folder");
  const outDir = resolve(outFolder);
  const dataDir = resolve(dataFolder);

  requireOutsideRepository(outDir, "out folder");
  requireOutsideRepository(dataDir, "data folder");

  try {
    mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  } catch {
    throw new Error("the data folder cannot be created; check the data folder path and run again");
  }
  keepBeforeChange(join(dataDir, "record.sqlite"));
  let store: Store;
  try {
    store = new RecordStore({ path: join(dataDir, "record.sqlite") });
  } catch {
    throw new Error(
      "the record cannot be opened in the data folder; check the data folder can be written and run again",
    );
  }
  try {
    const counts = exportPack(store, project, outDir, { includeConfidential });
    return `project ${tidy(project)}: ${counts.files} files, ${counts.items} items written`;
  } catch (error) {
    if (error instanceof Error && errorCode(error) !== undefined) {
      throw new Error("the export folder cannot be written; check the folder and run again");
    }
    throw error;
  } finally {
    try {
      store.close();
    } catch {
      // Keep the plain result or error the run already produced.
    }
  }
}

const USAGE_LOAD = "usage: node apps/server/src/packs/cli.ts <pack folder> <data folder>";
const USAGE_CHECK = "usage: node apps/server/src/packs/cli.ts check <pack folder>";
const USAGE_EXPORT =
  "usage: node apps/server/src/packs/cli.ts export <project> <out folder> <data folder> [--confidential]";
const USAGE_HELP = [USAGE_LOAD, USAGE_CHECK, USAGE_EXPORT].join("\n");

function mainError(error: unknown): string {
  if (error instanceof Error) {
    if (errorCode(error) !== undefined) {
      return "the command could not finish; check the folders and run again";
    }
    return tidy(error.message) || "error";
  }
  return "error";
}

/** Runs the command and gives its exit code. Exported so a test can run it without a new process each time. */
export function main(args: string[]): number {
  if (args.includes("--help") || args.includes("-h")) {
    if (args.length === 1) {
      console.log(USAGE_HELP);
      return 0;
    }
    // Beside other words it is a mistake, never the name of a folder.
    console.error(args[0] === "check" ? USAGE_CHECK : args[0] === "export" ? USAGE_EXPORT : USAGE_LOAD);
    return 2;
  }

  if (args[0] === "check") {
    if (args.length !== 2) {
      console.error(USAGE_CHECK);
      return 2;
    }
    try {
      const result = runPackCheckCli(args[1]);
      for (const line of result.lines) console.log(line);
      return result.ready ? 0 : 1;
    } catch (error) {
      console.error(mainError(error));
      return 1;
    }
  }

  if (args[0] === "export") {
    const confidential = args[4] === "--confidential";
    if (args.length !== (confidential ? 5 : 4) || (args.length === 5 && !confidential)) {
      console.error(USAGE_EXPORT);
      return 2;
    }
    try {
      console.log(runPackExportCli(args[1], args[2], args[3], confidential));
      return 0;
    } catch (error) {
      console.error(mainError(error));
      return 1;
    }
  }

  if (args.length !== 2) {
    console.error(USAGE_LOAD);
    return 2;
  }
  try {
    console.log(runPackCli(args[0], args[1]));
    return 0;
  } catch (error) {
    console.error(mainError(error));
    return 1;
  }
}

const entry = process.argv[1] ? pathToFileURL(process.argv[1]).href : "";
if (import.meta.url === entry) {
  process.exitCode = main(process.argv.slice(2));
}
