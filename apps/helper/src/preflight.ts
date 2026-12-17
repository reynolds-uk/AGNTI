// R1.2 and R1.4: the helper refuses a job unless the sandbox runtime, the job user and the firewall are all in place.
import { SANDBOX_RUNTIME_VERSION, SANDBOX_RUNTIME_PACKAGE, SANDBOX_RUNTIME_CLI } from "../../../packages/isolation/src/index.ts";
import type { HelperConfig } from "./config.ts";
import type { System } from "./system.ts";

export type RefusalCode =
  | "sandbox-runtime-missing" | "sandbox-runtime-wrong-version" | "sandbox-runtime-changed"
  | "job-user-missing" | "job-user-is-admin" | "job-user-is-root"
  | "firewall-off" | "firewall-rules-changed" | "privileged-refused"
  | "no-free-job-user" | "bad-manifest" | "bad-config";

export class Refusal extends Error {
  code: RefusalCode;
  constructor(code: RefusalCode, message: string) {
    super(message);
    this.code = code;
  }
}

/** One call to agnti-priv: the helper's only way to act as root. */
export const priv = (c: HelperConfig, verb: string, args: string[]) => [c.privileged[0], [...c.privileged.slice(1), verb, ...args]] as const;

/** agnti-priv answers "refused <code>: <words>" on its error output. */
export function refusalOf(stderr: string): { code: string; words: string } | null {
  const m = /^refused (\S+): (.*)$/m.exec(stderr);
  return m ? { code: m[1], words: m[2] } : null;
}

export function checkSandboxRuntime(c: HelperConfig, sys: System): void {
  const pkg = sys.readText(`${c.sandboxRuntime.dir}/${SANDBOX_RUNTIME_PACKAGE}/package.json`);
  if (pkg === null) throw new Refusal("sandbox-runtime-missing", "the sandbox runtime is not installed");
  let version = "";
  try { version = String(JSON.parse(pkg).version); } catch { /* unreadable counts as wrong */ }
  if (version !== SANDBOX_RUNTIME_VERSION) {
    throw new Refusal("sandbox-runtime-wrong-version", `the sandbox runtime is ${version || "unreadable"}, not ${SANDBOX_RUNTIME_VERSION}`);
  }
  const hash = sys.sha256(`${c.sandboxRuntime.dir}/${SANDBOX_RUNTIME_CLI}`);
  if (hash === null) throw new Refusal("sandbox-runtime-missing", "the sandbox runtime's program is missing");
  if (hash !== c.sandboxRuntime.cliSha256) throw new Refusal("sandbox-runtime-changed", "the sandbox runtime's program does not match its recorded hash");
}

/** The job user exists, is not root and is not an administrator. Returns its uid. */
export async function checkJobUser(c: HelperConfig, sys: System, user: string): Promise<number> {
  const id = await sys.run("/usr/bin/id", ["-u", user]);
  const uid = Number(id.stdout.trim());
  if (id.code !== 0 || !Number.isInteger(uid) || id.stdout.trim() === "") throw new Refusal("job-user-missing", `job user ${user} does not exist`);
  if (uid === 0) throw new Refusal("job-user-is-root", `job user ${user} is root`);
  const groups = await sys.run("/usr/bin/id", ["-Gn", user]);
  if (groups.code !== 0) throw new Refusal("job-user-missing", `job user ${user}: groups unreadable`);
  if (groups.stdout.trim().split(/\s+/).some((g) => g === "admin" || g === "wheel")) {
    throw new Refusal("job-user-is-admin", `job user ${user} is an administrator`);
  }
  return uid;
}

/** The packet filter is on, and the job users' anchor holds exactly the rules recorded at install (M5).
 * agnti-priv does the check as root, against its own root-owned config. */
export async function checkFirewall(c: HelperConfig, sys: System): Promise<void> {
  const r = await sys.run(...priv(c, "firewall-check", []), { timeoutMs: 15_000 });
  if (r.code === 0) return;
  const why = refusalOf(r.stderr);
  if (why?.code === "firewall-off") throw new Refusal("firewall-off", "the firewall is not enabled");
  if (why?.code === "firewall-rules-changed") throw new Refusal("firewall-rules-changed", why.words);
  throw new Refusal("privileged-refused", `agnti-priv firewall-check: ${why ? `${why.code}: ${why.words}` : r.stderr.trim() || "no answer"}`);
}
