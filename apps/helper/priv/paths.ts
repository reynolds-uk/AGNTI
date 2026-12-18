// The privileged helper's own config, job users and paths.
// This file is self-contained: Node's own modules only, no imports from other AGNTI files.

export interface PrivConfig {
  workRoot: string;            // absolute, e.g. /opt/agnti-jobs
  jobUsers: string[];          // the only users agnti-priv will act for
  runtimeDir: string;          // root-owned install of the sandbox runtime
  runtimeCli: string;          // its program, inside runtimeDir
  runtimeTreeSha256: string;   // recorded at install (see L4-04)
  node: string;                // root-owned Node binary
  firewallAnchor: string;
  firewallRulesSha256: string; // recorded at install (see L4-05)
  doors: { gatewayPort: number; searchPort: number }; // the only two loopback ports a job may reach
  deny: string[];              // folders every job is denied; each must be in a job's denyRead
  readOnly: string[];          // root-owned folders a job may also read (engine installs)
  sweepRoots: string[];        // folders swept for files a job user left behind (R4.3)
  sweepPrune: string[];        // folders inside sweepRoots that macOS keeps even root out of; find skips them (see core.ts, pruneProblems)
  stopWithinMs: number;        // how long a stop may take before it fails (R4: at most 10 s)
  /** The gateway's admin door, for mint and for closing keys in stop (Review's J5, option A). Optional: without it, mint is refused. */
  gateway?: GatewayConfig;
}

/** Root's caps on every key agnti-priv mints. The token file is root's own (mode 600); the helper never reads it. */
export interface GatewayConfig {
  adminUrl: string;            // http://127.0.0.1:<port>, never one of a job's doors
  adminTokenPath: string;      // root-owned, mode 600
  mintModels: string[];        // the only models a key may be for
  maxKeyPence: number;         // the most one key may spend
  maxKeySeconds: number;       // the longest one key may live
  maxTokensPerRequest: number; // set on every key
}

export class PrivError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
    this.name = "PrivError";
  }
}

const KEY_NAMES = [
  "workRoot",
  "jobUsers",
  "runtimeDir",
  "runtimeCli",
  "runtimeTreeSha256",
  "node",
  "firewallAnchor",
  "firewallRulesSha256",
  "doors",
  "deny",
  "readOnly",
  "sweepRoots",
  "sweepPrune",
  "stopWithinMs",
] as const;

const OPTIONAL_KEYS = ["gateway"] as const;
const MODEL = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,79}$/;

function wholeNumber(name: string, value: unknown, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) bad(`${name}: a whole number from ${min} to ${max}`);
  return value;
}

function checkGateway(value: unknown, doors: { gatewayPort: number; searchPort: number }): GatewayConfig {
  if (typeof value !== "object" || value === null || Array.isArray(value)) bad("gateway: must be an object");
  const g = value as Record<string, unknown>;
  const keys = ["adminUrl", "adminTokenPath", "mintModels", "maxKeyPence", "maxKeySeconds", "maxTokensPerRequest"];
  for (const k of Object.keys(g)) if (!keys.includes(k)) bad(`gateway: unknown key: ${k}`);
  for (const k of keys) if (!Object.hasOwn(g, k)) bad(`gateway: missing key: ${k}`);
  const m = typeof g.adminUrl === "string" ? /^http:\/\/127\.0\.0\.1:(\d{1,5})$/.exec(g.adminUrl) : null;
  if (!m) bad("gateway.adminUrl: must be http://127.0.0.1:<port>");
  const port = checkPort("gateway.adminUrl", Number(m[1]));
  if (port === doors.gatewayPort || port === doors.searchPort) bad("gateway.adminUrl: must not be one of a job's doors");
  const adminTokenPath = checkPath("gateway.adminTokenPath", g.adminTokenPath);
  if (!Array.isArray(g.mintModels) || g.mintModels.length < 1 || g.mintModels.length > 10) bad("gateway.mintModels: 1 to 10 names");
  const mintModels: string[] = [];
  for (const name of g.mintModels) {
    if (typeof name !== "string" || !MODEL.test(name)) bad("gateway.mintModels: bad name");
    if (mintModels.includes(name)) bad("gateway.mintModels: repeated name");
    mintModels.push(name);
  }
  return {
    adminUrl: g.adminUrl as string,
    adminTokenPath,
    mintModels,
    maxKeyPence: wholeNumber("gateway.maxKeyPence", g.maxKeyPence, 0, 100_000),
    maxKeySeconds: wholeNumber("gateway.maxKeySeconds", g.maxKeySeconds, 60, 86_400),
    maxTokensPerRequest: wholeNumber("gateway.maxTokensPerRequest", g.maxTokensPerRequest, 1, 32_768),
  };
}

const USER_NAME = /^[a-z_][a-z0-9_-]{0,31}$/;
const SHA256 = /^[0-9a-f]{64}$/;
const JOB_ID = /^[a-z0-9][a-z0-9-]{2,63}$/;
const ANCHOR = /^[A-Za-z0-9_/.-]+$/;

function bad(message: string): never {
  throw new PrivError("bad-config", message);
}

function checkPath(name: string, value: unknown): string {
  if (typeof value !== "string") bad(`${name}: must be a string`);
  if (!value.startsWith("/")) bad(`${name}: not an absolute path`);
  if (value.split("/").includes("..")) bad(`${name}: must not contain ..`);
  return value;
}

function checkPathList(name: string, value: unknown, min: number): string[] {
  if (!Array.isArray(value)) bad(`${name}: must be a list`);
  if (value.length < min) bad(`${name}: needs at least ${min}`);
  const out: string[] = [];
  for (const v of value) {
    const p = checkPath(name, v);
    if (p === "/") bad(`${name}: / is too wide`);
    out.push(p.replace(/\/+$/, ""));
  }
  return out;
}

// Characters find's -path would read as a pattern, and any control character, are refused rather than escaped.
const PRUNE_UNSAFE = /[*?[\]\\]|[\u0000-\u001f\u007f]/;

const inside = (p: string, root: string) => p.startsWith(`${root}/`);

/**
 * sweepPrune is narrow by design (Review, 17th December, section 4): each entry names one folder,
 * strictly inside a sweep root, never a sweep root itself, never holding one, and nowhere near the jobs folder.
 * Whether root really cannot list it is checked on the machine, at check and at every stop (core.ts).
 */
function checkPrune(value: unknown, sweepRoots: string[], workRoot: string): string[] {
  const list = checkPathList("sweepPrune", value, 0);
  const seen = new Set<string>();
  for (const p of list) {
    if (PRUNE_UNSAFE.test(p)) bad(`sweepPrune: ${p}: pattern or control characters are not allowed`);
    if (seen.has(p)) bad(`sweepPrune: ${p}: repeated`);
    seen.add(p);
    if (!sweepRoots.some((root) => inside(p, root))) bad(`sweepPrune: ${p}: must be inside one of sweepRoots`);
    if (sweepRoots.some((root) => root === p || inside(root, p))) bad(`sweepPrune: ${p}: must not be or hold a sweep root`);
    if (p === workRoot || inside(p, workRoot) || inside(workRoot, p)) bad(`sweepPrune: ${p}: must not be, hold or sit in the jobs folder`);
  }
  return list;
}

function checkPort(name: string, value: unknown): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > 65535) bad(`${name}: not a port`);
  return value;
}

function checkHash(name: string, value: unknown): string {
  if (typeof value !== "string" || !SHA256.test(value)) bad(`${name}: not a sha256`);
  return value;
}

/** Parses and checks the config text. Throws PrivError("bad-config", …) on any problem. */
export function parseConfig(text: string): PrivConfig {
  if (typeof text !== "string") bad("config text must be a string");
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    bad("config is not valid JSON");
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) bad("config must be an object");
  const obj = raw as Record<string, unknown>;

  const known = new Set<string>([...KEY_NAMES, ...OPTIONAL_KEYS]);
  for (const key of Object.keys(obj)) {
    if (!known.has(key)) bad(`unknown key: ${key}`);
  }
  for (const key of KEY_NAMES) {
    if (!Object.hasOwn(obj, key)) bad(`missing key: ${key}`);
  }

  const workRoot = checkPath("workRoot", obj.workRoot);
  const runtimeDir = checkPath("runtimeDir", obj.runtimeDir);
  const runtimeCli = checkPath("runtimeCli", obj.runtimeCli);
  if (!runtimeCli.startsWith(`${runtimeDir}/`)) bad("runtimeCli: must be inside runtimeDir");
  const node = checkPath("node", obj.node);

  if (!Array.isArray(obj.jobUsers)) bad("jobUsers: must be a list");
  if (obj.jobUsers.length === 0) bad("jobUsers: none");
  const jobUsers: string[] = [];
  for (const user of obj.jobUsers) {
    if (typeof user !== "string" || !USER_NAME.test(user)) bad("jobUsers: bad name");
    if (user === "root") bad("jobUsers: root is not a job user");
    if (jobUsers.includes(user)) bad("jobUsers: repeated name");
    jobUsers.push(user);
  }

  const runtimeTreeSha256 = checkHash("runtimeTreeSha256", obj.runtimeTreeSha256);
  const firewallRulesSha256 = checkHash("firewallRulesSha256", obj.firewallRulesSha256);

  if (typeof obj.firewallAnchor !== "string" || !ANCHOR.test(obj.firewallAnchor)) bad("firewallAnchor: bad name");

  const d = obj.doors as Record<string, unknown> | null;
  if (typeof d !== "object" || d === null || Array.isArray(d)) bad("doors: must be an object");
  for (const k of Object.keys(d)) if (k !== "gatewayPort" && k !== "searchPort") bad(`doors: unknown key: ${k}`);
  const doors = { gatewayPort: checkPort("doors.gatewayPort", d.gatewayPort), searchPort: checkPort("doors.searchPort", d.searchPort) };
  if (doors.gatewayPort === doors.searchPort) bad("doors: the two ports must differ");
  const deny = checkPathList("deny", obj.deny, 1);
  const readOnly = checkPathList("readOnly", obj.readOnly, 0);
  const sweepRoots = checkPathList("sweepRoots", obj.sweepRoots, 1);
  const sweepPrune = checkPrune(obj.sweepPrune, sweepRoots, workRoot);
  const stop = obj.stopWithinMs;
  if (typeof stop !== "number" || !Number.isInteger(stop) || stop < 1 || stop > 10_000) bad("stopWithinMs: must be 1 to 10000");

  return {
    workRoot,
    jobUsers,
    runtimeDir,
    runtimeCli,
    runtimeTreeSha256,
    node,
    firewallAnchor: obj.firewallAnchor,
    firewallRulesSha256,
    doors,
    deny,
    readOnly,
    sweepRoots,
    sweepPrune,
    stopWithinMs: stop,
    ...(Object.hasOwn(obj, "gateway") ? { gateway: checkGateway(obj.gateway, doors) } : {}),
  };
}

/** The user must be in config.jobUsers. Throws PrivError("not-a-job-user", …). */
export function checkUser(c: PrivConfig, user: string): string {
  if (user === "root") throw new PrivError("not-a-job-user", "root is not a job user");
  if (typeof user !== "string" || !c.jobUsers.includes(user)) {
    throw new PrivError("not-a-job-user", "user is not a job user");
  }
  return user;
}

/** ^[a-z0-9][a-z0-9-]{2,63}$ or PrivError("bad-job-id", …). */
export function checkJobId(id: string): string {
  if (typeof id !== "string" || !JOB_ID.test(id)) {
    throw new PrivError("bad-job-id", "bad job id");
  }
  return id;
}

/** Every path agnti-priv may touch for a job, built here and nowhere else. */
export function jobPaths(c: PrivConfig, jobId: string): {
  dir: string;
  home: string;
  work: string;
  evidence: string;
  settings: string;
  env: string;
  keyId: string;
} {
  const id = checkJobId(jobId);
  const dir = `${c.workRoot}/${id}`;
  return {
    dir,
    home: `${dir}/home`,
    work: `${dir}/work`,
    evidence: `${dir}/evidence`,
    settings: `${dir}/sandbox.json`,
    env: `${dir}/job.env`,
    keyId: `${dir}/gateway-key-id`,
  };
}
