// The program that runs models on the owner's own computer. It answers nothing here: AGNTI asks it over its own port. The door
// looks whether it is there, and, when the owner presses for it, gets it with its makers' own installer and opens it. What is
// opened stands outside every wall and stays open: it is the owner's program, as if he had opened it himself.
import { spawn } from "node:child_process";
import { homedir } from "node:os";
import { basename } from "node:path";
import { install } from "./install.ts";
import { findProgram, toolEnv } from "./run.ts";
import type { ToolSpec } from "./tools.ts";

const APP = "/Applications/Ollama.app";
export const MODEL_PORT = 11434;
export const MODEL_PROGRAM: ToolSpec = {
  id: "ollama", name: "Ollama", company: "Ollama", bins: ["ollama", `${APP}/Contents/Resources/ollama`], ask: () => [], systemInArgs: false,
  env: {}, pictures: null, input: "text", reader: "text", status: null, signIn: { how: "none" },
  // It is opened by the door afterwards: from behind the wall, where the installer runs, nothing can be.
  install: { from: "https://ollama.com/install.sh", with: ["/bin/sh"], env: { OLLAMA_NO_START: "1" }, ms: 45 * 60_000 }, page: "https://ollama.com/download", models: [], note: null,
};

export interface ModelProgramView {
  installed: boolean;
  /** Whether the door can get it here. Its installer asks for a password anywhere but on a Mac. */
  gets: boolean;
  doing: "get" | "open" | null; /** Of a hundred. */ done: number; wrong: string | null;
}

export interface ModelProgramParts {
  folders: string[]; wall: readonly string[]; signal: AbortSignal; log: (line: string) => void;
  /** Stand in for the real ones in a test. */
  platform?: string; installs?: typeof install; opens?: (program: string, folders: string[]) => void; answers?: () => Promise<boolean>; waitMs?: number; program?: ToolSpec;
}

/** How far a download is, from the line that the installer's own fetching draws. The last one said counts. */
export function howFar(words: string): number | null {
  const all = [...words.matchAll(/(\d{1,3})(?:\.\d)?%/g)].map((m) => Number(m[1])).filter((n) => n <= 100);
  return all.at(-1) ?? null;
}

export async function answersAt(port: number): Promise<boolean> {
  try { const r = await fetch(`http://127.0.0.1:${port}/api/version`, { redirect: "error", signal: AbortSignal.timeout(2_000) }); await r.body?.cancel(); return r.ok; } catch { return false; }
}

/** Opens it so that it goes on without the door. As an app it also sees to it that it is there after a restart. */
export function openIt(program: string, folders: string[]): void {
  const app = program.startsWith(APP) || findProgram({ ...MODEL_PROGRAM, bins: [MODEL_PROGRAM.bins[1]!] }, folders) !== null;
  const [name, words] = process.platform === "darwin" && app ? ["/usr/bin/open", ["-g", APP, "--args", "hidden"]] as const : [program, ["serve"]] as const;
  const child = spawn(name, [...words], { cwd: homedir(), env: toolEnv(MODEL_PROGRAM, folders, "/tmp"), stdio: "ignore", detached: true });
  child.on("error", () => { /* it does not answer, and that is said */ });
  child.unref();
}

export class ModelProgram {
  private readonly o: ModelProgramParts;
  private now: { doing: "get" | "open"; done: number; control: AbortController } | null = null;
  private wrong: string | null = null;
  constructor(o: ModelProgramParts) { this.o = o; }

  private get program(): ToolSpec { return this.o.program ?? MODEL_PROGRAM; }
  view(): ModelProgramView {
    return { installed: findProgram(this.program, this.o.folders) !== null, gets: (this.o.platform ?? process.platform) === "darwin", doing: this.now?.doing ?? null, done: this.now?.done ?? 0, wrong: this.now === null ? this.wrong : null };
  }

  /** Has it there and open. How it goes stands in the view. */
  ready(): boolean {
    if (this.now !== null) return true;
    const { installed, gets } = this.view();
    if (!installed && !gets) return false;
    const control = new AbortController();
    const mine = this.now = { doing: installed ? "open" as const : "get" as "get" | "open", done: 0, control };
    this.wrong = null;
    void this.see(mine).catch(() => "it could not be started").then((wrong) => {
      if (this.now === mine) this.now = null;
      this.wrong = control.signal.aborted ? null : wrong;
      this.o.log(`${basename(this.program.id)}: ${control.signal.aborted ? "stopped" : wrong ?? "open"}`);
    });
    return true;
  }
  /** Only the getting can be stopped. What is being opened is a moment from being there. */
  stop(): void { if (this.now?.doing === "get") this.now.control.abort(); }

  private async see(job: { doing: "get" | "open"; done: number; control: AbortController }): Promise<string | null> {
    const { folders } = this.o, signal = AbortSignal.any([job.control.signal, this.o.signal]);
    if (job.doing === "get") {
      this.o.log(`${this.program.id}: its installer was started`);
      const wrong = await (this.o.installs ?? install)(this.program, folders, signal, undefined, this.o.wall, (words) => { job.done = Math.max(job.done, Math.min(99, howFar(words) ?? 0)); });
      if (signal.aborted) return null;
      if (wrong !== null) return wrong;
      job.doing = "open";
    }
    const answers = this.o.answers ?? (() => answersAt(MODEL_PORT));
    if (await answers()) return null;
    const program = findProgram(this.program, folders);
    if (program === null) return "it is not there any more";
    (this.o.opens ?? openIt)(program, folders);
    for (const until = Date.now() + (this.o.waitMs ?? 90_000); Date.now() < until && !signal.aborted;) {
      await new Promise((ok) => setTimeout(ok, 500));
      if (await answers()) return null;
    }
    return "it was opened, and does not answer. Open it yourself once, and look at what it says";
  }
}
