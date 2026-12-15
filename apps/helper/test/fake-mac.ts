// A stand-in for macOS, for unit tests only. Invented users and paths. The real tests run on the workshop machine (see workshop/).
import type { System, RunResult } from "../src/system.ts";
import type { HelperConfig } from "../src/config.ts";

const HOME_TMP = ["", "home", "tmp"].join("/");

export const SRT_HASH = "a".repeat(64);

export function config(over: Partial<HelperConfig> = {}): HelperConfig {
  return {
    privileged: ["/usr/bin/sudo", "-n"],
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

export interface FakeState {
  srtVersion: string | null;
  srtHash: string | null;
  firewallOn: boolean;
  anchorRules: number;
  users: Record<string, { uid: number; groups: string[] }>;
  /** Processes per uid; killed by pkill unless "stubborn" (survives this many kills). */
  procs: Record<number, string[]>;
  stubborn: Record<number, number>;
  /** A launchd agent that only bootout ends. */
  launchd: Record<number, string[]>;
  sockets: Record<number, string[]>;
  filesOutside: Record<number, string[]>;
  homes: Set<string>;
  jobRun: (argv: string[]) => RunResult;
}

export function fakeMac(over: Partial<FakeState> = {}) {
  const s: FakeState = {
    srtVersion: "0.0.83", srtHash: SRT_HASH, firewallOn: true, anchorRules: 4,
    users: { jobuser1: { uid: 601, groups: ["staff"] }, jobuser2: { uid: 602, groups: ["staff"] } },
    procs: {}, stubborn: {}, launchd: {}, sockets: {}, filesOutside: {}, homes: new Set(),
    jobRun: () => ({ code: 0, stdout: "done\n", stderr: "", timedOut: false }),
    ...over,
  };
  const calls: string[][] = [];
  const files = new Map<string, string>();
  let clock = 0;
  const ok = (stdout = ""): RunResult => ({ code: 0, stdout, stderr: "", timedOut: false });
  const none = (): RunResult => ({ code: 1, stdout: "", stderr: "", timedOut: false });
  const uidOf = (u: string) => (/^\d+$/.test(u) ? Number(u) : s.users[u]?.uid);

  const sys: System = {
    async run(cmd, args) {
      calls.push([cmd, ...args]);
      clock += 5;
      let a = args;
      if (cmd === "/usr/bin/sudo") {
        a = a[0] === "-n" ? a.slice(1) : a;
        if (a[0] === "-u") return s.jobRun(a);
        cmd = a[0]; a = a.slice(1);
      }
      switch (cmd) {
        case "/usr/bin/id": {
          const u = s.users[a[a.length - 1]];
          if (!u) return { code: 1, stdout: "", stderr: "no such user", timedOut: false };
          return ok(a[0] === "-Gn" ? `${u.groups.join(" ")}\n` : `${u.uid}\n`);
        }
        case "/sbin/pfctl":
          if (a[0] === "-s") return ok(`Status: ${s.firewallOn ? "Enabled" : "Disabled"} for 2 days\n`);
          return ok(Array.from({ length: s.anchorRules }, (_, i) => (i % 2 ? "pass out quick on lo0" : "block drop out quick")).join("\n"));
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
          return ok((s.filesOutside[uid] ?? []).join("\n"));
        }
        case "/bin/rm": s.homes.delete(a[a.length - 1]); return ok();
        case "/bin/test": return s.homes.has(a[1]) ? ok() : none();
        case "/bin/mkdir": for (const p of a.slice(1)) if (p.endsWith(HOME_TMP)) s.homes.add(p.slice(0, -"/tmp".length)); return ok();
        case "/usr/sbin/chown": return ok();
        default: return { code: 127, stdout: "", stderr: `fake: unknown ${cmd}`, timedOut: false };
      }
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
  return { sys, state: s, calls, files };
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
