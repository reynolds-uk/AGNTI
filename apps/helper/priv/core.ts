// agnti-priv: the only program the helper may run as root (Review M1, M2, M3, M5).
// Four jobs, each checked here and nowhere else:
//   check                      the runtime tree, the Node it runs on, and the firewall, against what was recorded
//   prepare <user> <job id>    make the job's folders and write its settings and variables (read from stdin)
//   run <user> <job id> <lease seconds> -- <program> [args…]
//                              run the job as its user, inside the sandbox runtime, for at most the lease
//   mint <user> <job id>       mint the job's gateway key under root's caps, into its variables file only (J5)
//   stop <user> <job id>       close the job's key, stop everything the user owns and prove it (R4); prints a JSON report
// Everything it touches goes through PrivDeps, so the same code runs on the workshop machine and in tests.
// Node's own modules only, and only files in this folder.
import type { PrivConfig } from "./paths.ts";
import { PrivError, checkUser, jobPaths } from "./paths.ts";
import { checkSettings } from "./settings-check.ts";
import { formatEnv } from "./env-file.ts";
import { rulesMatch } from "./firewall.ts";
import { wrappedCommand } from "./command.ts";
import { runtimeTempVars } from "./runtime-env.ts";
import { checkGateway, closeKey, mintKey, parseMintInput } from "./mint.ts";
import type { KeyUse, MintDeps } from "./mint.ts";

export interface PrivRun { code: number | null; stdout: string; stderr: string; timedOut: boolean }

export interface PrivDeps extends MintDeps {
  /** Runs a program as root, with no shell. */
  run(cmd: string, args: string[], timeoutMs: number): Promise<PrivRun>;
  /** Runs a short program as uid/gid in a folder that user may enter, with no shell, and returns its output. */
  runAs(uid: number, gid: number, cwd: string, cmd: string, args: string[], timeoutMs: number): Promise<PrivRun>;
  /** Runs the job's program as uid/gid; its output passes straight through. */
  spawnAs(uid: number, gid: number, cwd: string, cmd: string, args: string[], env: Record<string, string>, timeoutMs: number): Promise<{ code: number | null; timedOut: boolean }>;
  treeHash(dir: string): string;
  /** Every path under dir that is not owned by root, is group- or other-writable, or is a link. */
  treeProblems(dir: string): string[];
  /**
   * lstat. null only when the path does not exist (ENOENT). When the system refuses the lstat itself with EPERM or
   * EACCES (macOS does, even for root, on some of its own folders) the kind is "refused"; any other failure is
   * "other". Both carry uid -1 and the error code, so no owner or kind check passes on them: only pruneReport
   * accepts "refused" (Review, 18th December 13:20), and only for exact sweepPrune entries.
   */
  stat(path: string): { uid: number; mode: number; kind: "file" | "dir" | "link" | "other" | "refused"; error?: string } | null;
  /** Makes one folder (never its parents; fails if it exists), then sets its owner and mode. */
  mkdir(path: string, mode: number, uid: number, gid: number): void;
  /** Creates a root-owned file (fails if it exists). */
  writeFile(path: string, text: string, mode: number): void;
  writeEnvFile(path: string, vars: Record<string, string>): void;
  /** Reads the variables file; refuses unless it is a regular file of mode 600. */
  readEnvFile(path: string): Record<string, string>;
  /** The user named in a job's root-owned owner file, or null when there is none. */
  readOwner(path: string): string | null;
  /** Removes one file if it is there. */
  removeFile(path: string): void;
  readStdin(): Promise<string>;
  /** The uid that called through sudo (SUDO_UID), or NaN. */
  callerUid(): number;
  now(): number;
  sleep(ms: number): Promise<void>;
  out(text: string): void;
  err(text: string): void;
}

export const EXIT = { ok: 0, usage: 2, notStopped: 3, refused: 10, leaseExpired: 124 } as const;

const MAX_ARGS = 64;
const MAX_LEASE_S = 86_400;

function refuse(code: string, message: string): never {
  throw new PrivError(code, message);
}

const unsafe = (s: { uid: number; mode: number } | null) => s === null || s.uid !== 0 || (s.mode & 0o022) !== 0;

/** The runtime is the one recorded at install, owned by root throughout; so is the Node that runs it (M3). */
export function checkTools(c: PrivConfig, d: PrivDeps): void {
  const problems = d.treeProblems(c.runtimeDir);
  if (problems.length > 0) refuse("runtime-not-root-owned", `the sandbox runtime is not root-owned throughout (${problems.length} problems, first ${problems[0]})`);
  if (d.treeHash(c.runtimeDir) !== c.runtimeTreeSha256) refuse("runtime-changed", "the sandbox runtime does not match its recorded hash");
  const cli = d.stat(c.runtimeCli);
  if (cli === null || cli.kind !== "file") refuse("runtime-missing", "the sandbox runtime's program is missing");
  const node = d.stat(c.node);
  if (node === null || node.kind !== "file" || unsafe(node)) refuse("node-not-root-owned", "the Node that runs jobs is not a root-owned file");
}

/**
 * sweepPrune lets the sweep skip folders macOS keeps even root out of, so one such folder no longer fails every stop.
 * It can never hide a file the sweep could otherwise see: an entry is pruned only while root's own listing of it is
 * refused by the system, so find could not have looked inside it anyway. Each entry is one of:
 * - present (protected): a folder; root's listing refused. Pruned.
 * - refused: root's lstat itself is refused with EPERM or EACCES (macOS, 18th December), and so is root's listing.
 *   Counted as present and protected, and pruned (Review, 13:20: safe for exact sweepPrune entries only).
 * - missing: nothing there, so nothing to hide (Review's patch i ruling, 18th December). Not a problem.
 * Anything else is a problem: a folder root can list (such as /private/tmp), a link or a file, a listing that fails
 * for another reason, any other lstat failure. At stop, checked after the kill on every pass, a problem means the
 * stop is not verified; a folder made at a missing entry's path is caught at the next pass.
 */
export async function pruneReport(c: PrivConfig, d: PrivDeps): Promise<{ lines: string[]; problems: string[]; refused: { path: string; error: string }[] }> {
  const lines: string[] = [];
  const problems: string[] = [];
  const refused: { path: string; error: string }[] = [];
  for (const p of c.sweepPrune) {
    const st = d.stat(p);
    if (st === null) { lines.push(`sweepPrune: ${p}: missing`); continue; }
    if (st.kind !== "dir" && st.kind !== "refused") { problems.push(`sweepPrune: ${p}: not a folder (${st.kind}${st.error ? `: ${st.error}` : ""})`); continue; }
    const ls = await d.run("/bin/ls", ["-1A", "--", p], 5000);
    if (ls.code === 0) { problems.push(`sweepPrune: ${p}: root can list it, so it must be swept, not pruned`); continue; }
    if (!/Operation not permitted|Permission denied/.test(ls.stderr)) { problems.push(`sweepPrune: ${p}: could not tell whether it is protected (${ls.stderr.trim() || `exit ${ls.code}`})`); continue; }
    const error = st.error ?? "EPERM";
    if (st.kind === "refused") refused.push({ path: p, error });
    lines.push(st.kind === "dir" ? `sweepPrune: ${p}: present (protected)` : `sweepPrune: ${p}: refused (${error}; counted as present and protected)`);
  }
  return { lines, problems, refused };
}

/**
 * Did the sweep's find finish cleanly? Exit 0; or exit 1 when every one of its error lines is exactly
 * `find: <entry>: <that refusal>` for a sweepPrune entry this same pass found refused (EPERM: "Operation not
 * permitted"; EACCES: "Permission denied"). BSD find reports an entry it cannot even lstat before -prune is looked
 * at, so -prune cannot quiet it; that entry is one root cannot see into either way. Any other error line, or no
 * error line, means the sweep failed.
 */
const REFUSAL_WORDS: Record<string, string> = { EPERM: "Operation not permitted", EACCES: "Permission denied" };

export function sweepFinished(run: PrivRun, refused: { path: string; error: string }[]): boolean {
  if (run.timedOut) return false;
  if (run.code === 0) return true;
  if (run.code !== 1) return false;
  const allowed = new Set(refused.filter((r) => REFUSAL_WORDS[r.error]).map((r) => `find: ${r.path}: ${REFUSAL_WORDS[r.error]}`));
  const errors = run.stderr.split("\n").filter((l) => l !== "");
  return errors.length > 0 && errors.every((l) => allowed.has(l));
}

export async function pruneProblems(c: PrivConfig, d: PrivDeps): Promise<string[]> {
  return (await pruneReport(c, d)).problems;
}


/**
 * find's words for the sweep: skip each pruned folder; then print what the job user owns outside its own job,
 * except the job user's own macOS folders themselves (Review, fault 3, F3.1): each passed over only as that exact
 * entry, and only while it is a folder (`! ( -type d ( -path … ) )`, never -prune), so everything inside is still swept.
 */
export function sweepArgs(c: PrivConfig, uid: number, jobDir: string, ownFolders: string[] = []): string[] {
  const prune = c.sweepPrune.length === 0 ? [] : [...anyPath(c.sweepPrune), "-prune", "-o"];
  const own = ownFolders.length === 0 ? [] : ["!", "(", "-type", "d", ...anyPath(ownFolders), ")"];
  return [...c.sweepRoots, "-xdev", ...prune, "-user", String(uid), ...own, "!", "-path", `${jobDir}/*`, "!", "-path", jobDir, "-print"];
}

const anyPath = (paths: string[]) => ["(", ...paths.flatMap((p, i) => [...(i ? ["-o"] : []), "-path", p]), ")"];

// macOS's per-user folder, as getconf gives it (under /var/folders, a link to /private/var/folders). No wildcards (F3.3).
const USER_BASE = /^\/private\/var\/folders\/[A-Za-z0-9_+-]{2}\/[A-Za-z0-9_+-]{8,64}$/;

/** The folders macOS makes for a user (F3.1): the base and its 0, T and C, and X where macOS has made it. */
export const ownPaths = (base: string) => [base, `${base}/0`, `${base}/T`, `${base}/C`, `${base}/X`];

/** X is made by macOS only on some systems: a missing X is not a problem. Present, it is checked like the rest. */
const MAY_BE_MISSING = new Set(["X"]);

/**
 * F3.2: before any is passed over, each of them must be a real folder (not a link), owned by that uid, with no
 * group or other write bit and no setuid or setgid bit (Review M-d1: macOS makes `0` 755), and the base's parent must
 * be root's. Returns the problems; any problem means the stop is not verified.
 */
export function checkOwnFolders(d: PrivDeps, uid: number, base: string, parentUid = 0): string[] {
  const problems: string[] = [];
  const parent = d.stat(base.slice(0, base.lastIndexOf("/")));
  if (parent === null || parent.kind !== "dir" || parent.uid !== parentUid) problems.push(`own folders: ${base}'s parent is not root's folder`);
  for (const p of ownPaths(base)) {
    const st = d.stat(p);
    if (st === null && MAY_BE_MISSING.has(p.slice(p.lastIndexOf("/") + 1))) continue;
    if (st === null) problems.push(`own folders: ${p}: missing`);
    else if (st.kind !== "dir") problems.push(`own folders: ${p}: not a folder (${st.kind})`);
    else if (st.uid !== uid) problems.push(`own folders: ${p}: not owned by the job user`);
    else if ((st.mode & 0o6022) !== 0) problems.push(`own folders: ${p}: mode ${(st.mode & 0o7777).toString(8)} lets others write, or has setuid or setgid`);
  }
  return problems;
}

/**
 * The job user's own macOS base folder, worked out from the uid (F3.2): agnti-priv starts getconf as that user itself
 * (no sudo, from /, no shell). Unless the answer is one folder of the exact expected shape, there is none, and the
 * stop is not verified. The own folders are checked (checkOwnFolders) after the kill, on every pass of stop's loop,
 * so a live job cannot swap one for a link between the check and the sweep.
 */
export async function ownBase(d: PrivDeps, uid: number, gid: number): Promise<{ base: string | null; problem: string | null }> {
  const r = await d.runAs(uid, gid, "/", "/usr/bin/getconf", ["DARWIN_USER_DIR"], 5000);
  const out = r.stdout.trim().replace(/\/+$/, "");
  let base = out.endsWith("/0") ? out.slice(0, -2) : "";
  if (base.startsWith("/var/")) base = `/private${base}`;
  if (r.code !== 0 || !USER_BASE.test(base)) return { base: null, problem: `own folders: not known (${r.stderr.trim() || out || `exit ${r.code}`})` };
  return { base, problem: null };
}

/** The own folders the sweep may pass over now, or the problems that make the stop not verified. */
export function ownFoldersNow(d: PrivDeps, uid: number, b: { base: string | null; problem: string | null }): { folders: string[]; problems: string[] } {
  if (b.base === null) return { folders: [], problems: [b.problem ?? "own folders: not known"] };
  const problems = checkOwnFolders(d, uid, b.base);
  return problems.length > 0 ? { folders: [], problems } : { folders: ownPaths(b.base), problems: [] };
}

/** The packet filter is on and the job users' anchor holds exactly the recorded rules (M5). */
export async function checkFirewall(c: PrivConfig, d: PrivDeps): Promise<void> {
  const info = await d.run("/sbin/pfctl", ["-s", "info"], 10_000);
  if (info.code !== 0 || !/^Status:\s+Enabled\b/m.test(info.stdout)) refuse("firewall-off", "the firewall is not enabled");
  const rules = await d.run("/sbin/pfctl", ["-a", c.firewallAnchor, "-s", "rules"], 10_000);
  if (rules.code !== 0 || !rulesMatch(rules.stdout, c.firewallRulesSha256)) refuse("firewall-rules-changed", `the rules in ${c.firewallAnchor} are not the recorded ones`);
}

async function idOf(d: PrivDeps, flag: "-u" | "-g", user: string): Promise<number> {
  const r = await d.run("/usr/bin/id", [flag, user], 5000);
  const n = Number(r.stdout.trim());
  if (r.code !== 0 || r.stdout.trim() === "" || !Number.isInteger(n)) refuse("job-user-missing", `job user ${user} does not exist`);
  if (flag === "-u") {
    if (n === 0) refuse("job-user-is-root", `job user ${user} is root`);
    // A second guard beside the helper's own (Review S2): never an administrator.
    const g = await d.run("/usr/bin/id", ["-Gn", user], 5000);
    if (g.code !== 0) refuse("job-user-missing", `job user ${user}: groups unreadable`);
    if (g.stdout.trim().split(/\s+/).some((x) => x === "admin" || x === "wheel")) refuse("job-user-is-admin", `job user ${user} is an administrator`);
  }
  return n;
}

function parseInput(text: string): { settings: unknown; env: Record<string, string> } {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { refuse("bad-input", "stdin is not JSON"); }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) refuse("bad-input", "stdin must be an object");
  const o = raw as Record<string, unknown>;
  for (const k of Object.keys(o)) if (k !== "settings" && k !== "env") refuse("bad-input", `unknown key ${k}`);
  const env = o.env ?? {};
  if (typeof env !== "object" || env === null || Array.isArray(env)) refuse("bad-input", "env must be an object");
  const vars: Record<string, string> = {};
  for (const [k, v] of Object.entries(env)) {
    if (typeof v !== "string") refuse("bad-env", `${k}: values must be strings`);
    vars[k] = v;
  }
  try { formatEnv(vars); } catch (e) { refuse("bad-env", (e as Error).message); }
  return { settings: o.settings, env: vars };
}

async function prepare(c: PrivConfig, d: PrivDeps, user: string, jobId: string): Promise<void> {
  checkUser(c, user);
  const p = jobPaths(c, jobId);
  checkTools(c, d);
  await checkFirewall(c, d);
  const root = d.stat(c.workRoot);
  if (root === null || root.kind !== "dir" || unsafe(root)) refuse("work-root-not-root-owned", "the work folder must be root-owned and not group- or other-writable");
  if (d.stat(p.dir) !== null) refuse("job-exists", `job ${jobId} already has a folder`);
  const caller = d.callerUid();
  if (!Number.isInteger(caller) || caller < 0) refuse("no-caller", "run through sudo");
  const input = parseInput(await d.readStdin());
  // With mint set up, a job's key comes from mint alone, never from the helper (J5).
  if (c.gateway && Object.hasOwn(input.env, "AGNTI_GATEWAY_KEY")) refuse("bad-env", "the gateway key comes from mint, not from prepare");
  const settings = checkSettings(c, p.dir, input.settings);
  const uid = await idOf(d, "-u", user);
  const gid = await idOf(d, "-g", user);

  d.mkdir(p.dir, 0o755, 0, 0);
  // Whose job this is, written first, so a job folder never exists without it (Review S1 and its follow-up).
  d.writeFile(`${p.dir}/owner`, `${user}\n`, 0o644);
  d.mkdir(p.evidence, 0o755, caller, 0);          // the helper writes the job's evidence here
  d.mkdir(p.home, 0o700, uid, gid);
  d.mkdir(`${p.home}/tmp`, 0o700, uid, gid);
  d.mkdir(p.work, 0o700, uid, gid);
  d.writeFile(p.settings, `${JSON.stringify(settings, null, 2)}\n`, 0o644);
  d.writeEnvFile(p.env, input.env);                // mode 600, root's; never on a command line (M2)
  d.out(`prepared ${jobId} for ${user}\n`);
}

async function run(c: PrivConfig, d: PrivDeps, user: string, jobId: string, leaseText: string, argv: string[]): Promise<number> {
  checkUser(c, user);
  const p = jobPaths(c, jobId);
  if (!/^\d{1,5}$/.test(leaseText) || Number(leaseText) < 1 || Number(leaseText) > MAX_LEASE_S) refuse("bad-lease", `lease must be 1 to ${MAX_LEASE_S} seconds`);
  if (argv.length === 0 || argv.length > MAX_ARGS) refuse("bad-command", `a command of 1 to ${MAX_ARGS} words`);
  if (argv.some((a) => a.includes("\0"))) refuse("bad-command", "NUL in the command");
  if (!argv[0].startsWith("/")) refuse("bad-command", "the program must be an absolute path");
  checkTools(c, d);
  await checkFirewall(c, d);
  const dir = d.stat(p.dir);
  const settings = d.stat(p.settings);
  if (dir === null || dir.kind !== "dir" || unsafe(dir) || settings === null || settings.kind !== "file" || unsafe(settings)) {
    refuse("not-prepared", `job ${jobId} was not prepared by agnti-priv`);
  }
  const uid = await idOf(d, "-u", user);
  const gid = await idOf(d, "-g", user);
  const home = d.stat(p.home);
  if (home === null || home.kind !== "dir" || home.uid !== uid) refuse("not-prepared", `job ${jobId} was not prepared for ${user}`);
  if (d.readOwner(`${p.dir}/owner`) !== user) refuse("not-prepared", `job ${jobId} was not prepared for ${user}`);
  let vars: Record<string, string>;
  try { vars = d.readEnvFile(p.env); } catch (e) { refuse("not-prepared", `the job's variables: ${(e as Error).message}`); }
  d.removeFile(p.env);                             // read once, then gone: the key lives only in the job's memory
  // The job's temp folder is its own home/tmp, made by prepare. The sandbox runtime ignores TMPDIR and sets its
  // own from runtimeTempVars' names, so those are set too, last, where a job's variables cannot replace them.
  const tmp = `${p.home}/tmp`;
  const env = { ...vars, PATH: "/usr/bin:/bin", HOME: p.home, TMPDIR: tmp, ...runtimeTempVars(tmp) };
  const work = d.stat(p.work);
  if (work === null || work.kind !== "dir" || work.uid !== uid) refuse("not-prepared", `job ${jobId} has no work folder for ${user}`);
  // The job starts in its own work/, never in the caller's folder, which the job user cannot enter (P3 prove, 16:21).
  const r = await d.spawnAs(uid, gid, p.work, c.node, [c.runtimeCli, "--settings", p.settings, "-c", wrappedCommand(argv)], env, Number(leaseText) * 1000);
  if (r.timedOut) {
    // The lease ends the whole job, not only its first process (P3 tests on the workshop machine, 18th December):
    // the timer kills the sandbox runtime's Node, but the job's own processes outlive it, keep running past the
    // lease and hold the caller's output open. One job per job user, so every process of that user is this job's.
    const left = await endJobUser(d, uid);
    d.err(left ? `lease expired; the job user still has processes: ${left}\n` : "lease expired\n");
    return EXIT.leaseExpired;
  }
  return r.code ?? 1;
}

/** Kills every process of the job user and ends its launchd jobs, as stop does first. Returns what is left, if any. */
export async function endJobUser(d: PrivDeps, uid: number): Promise<string> {
  for (let i = 0; i < 20; i++) {
    await d.run("/usr/bin/pkill", ["-KILL", "-U", String(uid)], 5000);
    await d.run("/bin/launchctl", ["bootout", `user/${uid}`], 5000);
    const procs = await d.run("/usr/bin/pgrep", ["-U", String(uid), "-l"], 5000);
    if (procs.code === 1 && procs.stdout.trim() === "") return "";
    if (i === 19) return procs.stdout.trim().split("\n").slice(0, 3).join("; ") || procs.stderr.trim() || "check failed";
    await d.sleep(100);
  }
  return "check failed";
}

/** J5: the job's key, minted as root under root's caps, written only into the job's variables file. Prints "minted". */
async function mint(c: PrivConfig, d: PrivDeps, user: string, jobId: string): Promise<void> {
  checkUser(c, user);
  const p = jobPaths(c, jobId);
  const g = c.gateway;
  if (!g) refuse("no-gateway", "mint is not set up: this machine's config has no gateway");
  const dir = d.stat(p.dir);
  const settings = d.stat(p.settings);
  if (dir === null || dir.kind !== "dir" || unsafe(dir) || settings === null || settings.kind !== "file" || unsafe(settings)) {
    refuse("not-prepared", `job ${jobId} was not prepared by agnti-priv`);
  }
  if (d.readOwner(`${p.dir}/owner`) !== user) refuse("not-prepared", `job ${jobId} was not prepared for ${user}`);
  if (d.stat(p.keyId) !== null) refuse("already-minted", `job ${jobId} already has a key`);
  if (d.stat(p.env) === null) refuse("not-prepared", `job ${jobId} has already run: mint comes before run`);
  let vars: Record<string, string>;
  try { vars = d.readEnvFile(p.env); } catch (e) { refuse("not-prepared", `the job's variables: ${(e as Error).message}`); }
  if (Object.hasOwn(vars, "AGNTI_GATEWAY_KEY")) refuse("already-minted", `job ${jobId} already has a key`);
  const input = parseMintInput(await d.readStdin(), g);
  const key = await mintKey(g, d, jobId, input);
  try {
    // The id first, so a stop always finds the key to close, whatever happens next.
    d.writeFile(p.keyId, `${key.id}\n`, 0o600);
    d.removeFile(p.env);
    d.writeEnvFile(p.env, { ...vars, AGNTI_GATEWAY_KEY: key.token });
  } catch (e) {
    try { await closeKey(g, d, key.id); } catch { /* the stop tries again: the id file is written first */ }
    refuse("mint-failed", `the key could not be put in the job's variables: ${(e as Error).message}`);
  }
  d.out("minted\n");
}

export interface StopReport {
  verified: boolean;
  tookMs: number;
  points: { processes: boolean; sockets: boolean; filesOutside: boolean; homeDeleted: boolean };
  left: string[];
  /** The job's gateway key, when mint made one: closed before the four checks, and what it spent (J5). */
  key?: { closed: true } & KeyUse | { closed: false; why: string };
}

/** Closes the job's key, if it has one. A key that cannot be closed makes the stop not verified. */
async function closeJobKey(c: PrivConfig, d: PrivDeps, keyIdPath: string): Promise<StopReport["key"]> {
  if (d.stat(keyIdPath) === null) return undefined;
  // The id is not secret, but it is root's own file: read it as root's (readOwner refuses anything else).
  const id = (d.readOwner(keyIdPath) ?? "").trim();
  if (!c.gateway) return { closed: false, why: "the job has a key but this machine's config has no gateway" };
  try {
    const use = await closeKey(c.gateway, d, id);
    d.removeFile(keyIdPath);
    return { closed: true, ...use };
  } catch (e) {
    return { closed: false, why: (e as Error).message };
  }
}

/** R4: no process, no socket, no file outside the job folder, home deleted; within stopWithinMs. */
async function stop(c: PrivConfig, d: PrivDeps, user: string, jobId: string): Promise<StopReport> {
  checkUser(c, user);
  const p = jobPaths(c, jobId);
  const uid = await idOf(d, "-u", user);
  const home = d.stat(p.home);
  if (home !== null && home.uid !== uid) refuse("not-this-users-job", `job ${jobId} belongs to another job user`);
  // stop acts only on a job agnti-priv prepared, for that user: never on a made-up id (Review, 10:10).
  const owner = d.readOwner(`${p.dir}/owner`);
  if (owner === null) {
    if (d.stat(p.dir) === null) refuse("nothing-prepared", `job ${jobId} has no folder: nothing was made, so there is nothing to stop`);
    refuse("no-owner-note", `job ${jobId} has a folder but no owner note`);
  }
  if (owner !== user) refuse("not-this-users-job", `job ${jobId} belongs to another job user`);
  const r = (cmd: string, args: string[]) => d.run(cmd, args, 5000);
  const started = d.now();
  // J5: the job's key is closed first, so nothing more can be spent while the rest is stopped.
  const key = await closeJobKey(c, d, p.keyId);

  const base = await ownBase(d, uid, await idOf(d, "-g", user)); // before the kill: one short process as the job user
  await r("/usr/bin/pkill", ["-KILL", "-U", String(uid)]);
  await r("/bin/launchctl", ["bootout", `user/${uid}`]);
  // home/ and work/ are both the job user's; both go, or the next job of this user finds them (P3 prove, 16:18).
  // rm -rf does not follow links. Nothing reads a job's work/ after it; a result to keep is a separate step.
  await r("/bin/rm", ["-rf", "--", p.home]);
  await r("/bin/rm", ["-rf", "--", p.work]);
  d.removeFile(p.env);

  for (;;) {
    const left: string[] = [];
    const procs = await r("/usr/bin/pgrep", ["-U", String(uid), "-l"]);
    // pgrep: exit 1 means none found; anything else is a broken check, not a clean one.
    const noProcs = procs.code === 1 && procs.stdout.trim() === "";
    if (!noProcs) left.push(`process: ${procs.stdout.trim() || procs.stderr.trim() || "check failed"}`);

    const socks = await r("/usr/sbin/lsof", ["-nP", "-a", "-u", String(uid), "-i"]);
    const noSocks = socks.code === 1 && socks.stdout.trim() === "";
    if (!noSocks) left.push(`socket: ${socks.stdout.split("\n").slice(1, 3).join("; ") || socks.stderr.trim() || "check failed"}`);

    const own = ownFoldersNow(d, uid, base);      // checked after the kill, every pass (F3.2)
    const prune = await pruneReport(c, d);        // likewise (Review M-d2)
    const pruneLeft = prune.problems;
    const sweep = await r("/usr/bin/find", sweepArgs(c, uid, p.dir, own.folders));
    // A folder can sit in two sweep roots, so find may print it twice: count each once (Review S-d2).
    const files = [...new Set(sweep.stdout.split("\n").filter(Boolean))];
    const noFiles = sweepFinished(sweep, prune.refused) && files.length === 0 && pruneLeft.length === 0 && own.problems.length === 0;
    // F3.6: how many were left, not only the first few.
    if (files.length > 0) left.push(`file: ${files.length} (first ${Math.min(3, files.length)}: ${files.slice(0, 3).join(", ")})`);
    for (const problem of [...pruneLeft, ...own.problems]) left.push(`file: ${problem}`);
    if (!noFiles && files.length === 0 && pruneLeft.length === 0 && own.problems.length === 0) left.push(`file: ${sweep.stderr.trim() || "check failed"}`);

    const home = await r("/bin/test", ["-e", p.home]);
    const work = await r("/bin/test", ["-e", p.work]);
    const homeGone = home.code === 1 && work.code === 1;
    if (home.code !== 1) left.push("home: still there");
    if (work.code !== 1) left.push("work: still there");

    const points = { processes: noProcs, sockets: noSocks, filesOutside: noFiles, homeDeleted: homeGone };
    const keyOk = key === undefined || key.closed;
    if (!keyOk) left.push(`gateway key: not closed: ${key.why}`);
    const verified = noProcs && noSocks && noFiles && homeGone && keyOk;
    const took = d.now() - started;
    if (verified || took >= c.stopWithinMs || (!keyOk && noProcs && noSocks && noFiles && homeGone)) {
      return { verified, tookMs: took, points, left, ...(key ? { key } : {}) };
    }
    if (!noProcs) await r("/usr/bin/pkill", ["-KILL", "-U", String(uid)]);
    if (!homeGone) { await r("/bin/rm", ["-rf", "--", p.home]); await r("/bin/rm", ["-rf", "--", p.work]); }
    await d.sleep(250);
  }
}

const USAGE = "usage: agnti-priv check | firewall-check | prepare <user> <job id> | mint <user> <job id> | run <user> <job id> <lease seconds> -- <program> [args] | stop <user> <job id>\n";

/** The whole program, given its checked config. Returns the exit code. */
export async function privMain(argv: string[], c: PrivConfig, d: PrivDeps): Promise<number> {
  const [verb, ...rest] = argv;
  try {
    switch (verb) {
      case "check":
        if (rest.length !== 0) break;
        checkTools(c, d);
        await checkFirewall(c, d);
        {
          const prune = await pruneReport(c, d);
          if (prune.problems.length > 0) refuse("bad-prune", prune.problems.join("; "));
          if (c.gateway) await checkGateway(c.gateway, d);
          // Each pruned entry and what it is now, so a list full of missing entries can be seen; "ok" stays last.
          for (const line of prune.lines) d.out(`${line}\n`);
        }
        d.out("ok\n");
        return EXIT.ok;
      case "firewall-check":
        if (rest.length !== 0) break;
        await checkFirewall(c, d);
        d.out("ok\n");
        return EXIT.ok;
      case "prepare":
        if (rest.length !== 2) break;
        await prepare(c, d, rest[0], rest[1]);
        return EXIT.ok;
      case "mint":
        if (rest.length !== 2) break;
        await mint(c, d, rest[0], rest[1]);
        return EXIT.ok;
      case "run": {
        if (rest.length < 5 || rest[3] !== "--") break;
        return await run(c, d, rest[0], rest[1], rest[2], rest.slice(4));
      }
      case "stop": {
        if (rest.length !== 2) break;
        const report = await stop(c, d, rest[0], rest[1]);
        d.out(`${JSON.stringify(report)}\n`);
        return report.verified ? EXIT.ok : EXIT.notStopped;
      }
    }
  } catch (e) {
    if (e instanceof PrivError) { d.err(`refused ${e.code}: ${e.message}\n`); return EXIT.refused; }
    d.err(`refused failed: ${(e as Error).message}\n`);
    return EXIT.refused;
  }
  d.err(USAGE);
  return EXIT.usage;
}
