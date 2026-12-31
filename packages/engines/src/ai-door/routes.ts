// Routes (routes.sh) beside the companies' tools. It is an open program that knows what is left of each plan, because it asks
// the companies' own programs, and it uses up none of a plan in doing so. The door asks it one question and passes on
// the answer, which AGNTI cuts down to the numbers. AGNTI gets it with the first plan, unless the owner leaves it out, and it is never put into the owner's AIs from here.
import { realpathSync } from "node:fs";
import { dirname } from "node:path";
import { readRoutes } from "../../../shared/src/routes-now.ts";
import { findProgram, shortRun } from "./run.ts";
import type { ToolSpec } from "./tools.ts";

/** Asking Claude Code and Codex takes it a few seconds. */
const ASK_MS = 30_000;

export const ROUTES: ToolSpec = {
  id: "routes", name: "Routes", company: "Routes", bins: ["routes"], ask: () => [], systemInArgs: false,
  env: { ROUTES_QUIET: "1", ROUTES_TELL: "off" }, pictures: null, input: "text", reader: "text", status: null, signIn: { how: "none" },
  install: { from: "https://routes.sh/install", with: ["/bin/sh"] }, page: "https://routes.sh", models: [], note: null,
};

/** Routes is started by this same Node, which need not be in any of the door's folders. */
const NODE = process.execPath;
export const routesFolders = (folders: string[]): string[] => [...new Set([...folders, dirname(NODE)])];
export const routesHere = (folders: string[]): boolean => findProgram(ROUTES, folders) !== null;

export interface Around { wall: string[]; signal: AbortSignal }
/** What it says now, for work that nobody watches, as it said it. Null when it is not there, or gave no answer that can be read. */
export async function askRoutes(folders: string[], o: Around): Promise<object | null> {
  const found = findProgram(ROUTES, folders);
  if (found === null) return null;
  const { output } = await shortRun(ROUTES, NODE, [realpathSync(found), "now", "--json", "--alone"], routesFolders(folders), { ...o, ms: ASK_MS });
  // It ends with 3 when none of them can take work, and that is an answer too.
  const from = output.indexOf("{"), to = output.lastIndexOf("}");
  if (from < 0 || to < from) return null;
  try { const said: unknown = JSON.parse(output.slice(from, to + 1)); return readRoutes(said) === null ? null : said as object; } catch { return null; }
}
