// A stand-in for macOS, for unit tests only. Invented users and paths. The real tests run on the workshop machine (see workshop/).
// sudo reaches only agnti-priv: the fake runs agnti-priv's own code (priv/core.ts) against the same fake machine,
// so the helper's tests go through the real privileged checks.
import type { System, RunResult } from "../src/system.ts";
import type { HelperConfig } from "../src/config.ts";
import { privMain, ownPaths } from "../priv/core.ts";
import type { PrivDeps } from "../priv/core.ts";
import type { PrivConfig } from "../priv/paths.ts";
import { rulesHash } from "../priv/firewall.ts";
import { formatEnv, parseEnv } from "../priv/env-file.ts";

export const SRT_HASH = "a".repeat(64);
export const TREE_HASH = "c".repeat(64);
export const PRIV = "/usr/local/sbin/agnti-priv";
/** The uid the helper itself runs as (what sudo passes on as SUDO_UID). */
export const HELPER_UID = 501;

export function config(over: Partial<HelperConfig> = {}): HelperConfig {
  return {
    privileged: ["/usr/bin/sudo", "-n", PRIV],
    jobUsers: ["jobuser1", "jobuser2"],
    workRoot: "/srv/work",
    deny: ["/Users", "/srv/work", "/Volumes"],
    sweepRoots: ["/Users", "/private/tmp", "/private/var/folders", "/srv"],
    node: "/opt/node/bin/node",
    sandboxRuntime: { dir: "/opt/sandbox", cliSha256: SRT_HASH },
    firewall: { anchor: "agnti/jobs" },
    doors: { gatewayPort: 4320, searchPort: 8888 },
    stopWithinMs: 10_000,
    ...over,
  };
}

const rulesText = (n: number) => Array.from({ length: n }, (_, i) => (i % 2 ? "pass out quick on lo0" : "block drop out quick")).join("\n");

/** agnti-priv's own config for the same invented machine. */
export function privConfig(c: HelperConfig, over: Partial<PrivConfig> = {}): PrivConfig {
  return {
    workRoot: c.workRoot,
    jobUsers: c.jobUsers,
    runtimeDir: c.sandboxRuntime.dir,
    runtimeCli: `${c.sandboxRuntime.dir}/dist/cli.js`,
    runtimeTreeSha256: TREE_HASH,
    node: c.node,
    firewallAnchor: c.firewall.anchor,
    firewallRulesSha256: rulesHash(rulesText(4)),
    doors: c.doors,
    deny: c.deny,
    readOnly: ["/opt/engine"],
    sweepRoots: c.sweepRoots,
    sweepPrune: [],
    stopWithinMs: c.stopWithinMs,
    ...over,
  };
}

export interface JobCall { uid: number; gid: number; cwd: string; cmd: string; args: string[]; env: Record<string, string> }

export interface FakeState {
  srtVersion: string | null;
  srtHash: string | null;
  /** What agnti-priv's tree hash and owner check see in the runtime folder. */
  runtimeHash: string;
  runtimeProblems: string[];
  nodeOwnedByRoot: boolean;
  firewallOn: boolean;
  anchorRules: number;
  users: Record<string, { uid: number; gid: number; groups: string[] }>;
  /** Processes per uid; killed by pkill unless "stubborn" (survives this many kills). */
  procs: Record<number, string[]>;
  stubborn: Record<number, number>;
  /** A launchd agent that only bootout ends. */
  launchd: Record<number, string[]>;
  sockets: Record<number, string[]>;
  filesOutside: Record<number, string[]>;
  homes: Set<string>;
  /** What `getconf DARWIN_USER_DIR` says for each job user (as that user), or a failure. */
  userDirs: Record<string, string | null>;
  /**
   * Other folders on the machine, by what root sees: "listable", "protected" (root's listing is refused), "link",
   * or "lstat-refused" (macOS refuses even root's lstat; find then reports it as an error, -prune or not).
   */
  folders: Record<string, "listable" | "protected" | "link" | "lstat-refused" | "lstat-eacces" | "lstat-eloop">;
  /** Extra error lines find prints (it then exits 1). */
  findErrors?: string[];
  /** Overrides for what lstat says of a job user's own folders (null: missing). */
  ownOver?: Record<string, { uid: number; mode: number; kind: "file" | "dir" | "link" | "other" | "refused"; error?: string } | null>;
  /** Folders the fake's rm cannot remove. */
  stuck?: string[];
  /** A command whose check is broken (exits 2) inside agnti-priv. */
  broken?: string;
  jobRun: (call: JobCall) => RunResult;
  /** Root-only files agnti-priv may read as secrets (the gateway's admin token), by path. */
  rootSecrets?: Record<string, string>;
  /** agnti-priv's HTTP calls to the gateway's admin door. Default: real fetch (tests start a real gateway on loopback). */
  http?: PrivDeps["http"];
}

export function fakeMac(over: Partial<FakeState> = {}, privOver: Partial<PrivConfig> = {}, helper: HelperConfig = config()) {
  const s: FakeState = {
    srtVersion: "0.0.83", srtHash: SRT_HASH, runtimeHash: TREE_HASH, runtimeProblems: [], nodeOwnedByRoot: true,
    firewallOn: true, anchorRules: 4,
    users: { jobuser1: { uid: 601, gid: 20, groups: ["staff"] }, jobuser2: { uid: 602, gid: 20, groups: ["staff"] } },
    procs: {}, stubborn: {}, launchd: {}, sockets: {}, filesOutside: {}, homes: new Set(), folders: {},
    userDirs: { jobuser1: "/var/folders/zz/abc123def456/0/", jobuser2: "/var/folders/zz/ghi789jkl012/0/" },
    jobRun: () => ({ code: 0, stdout: "done\n", stderr: "", timedOut: false }),
    ...over,
  };
  const calls: string[][] = [];
  /** Files the helper wrote (its evidence). */
  const files = new Map<string, string>();
  /** Folders and files agnti-priv made, with their owner and mode. */
  const made = new Map<string, { uid: number; mode: number; kind: "file" | "dir" }>();
  const rootFiles = new Map<string, string>();
  const envFiles = new Map<string, string>();
  /** Every value agnti-priv was handed on its input. */
  const inputs: string[] = [];
  /** Every HTTP call agnti-priv made: method and path only (never a header). */
  const httpCalls: string[] = [];
  let clock = 0;
  const ok = (stdout = ""): RunResult => ({ code: 0, stdout, stderr: "", timedOut: false });
  const none = (): RunResult => ({ code: 1, stdout: "", stderr: "", timedOut: false });
  const uidOf = (u: string) => (/^\d+$/.test(u) ? Number(u) : s.users[u]?.uid);
  made.set(helper.workRoot, { uid: 0, mode: 0o755, kind: "dir" });

  // What a root process sees: the machine's commands.
  async function machine(cmd: string, a: string[]): Promise<RunResult> {
    calls.push([cmd, ...a]);
    clock += 5;
    if (s.broken === cmd) return { code: 2, stdout: "", stderr: `${cmd}: failed`, timedOut: false };
    switch (cmd) {
      case "/usr/bin/id": {
        const u = s.users[a[a.length - 1]];
        if (!u) return { code: 1, stdout: "", stderr: "no such user", timedOut: false };
        return ok(a[0] === "-Gn" ? `${u.groups.join(" ")}\n` : a[0] === "-g" ? `${u.gid}\n` : `${u.uid}\n`);
      }
      case "/sbin/pfctl":
        if (a[0] === "-s") return ok(`Status: ${s.firewallOn ? "Enabled" : "Disabled"} for 2 days\n`);
        return ok(rulesText(s.anchorRules));
      case "/usr/bin/pkill": {
        const uid = Number(a[a.length - 1]);
        if ((s.stubborn[uid] ?? 0) > 0) { s.stubborn[uid]--; return ok(); }
        delete s.procs[uid];
        return ok();
      }
      case "/bin/launchctl": {
        const uid = Number(a[1].split("/")[1]);
        delete s.launchd[uid];
        delete s.sockets[uid];
        return ok();
      }
      case "/usr/bin/pgrep": {
        const uid = Number(a[1]);
        const left = [...(s.procs[uid] ?? []), ...(s.launchd[uid] ?? [])];
        return left.length ? ok(left.join("\n")) : none();
      }
      case "/usr/sbin/lsof": {
        const uid = uidOf(a[3])!;
        const left = s.sockets[uid] ?? [];
        return left.length ? ok(`COMMAND PID USER\n${left.join("\n")}`) : none();
      }
      case "/usr/bin/find": {
        const uid = Number(a[a.indexOf("-user") + 1]);
        const errors = [
          ...Object.entries(s.folders).filter(([, f]) => f === "lstat-refused").map(([p]) => `find: ${p}: Operation not permitted`),
          ...Object.entries(s.folders).filter(([, f]) => f === "lstat-eacces").map(([p]) => `find: ${p}: Permission denied`),
          ...(s.findErrors ?? []),
        ];
        const stdout = (s.filesOutside[uid] ?? []).join("\n");
        return errors.length === 0 ? ok(stdout) : { code: 1, stdout, stderr: errors.map((e) => `${e}\n`).join(""), timedOut: false };
      }
      case "/bin/ls": {
        const p = a[a.length - 1];
        const f = s.folders[p];
        if (f === "listable" || f === "link") return ok("x\n");
        if (f === "lstat-eacces") return { code: 1, stdout: "", stderr: `ls: ${p}: Permission denied\n`, timedOut: false };
        if (f === "protected" || f === "lstat-refused") return { code: 1, stdout: "", stderr: `ls: ${p}: Operation not permitted\n`, timedOut: false };
        return { code: 1, stdout: "", stderr: `ls: ${p}: No such file or directory\n`, timedOut: false };
      }
      case "/bin/rm": if (!s.stuck?.includes(a[a.length - 1])) s.homes.delete(a[a.length - 1]); return ok();
      case "/bin/test": return s.homes.has(a[1]) ? ok() : none();
      default: return { code: 127, stdout: "", stderr: `fake: unknown ${cmd}`, timedOut: false };
    }
  }

  async function agntiPriv(args: string[], input: string | undefined): Promise<RunResult> {
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    if (input !== undefined) inputs.push(input);
    const d: PrivDeps = {
      run: (cmd, a) => machine(cmd, a),
      async runAs(uid, gid, cwd, cmd, a) {
        calls.push(["runAs", String(uid), `cwd=${cwd}`, cmd, ...a]);
        const user = Object.keys(s.users).find((u) => s.users[u].uid === uid);
        const dir = user ? s.userDirs[user] : null;
        if (cmd !== "/usr/bin/getconf" || a[0] !== "DARWIN_USER_DIR" || !dir) return { code: 1, stdout: "", stderr: "getconf: failed", timedOut: false };
        return ok(`${dir}\n`);
      },
      async spawnAs(uid, gid, cwd, cmd, a, env) {
        calls.push(["as", String(uid), `cwd=${cwd}`, cmd, ...a]);
        const r = s.jobRun({ uid, gid, cwd, cmd, args: a, env });
        stdout += r.stdout;
        stderr += r.stderr;
        timedOut = r.timedOut;
        return { code: r.code, timedOut: r.timedOut };
      },
      treeHash: () => s.runtimeHash,
      treeProblems: () => s.runtimeProblems,
      stat(path) {
        if (path === helper.node) return { uid: s.nodeOwnedByRoot ? 0 : HELPER_UID, mode: 0o755, kind: "file" };
        if (path === `${helper.sandboxRuntime.dir}/dist/cli.js`) return { uid: 0, mode: 0o644, kind: "file" };
        if (s.ownOver && Object.hasOwn(s.ownOver, path)) return s.ownOver[path];
        for (const [user, dir] of Object.entries(s.userDirs)) {
          if (!dir || !s.users[user]) continue;
          const base = `/private${dir.replace(/\/0\/?$/, "")}`;
          if (path === base.slice(0, base.lastIndexOf("/"))) return { uid: 0, mode: 0o755, kind: "dir" };
          if (ownPaths(base).includes(path)) return { uid: s.users[user].uid, mode: 0o700, kind: "dir" };
        }
        const m = made.get(path);
        if (m) return { uid: m.uid, mode: m.mode, kind: m.kind };
        const f = s.folders[path];
        if (f === "lstat-refused") return { uid: -1, mode: 0, kind: "refused", error: "EPERM" };
        if (f === "lstat-eacces") return { uid: -1, mode: 0, kind: "refused", error: "EACCES" };
        if (f === "lstat-eloop") return { uid: -1, mode: 0, kind: "other", error: "ELOOP" };
        if (f) return { uid: 0, mode: 0o755, kind: f === "link" ? "link" : "dir" };
        return null;
      },
      mkdir(path, mode, uid) {
        if (made.has(path)) throw new Error(`exists: ${path}`);
        made.set(path, { uid, mode, kind: "dir" });
        if (path.endsWith("/home") || path.endsWith("/work")) s.homes.add(path);
      },
      writeFile(path, text, mode) {
        if (made.has(path)) throw new Error(`exists: ${path}`);
        made.set(path, { uid: 0, mode, kind: "file" });
        rootFiles.set(path, text);
      },
      writeEnvFile(path, vars) {
        if (made.has(path)) throw new Error(`exists: ${path}`);
        made.set(path, { uid: 0, mode: 0o600, kind: "file" });
        envFiles.set(path, formatEnv(vars));
      },
      readEnvFile(path) {
        const text = envFiles.get(path);
        if (text === undefined) throw new Error(`missing: ${path}`);
        return parseEnv(text);
      },
      readOwner(path) {
        const m = made.get(path);
        if (!m) return null;
        if (m.uid !== 0) return "\0not-root-owned";
        return (rootFiles.get(path) ?? "").trim();
      },
      removeFile(path) { envFiles.delete(path); rootFiles.delete(path); made.delete(path); },
      async http(method, url, headers, body, timeoutMs) {
        httpCalls.push(`${method} ${new URL(url).pathname}`);
        if (s.http) return s.http(method, url, headers, body, timeoutMs);
        const res = await fetch(url, { method, headers, body, signal: AbortSignal.timeout(timeoutMs) });
        return { status: res.status, text: await res.text() };
      },
      readRootSecret: (path) => s.rootSecrets?.[path] ?? null,
      readStdin: async () => input ?? "",
      callerUid: () => HELPER_UID,
      now: () => clock,
      sleep: async (ms) => { clock += ms; },
      out: (t) => { stdout += t; },
      err: (t) => { stderr += t; },
    };
    const code = await privMain(args, privConfig(helper, privOver), d);
    return { code, stdout, stderr, timedOut };
  }

  const sys: System = {
    async run(cmd, args, opts = {}) {
      if (cmd === "/usr/bin/sudo") {
        calls.push([cmd, ...args]);
        const a = args[0] === "-n" ? args.slice(1) : args;
        // The sudo rule names agnti-priv and nothing else.
        if (a[0] !== PRIV) return { code: 1, stdout: "", stderr: "sudo: a password is required", timedOut: false };
        return agntiPriv(a.slice(1), opts.input);
      }
      return machine(cmd, args);
    },
    readText(path) {
      if (path.endsWith("/package.json") && path.includes("/opt/sandbox/")) return s.srtVersion === null ? null : JSON.stringify({ version: s.srtVersion });
      return files.get(path) ?? null;
    },
    sha256(path) { return path.endsWith("/dist/cli.js") ? s.srtHash : null; },
    writeText(path, text) { files.set(path, text); },
    mkdir() { /* the helper's own folders */ },
    now: () => clock,
    sleep: async (ms) => { clock += ms; },
  };
  /** A job folder as agnti-priv's prepare leaves it, for tests that start at the stop. */
  function seedJob(jobDir: string, user: string): void {
    const uid = s.users[user]?.uid ?? 0;
    made.set(jobDir, { uid: 0, mode: 0o755, kind: "dir" });
    made.set(`${jobDir}/owner`, { uid: 0, mode: 0o644, kind: "file" });
    rootFiles.set(`${jobDir}/owner`, `${user}\n`);
    made.set(`${jobDir}/home`, { uid, mode: 0o700, kind: "dir" });
    s.homes.add(`${jobDir}/home`);
  }
  return { sys, state: s, calls, files, made, rootFiles, envFiles, inputs, httpCalls, priv: agntiPriv, seedJob };
}

export const manifest = (over: Record<string, unknown> = {}) => ({
  manifestVersion: 1,
  jobId: "research-0001",
  engine: { adapter: "acp", version: "1.0.0" },
  modelRoute: { allowedModels: ["local/small-model"] },
  environment: { network: "gateway-and-search", timeLimitSeconds: 60 },
  authority: { read: ["workspace"], write: ["workspace"], tools: [], mayAskFor: [] },
  budget: { currency: "GBP", limitMinor: 100 },
  deadline: "2026-12-16T06:00:00Z",
  ...over,
});
