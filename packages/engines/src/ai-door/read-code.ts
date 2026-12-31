// Answers a question about a project's code with an AI from a plan. The code is unpacked in a folder of its own, behind the same
// walls as for a change; the AI looks around there and answers in words. Whatever it did to the files goes with the folder.
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { QUESTION, READ_MOST } from "../../../shared/src/ai-use.ts";
import type { Took } from "../../../shared/src/ai-use.ts";
import { Stop, fitsWhenOpen, holdBack, run as runIn } from "./build.ts";
import { ask, toolEnv } from "./run.ts";
import type { AskResult } from "./run.ts";
import type { ToolSpec } from "./tools.ts";
import type { Walls } from "./walls.ts";

const TOTAL_MS = 10 * 60_000;
const QUIET_MS = 4 * 60_000;
/** Before it reaches for something, it often says what it is about to look at. That much is held back, to see whether more comes. */
const ALOUD = 400;

/** How many letters of file names go along. */
const NAMES = 20_000;
/** Beyond this many, nobody reads a list. */
const MAX_LISTED = 40_000;

/** The files that are there, those nearest the top first, so that it need not search for where things are. */
export function filesIn(root: string): string {
  const found: string[] = [];
  let folders = [""];
  while (folders.length > 0 && found.length < MAX_LISTED) {
    const next: string[] = [];
    for (const folder of folders) for (const e of readdirSync(join(root, folder), { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      if (e.name === "node_modules" || /[\u0000-\u001f\u007f]/.test(e.name)) continue;
      const path = folder === "" ? e.name : `${folder}/${e.name}`;
      if (e.isDirectory()) next.push(path); else if (e.isFile()) found.push(path);
    }
    folders = next;
  }
  let left = NAMES;
  const shown = found.filter((f) => (left -= f.length + 1) >= 0);
  return `The files in the folder${shown.length < found.length ? `, ${shown.length} of ${found.length}` : ""}:\n${shown.join("\n")}`;
}

export interface ReadAsk {
  tool: ToolSpec; program: string; folders: string[]; model: string | null; walls: Walls;
  system: string; prompt: string;
  /** The code, as a .tar.gz with one folder at its top. */
  code: Buffer;
  onPiece: (text: string) => void; onTool: () => void; onTook?: (took: Took) => void;
  signal: AbortSignal;
  env?: Record<string, string | undefined>;
  /** Folders of programs, where the tool keeps its closer wall. */
  closer?: string[];
  limits?: { total?: number; most?: number };
}

/** Lets an answer through, and leaves out what was only said on the way to looking something up. */
export function withoutAsides(out: (text: string) => void): { piece: (text: string) => void; tool: () => void; end: () => void } {
  let held = "", open = false, broke = false;
  const give = (text: string): void => { out(broke ? `\n\n${text.trimStart()}` : text); broke = false; };
  return {
    piece: (text) => {
      if (open) { give(text); return; }
      held += text;
      if (held.length > ALOUD) { open = true; give(held); held = ""; }
    },
    // What was let through already stays, and what comes next is a paragraph of its own.
    tool: () => { if (open) { broke = true; open = false; } held = ""; },
    end: () => { if (held.trim() !== "") give(held); held = ""; },
  };
}

export async function readCode(o: ReadAsk): Promise<AskResult | { ok: false; why: string; said?: string }> {
  const spec = o.tool.build;
  // One that works with a model here lives behind a wall that ends at that model, and answers no questions in Chat.
  if (spec === undefined || spec.wall === "alone") return { ok: false, why: "cannot-read-code" };
  const root = realpathSync(mkdtempSync(join(tmpdir(), `agnti-build-${process.pid}-`)));
  const paths = [...new Set([dirname(process.execPath), ...o.folders])];
  const place = join(root, "work"), project = join(place, "project");
  const inside = (command: string[], cwd: string, ms: number, signal = o.signal) =>
    runIn(o.walls.checks(root), command, { cwd, env: { ...toolEnv({ ...o.tool, env: {} }, paths, root, o.env), HOME: root }, root, signal, ms });
  try {
    if (!await fitsWhenOpen(o.code)) return { ok: false, why: "code-unreadable" };
    mkdirSync(join(place, "home"), { recursive: true });
    mkdirSync(project);
    const packed = join(root, "code.tgz");
    writeFileSync(packed, o.code, { mode: 0o600 });
    const opened = await inside(["tar", "-xzf", packed, "-C", project, "--strip-components", "1"], project, 300_000);
    if (o.signal.aborted) return { ok: false, why: "stopped" };
    if (!opened.ok || !lstatSync(project).isDirectory()) return { ok: false, why: "code-unreadable" };
    rmSync(packed, { force: true });
    holdBack(project);
    let said = false;
    const words = withoutAsides((text) => { said = true; o.onPiece(text); });
    const end = await ask({
      tool: o.tool, program: o.program, folders: paths, model: o.model, system: o.system, prompt: `${filesIn(project)}\n\n${o.prompt}`, signal: o.signal, env: o.env,
      wall: spec.wall === "own" ? [] : o.walls.files(place, spec.keeps),
      totalMs: o.limits?.total ?? TOTAL_MS, quietMs: QUIET_MS, most: o.limits?.most ?? READ_MOST * QUESTION, onTook: o.onTook, onPiece: words.piece,
      build: { root: place, project, closer: o.closer, reads: true, onTool: () => { words.tool(); o.onTool(); } },
    });
    if (end.ok) { words.end(); return said ? end : { ok: false, why: "empty" }; }
    return end.why === "too-much" ? { ok: false, why: "read-too-much" } : end;
  } catch (e) {
    return { ok: false, why: o.signal.aborted ? "stopped" : e instanceof Stop ? e.why : "failed" };
  } finally {
    // From inside the wall, as something that still runs could turn a folder into a way out while it is being emptied.
    const clear = () => inside(["/bin/rm", "-rf", root], "/", 120_000, new AbortController().signal).catch(() => {});
    await clear();
    if (existsSync(root)) await clear();
  }
}
