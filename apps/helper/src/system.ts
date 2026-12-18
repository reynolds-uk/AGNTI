// Everything the helper does to the machine goes through this one interface, so tests can stand in for macOS.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";

export interface RunResult { code: number | null; stdout: string; stderr: string; timedOut: boolean }

export interface System {
  run(cmd: string, args: string[], opts?: { timeoutMs?: number; env?: Record<string, string>; input?: string }): Promise<RunResult>;
  readText(path: string): string | null;
  sha256(path: string): string | null;
  writeText(path: string, text: string): void;
  /** Makes a folder and its parents, owned by the helper, mode 755. */
  mkdir(path: string): void;
  now(): number;
  sleep(ms: number): Promise<void>;
}

/** How long run() waits for a program's output after the program itself has exited. */
export const EXIT_GRACE_MS = 2000;

export function nodeSystem(): System {
  return {
    run(cmd, args, opts = {}) {
      return new Promise((resolve) => {
        // No shell: arguments are passed as they are, never parsed.
        const child = spawn(cmd, args, { env: opts.env ?? { PATH: "/usr/bin:/bin:/usr/sbin:/sbin" }, stdio: [opts.input === undefined ? "ignore" : "pipe", "pipe", "pipe"] });
        if (opts.input !== undefined) { child.stdin!.on("error", () => { /* the program closed its input early */ }); child.stdin!.end(opts.input); }
        let stdout = "";
        let stderr = "";
        let timedOut = false;
        child.stdout.on("data", (b) => { if (stdout.length < 1_000_000) stdout += b; });
        child.stderr.on("data", (b) => { if (stderr.length < 1_000_000) stderr += b; });
        const t = opts.timeoutMs ? setTimeout(() => { timedOut = true; child.kill("SIGKILL"); }, opts.timeoutMs) : null;
        // A process the program left behind can hold its output open long after the program itself has ended (a
        // job's child, through sudo and agnti-priv: P3 tests, 18th December). The result is the program's own: once
        // it has exited, wait at most EXIT_GRACE_MS for the rest of its output, then stop listening.
        let grace: ReturnType<typeof setTimeout> | null = null;
        child.on("exit", () => {
          if (t) clearTimeout(t);
          grace = setTimeout(() => { child.stdout.destroy(); child.stderr.destroy(); }, EXIT_GRACE_MS);
        });
        child.on("error", (e) => { if (t) clearTimeout(t); if (grace) clearTimeout(grace); resolve({ code: null, stdout, stderr: stderr + String(e), timedOut }); });
        child.on("close", (code) => { if (t) clearTimeout(t); if (grace) clearTimeout(grace); resolve({ code, stdout, stderr, timedOut }); });
      });
    },
    readText(path) { try { return readFileSync(path, "utf8"); } catch { return null; } },
    sha256(path) {
      if (!existsSync(path)) return null;
      try { return createHash("sha256").update(readFileSync(path)).digest("hex"); } catch { return null; }
    },
    writeText(path, text) { writeFileSync(path, text, { mode: 0o644 }); },
    mkdir(path) { mkdirSync(path, { recursive: true, mode: 0o755 }); },
    now: () => Date.now(),
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  };
}
