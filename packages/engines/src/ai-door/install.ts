// Puts a company's own tool on this computer with the company's own installer, when the owner presses for it. The address is
// the one in the list of tools and never comes over the network. The installer is fetched whole before any of it is run.
import { spawn } from "node:child_process";
import { mkdtempSync, openSync, closeSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Family, findProgram, toolEnv } from "./run.ts";
import { plain, saidBy } from "./readers.ts";
import type { ToolSpec } from "./tools.ts";

const FETCH_S = 60;
export const INSTALL_MS = 10 * 60_000;
/** An installer is a page of words. Anything longer is not one. */
const MOST = 2_000_000;

function step(command: string[], o: { env: Record<string, string>; folder: string; input: number | "ignore"; ms: number; signal: AbortSignal; hear?: (words: string) => void }): Promise<{ ok: boolean; said: string }> {
  return new Promise((resolve) => {
    let said = "", over = false;
    const child = spawn(command[0]!, command.slice(1), { cwd: o.folder, env: o.env, stdio: [o.input, "pipe", "pipe"], detached: true });
    const family = new Family(child, o.folder);
    const end = (ok: boolean): void => {
      if (over) return;
      over = true;
      clearTimeout(timer);
      o.signal.removeEventListener("abort", stopped);
      family.stop();
      child.stdout?.destroy(); child.stderr?.destroy();
      resolve({ ok, said });
    };
    const timer = setTimeout(() => end(false), o.ms);
    const stopped = (): void => end(false);
    o.signal.addEventListener("abort", stopped, { once: true });
    const hear = (chunk: Buffer): void => { const words = chunk.toString("utf8"); said = (said + words).slice(-8_000); o.hear?.(words); };
    child.stdout!.on("data", hear);
    child.stderr!.on("data", hear);
    child.on("error", () => end(false));
    child.on("exit", (code) => { setTimeout(() => end(code === 0), 300).unref(); });
  });
}

/** Gives null when the tool is there afterwards, or what to tell the owner. `fetcher` stands in for the network in a test. */
export async function install(tool: ToolSpec, folders: string[], signal: AbortSignal, fetcher: (from: string, to: string) => string[] = (from, to) => [
  "/usr/bin/curl", "--fail", "--silent", "--show-error", "--location", "--proto", "=https", "--proto-redir", "=https", "--max-time", String(FETCH_S), "--max-filesize", String(MOST), "--output", to, from,
], /** Words put before it, where the tools themselves run behind a wall too. */ wall: readonly string[] = [], /** What the installer says while it works. */ hear?: (words: string) => void): Promise<string | null> {
  if (tool.install === undefined) return "it has no installer that AGNTI can run";
  const folder = mkdtempSync(join(tmpdir(), `agnti-ask-${process.pid}-`));
  const file = join(folder, "installer");
  try {
    const env = { ...toolEnv({ ...tool, env: {} }, folders, folder), ...tool.install.env };
    const got = await step([...wall, ...fetcher(tool.install.from, file)], { env, folder, input: "ignore", ms: (FETCH_S + 10) * 1000, signal });
    let size = 0;
    try { size = statSync(file).size; } catch { /* nothing came */ }
    if (!got.ok || size === 0 || size > MOST) return "its installer could not be fetched. Check this computer's internet connection";
    const input = openSync(file, "r");
    let ran;
    try { ran = await step([...wall, ...tool.install.with], { env, folder, input, ms: tool.install.ms ?? INSTALL_MS, signal, hear }); } finally { closeSync(input); }
    if (findProgram(tool, folders) !== null) return null;
    const last = saidBy(plain(ran.said).trim().split("\n").at(-1) ?? "");
    return `its installer ended, and the program is not there${last === null ? "" : `. It said: ${last}`}`;
  } finally { try { rmSync(folder, { recursive: true, force: true }); } catch { /* the system clears its own temporary folder */ } }
}
