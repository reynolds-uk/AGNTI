// Routes (routes.sh) beside the companies' tools. It is an open program that knows what is left of each plan, because it asks
// the companies' own programs, and it uses up none of a plan in doing so. The door asks it one question and passes on
// the answer, which AGNTI cuts down to the numbers. AGNTI gets it with the first plan, unless the owner leaves it out, and it is never put into the owner's AIs from here.
import { realpathSync } from "node:fs";
import { dirname } from "node:path";
import { readRoutes } from "../../../shared/src/routes-now.ts";
import { plain, saidBy } from "./readers.ts";
import { findProgram, shortRun } from "./run.ts";
import type { ToolSpec } from "./tools.ts";

/** Asking the companies' programs takes it a few seconds, and far longer on a slow computer that has only just started. */
const ASK_MS = 60_000;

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
/** `now` is what it says, as it said it. Without an answer that can be read, `why` says what happened, in a few plain words. */
export interface RoutesSaid { now: object | null; why: string | null }

/** What it says now, for work that nobody watches. */
export async function askRoutes(folders: string[], o: Around & { ms?: number }): Promise<RoutesSaid> {
  const found = findProgram(ROUTES, folders), ms = o.ms ?? ASK_MS;
  if (found === null) return { now: null, why: "it is not on this computer" };
  const { said, aside, late, code } = await shortRun(ROUTES, NODE, [realpathSync(found), "now", "--json", "--alone"], routesFolders(folders), { ...o, ms });
  // Only its answer is read, not what it says beside it. It ends with 3 when none of them can take work, and that is an answer too.
  const from = said.indexOf("{"), to = said.lastIndexOf("}");
  if (from >= 0 && to > from) {
    try { const v: unknown = JSON.parse(said.slice(from, to + 1)); if (readRoutes(v) !== null) return { now: v as object, why: null }; } catch { /* no answer: why is said below */ }
  }
  if (late) return { now: null, why: `it did not finish within ${Math.round(ms / 1000)} seconds` };
  const word = wordOfIts(aside);
  if (word !== null) return { now: null, why: `it said: ${word}` };
  return { now: null, why: from >= 0 ? "its answer could not be read" : `it ended${code === null ? "" : ` with ${code}`} and said nothing` };
}

/**
 * The first line of its own that says what went wrong, short and plain. The lines that name places in its code are left out,
 * and so are email addresses and anything that could be a key: it is shown to the owner and written in the door's log.
 */
function wordOfIts(aside: string): string | null {
  const lines = plain(aside).split(/\r?\n/).map((l) => l.trim()).filter((l) => l !== "" && !/^(?:at |\^|\(Use |file:|node:|\(node:|\{|\}|throw )/.test(l));
  const line = lines.find((l) => /^\w*Error\b/.test(l)) ?? lines.find((l) => /error|cannot|could not|couldn't|denied|not permitted|needs/i.test(l)) ?? lines[0];
  return line === undefined ? null : saidBy(line);
}
