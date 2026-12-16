// C4: loads a Project Pack from a folder on the Record machine into its record.
// Reads local files and writes the local record. Opens no network connection.
import { mkdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { checkPack } from "../../../../packages/shared/src/pack.ts";
import { assertOutsideRepository } from "../http/server.ts";
import { RecordStore } from "../record/record.ts";
import { importPack } from "./import.ts";
import { readPack } from "./read-pack.ts";

function readManifest(packDir: string): void {
  let raw: string;
  try {
    raw = readFileSync(join(packDir, "pack.json"), "utf8");
  } catch {
    throw new Error("the pack has no readable pack.json");
  }

  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new Error("pack.json is not valid JSON");
  }

  const result = checkPack(data);
  if (!result.ok) throw new Error(`pack.json is not valid: ${result.errors.join("; ")}`);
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

function main(args: string[]): number {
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
