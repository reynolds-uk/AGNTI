// C4: loads a Project Pack from a folder on the Record machine into its record.
// Also checks a pack before loading it, and writes a project back out as a pack.
// Reads local files and writes the local record. Opens no network connection.
import { mkdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { checkPack } from "../../../../packages/shared/src/pack.ts";
import { assertOutsideRepository } from "../http/server.ts";
import { RecordStore } from "../record/record.ts";
import { exportPack } from "./export.ts";
import { importPack } from "./import.ts";
import { readPack } from "./read-pack.ts";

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
  if (!result.ok) throw new Error(`pack.json is not valid: ${result.errors.join("; ")}`);
}

export interface PackCheckResult {
  ready: boolean;
  lines: string[];
}

function header(name: string, files: number, items: number): string {
  return `pack ${name}: ${files} files, ${items} items`;
}

export function runPackCheckCli(packFolder: string): PackCheckResult {
  const packDir = resolve(packFolder);

  let data: unknown;
  try {
    data = readManifestJson(packDir);
  } catch (error) {
    return {
      ready: false,
      lines: [header("unknown", 0, 0), `problem: ${(error as Error).message ?? "error"}`],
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
      lines: [header(rawName, rawFiles, 0), ...checked.errors.map((error) => `problem: ${error}`)],
    };
  }

  try {
    const pack = readPack(packDir);
    const files = pack.files.length;
    const items = pack.files.reduce((total, file) => total + file.items.length, 0);
    return {
      ready: true,
      lines: [header(pack.name, files, items), "ready to load"],
    };
  } catch (error) {
    return {
      ready: false,
      lines: [
        header(checked.pack.name, checked.pack.files.length, 0),
        `problem: ${(error as Error).message ?? "error"}`,
      ],
    };
  }
}

export function runPackCli(packFolder: string, dataFolder: string): string {
  const packDir = resolve(packFolder);
  const dataDir = resolve(dataFolder);

  assertOutsideRepository(packDir);
  assertOutsideRepository(dataDir);

  readManifest(packDir);
  const pack = readPack(packDir);

  mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const store = new RecordStore({ path: join(dataDir, "record.sqlite") });
  try {
    const counts = importPack(store, pack);
    return `pack ${pack.name}: ${counts.files} files, ${counts.items} items, ${counts.skipped} unchanged`;
  } finally {
    store.close();
  }
}

export function runPackExportCli(
  project: string,
  outFolder: string,
  dataFolder: string,
  includeConfidential: boolean,
): string {
  const outDir = resolve(outFolder);
  const dataDir = resolve(dataFolder);

  assertOutsideRepository(outDir);
  assertOutsideRepository(dataDir);

  mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const store = new RecordStore({ path: join(dataDir, "record.sqlite") });
  try {
    const counts = exportPack(store, project, outDir, { includeConfidential });
    return `project ${project}: ${counts.files} files, ${counts.items} items written`;
  } finally {
    store.close();
  }
}

function main(args: string[]): number {
  if (args[0] === "check") {
    if (args.length !== 2) {
      console.error("usage: node apps/server/src/packs/cli.ts check <pack folder>");
      return 1;
    }
    try {
      const result = runPackCheckCli(args[1]);
      for (const line of result.lines) console.log(line);
      return result.ready ? 0 : 1;
    } catch (error) {
      console.error((error as Error).message ?? "error");
      return 1;
    }
  }

  if (args[0] === "export") {
    const confidential = args[4] === "--confidential";
    if (args.length !== (confidential ? 5 : 4) || (args.length === 5 && !confidential)) {
      console.error(
        "usage: node apps/server/src/packs/cli.ts export <project> <out folder> <data folder> [--confidential]",
      );
      return 1;
    }
    try {
      console.log(runPackExportCli(args[1], args[2], args[3], confidential));
      return 0;
    } catch (error) {
      console.error((error as Error).message ?? "error");
      return 1;
    }
  }

  if (args.length !== 2) {
    console.error("usage: node apps/server/src/packs/cli.ts <pack folder> <data folder>");
    return 1;
  }
  try {
    console.log(runPackCli(args[0], args[1]));
    return 0;
  } catch (error) {
    console.error((error as Error).message ?? "error");
    return 1;
  }
}

const entry = process.argv[1] ? pathToFileURL(process.argv[1]).href : "";
if (import.meta.url === entry) {
  process.exitCode = main(process.argv.slice(2));
}
