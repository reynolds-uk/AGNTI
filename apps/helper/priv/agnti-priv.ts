// agnti-priv's entry point: real files, real processes. Installed root-owned on the workshop machine,
// with the files beside it, and run only through sudo by the helper's user (see apps/helper/README.md).
// Its config is fixed at CONFIG_PATH, owned by root, not writable by anyone else; nothing on its
// command line or in its environment can point it somewhere else.
import { spawn } from "node:child_process";
import { chmodSync, chownSync, closeSync, fchmodSync, lstatSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { pathToFileURL } from "node:url";
import { parseConfig, PrivError } from "./paths.ts";
import type { PrivConfig } from "./paths.ts";
import { treeHash, treeProblems } from "./tree.ts";
import { readEnvFile, writeEnvFile } from "./env-file.ts";
import { privMain, EXIT } from "./core.ts";
import type { PrivDeps, PrivRun } from "./core.ts";

export const CONFIG_PATH = "/etc/agnti-priv/config.json";
const MAX_STDIN = 1_000_000;
const ROOT_PATH = "/usr/bin:/bin:/usr/sbin:/sbin";

function kindOf(s: ReturnType<typeof lstatSync>): "file" | "dir" | "link" | "other" {
  return s.isSymbolicLink() ? "link" : s.isFile() ? "file" : s.isDirectory() ? "dir" : "other";
}

/** Reads the config only if it, and the folder it sits in, are root-owned and not writable by anyone else. */
export function loadConfig(path = CONFIG_PATH): PrivConfig {
  for (const p of [dirname(path), path]) {
    let s;
    try { s = lstatSync(p); } catch { throw new PrivError("bad-config", `missing: ${p}`); }
    if (s.isSymbolicLink() || s.uid !== 0 || (s.mode & 0o022) !== 0) throw new PrivError("bad-config", `must be root-owned and not group- or other-writable: ${p}`);
  }
  return parseConfig(readFileSync(path, "utf8"));
}

export function realDeps(): PrivDeps {
  return {
    run(cmd, args, timeoutMs) {
      return new Promise<PrivRun>((resolve) => {
        const child = spawn(cmd, args, { env: { PATH: ROOT_PATH }, stdio: ["ignore", "pipe", "pipe"] });
        let stdout = "";
        let stderr = "";
        let timedOut = false;
        child.stdout.on("data", (b) => { if (stdout.length < 1_000_000) stdout += b; });
        child.stderr.on("data", (b) => { if (stderr.length < 1_000_000) stderr += b; });
        const t = setTimeout(() => { timedOut = true; child.kill("SIGKILL"); }, timeoutMs);
        child.on("error", (e) => { clearTimeout(t); resolve({ code: null, stdout, stderr: stderr + String(e), timedOut }); });
        child.on("close", (code) => { clearTimeout(t); resolve({ code, stdout, stderr, timedOut }); });
      });
    },
    runAs(uid, gid, cwd, cmd, args, timeoutMs) {
      return new Promise<PrivRun>((resolve) => {
        const child = spawn(cmd, args, { uid, gid, cwd, env: { PATH: ROOT_PATH }, stdio: ["ignore", "pipe", "pipe"] });
        let stdout = "";
        let stderr = "";
        let timedOut = false;
        child.stdout.on("data", (b) => { if (stdout.length < 100_000) stdout += b; });
        child.stderr.on("data", (b) => { if (stderr.length < 100_000) stderr += b; });
        const t = setTimeout(() => { timedOut = true; child.kill("SIGKILL"); }, timeoutMs);
        child.on("error", (e) => { clearTimeout(t); resolve({ code: null, stdout, stderr: stderr + String(e), timedOut }); });
        child.on("close", (code) => { clearTimeout(t); resolve({ code, stdout, stderr, timedOut }); });
      });
    },
    spawnAs(uid, gid, cwd, cmd, args, env, timeoutMs) {
      return new Promise((resolve) => {
        // The job's input and output are agnti-priv's own: for an engine that speaks ACP they carry it to and
        // from the helper (order R1). The helper sends nothing on them otherwise (its input is /dev/null).
        const child = spawn(cmd, args, { uid, gid, cwd, env, stdio: ["inherit", "inherit", "inherit"] });
        let timedOut = false;
        const t = setTimeout(() => { timedOut = true; child.kill("SIGKILL"); }, timeoutMs);
        child.on("error", () => { clearTimeout(t); resolve({ code: null, timedOut }); });
        child.on("close", (code) => { clearTimeout(t); resolve({ code, timedOut }); });
      });
    },
    treeHash: (dir) => treeHash(dir),
    treeProblems: (dir) => treeProblems(dir, 0).map((p) => `${p.path} (${p.why})`),
    stat(path) {
      try {
        const s = lstatSync(path);
        return { uid: s.uid, mode: s.mode, kind: kindOf(s) };
      } catch (e) {
        // Only "no such file" is missing. macOS refuses even root's lstat of some of its own folders (EPERM or
        // EACCES): that is "refused", never missing (patch i). Anything else is "other". Both fail every check
        // except a sweepPrune entry's (Review, 18th December 13:20).
        const code = (e as NodeJS.ErrnoException).code ?? "unknown";
        if (code === "ENOENT") return null;
        return { uid: -1, mode: 0, kind: code === "EPERM" || code === "EACCES" ? "refused" : "other", error: code };
      }
    },
    mkdir(path, mode, uid, gid) {
      mkdirSync(path, { mode });
      chownSync(path, uid, gid);
      chmodSync(path, mode);
    },
    writeFile(path, text, mode) {
      const fd = openSync(path, "wx", mode);
      try { fchmodSync(fd, mode); writeFileSync(fd, text); } finally { closeSync(fd); }
    },
    writeEnvFile: (path, vars) => writeEnvFile(path, vars),
    readEnvFile: (path) => readEnvFile(path),
    readOwner(path) {
      try {
        const st = lstatSync(path);
        if (!st.isFile() || st.uid !== 0 || (st.mode & 0o022) !== 0) return "\0not-root-owned";
        return readFileSync(path, "utf8").trim();
      } catch {
        return null;
      }
    },
    removeFile(path) {
      try { if (lstatSync(path).isFile()) rmSync(path); } catch { /* not there */ }
    },
    async http(method, url, headers, body, timeoutMs) {
      // Only ever the config's own loopback admin door (paths.ts refuses any other address).
      const res = await fetch(url, { method, headers, body, redirect: "error", signal: AbortSignal.timeout(timeoutMs) });
      const text = await res.text();
      return { status: res.status, text: text.slice(0, 100_000) };
    },
    readRootSecret(path) {
      try {
        const s = lstatSync(path);
        if (!s.isFile() || s.uid !== 0 || (s.mode & 0o077) !== 0 || s.size > 1024) return null;
        return readFileSync(path, "utf8").trim();
      } catch {
        return null;
      }
    },
    readStdin() {
      return new Promise((resolve, reject) => {
        let text = "";
        process.stdin.setEncoding("utf8");
        process.stdin.on("data", (c: string) => {
          text += c;
          if (text.length > MAX_STDIN) reject(new PrivError("bad-input", "stdin too large"));
        });
        process.stdin.on("end", () => resolve(text));
        process.stdin.on("error", reject);
      });
    },
    callerUid: () => (process.env.SUDO_UID && /^\d+$/.test(process.env.SUDO_UID) ? Number(process.env.SUDO_UID) : Number.NaN),
    now: () => Date.now(),
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    out: (text) => { process.stdout.write(text); },
    err: (text) => { process.stderr.write(text); },
  };
}

async function entry(): Promise<number> {
  if (process.getuid?.() !== 0) { process.stderr.write("refused not-root: agnti-priv runs only as root, through sudo\n"); return EXIT.refused; }
  let config: PrivConfig;
  try { config = loadConfig(); } catch (e) { process.stderr.write(`refused bad-config: ${(e as Error).message}\n`); return EXIT.refused; }
  return privMain(process.argv.slice(2), config, realDeps());
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await entry();
}
