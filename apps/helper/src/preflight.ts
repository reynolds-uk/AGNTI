// R1.2 and R1.4: the helper refuses a job unless the sandbox runtime, the job user and the firewall are all in place.
import { SANDBOX_RUNTIME_VERSION, SANDBOX_RUNTIME_PACKAGE, SANDBOX_RUNTIME_CLI } from "../../../packages/isolation/src/index.ts";
import type { HelperConfig } from "./config.ts";
import type { System } from "./system.ts";

export type RefusalCode =
  | "sandbox-runtime-missing" | "sandbox-runtime-wrong-version" | "sandbox-runtime-changed"
  | "job-user-missing" | "job-user-is-admin" | "job-user-is-root"
  | "firewall-off" | "firewall-rules-missing"
  | "no-free-job-user" | "bad-manifest" | "bad-config";

export class Refusal extends Error {
  code: RefusalCode;
  constructor(code: RefusalCode, message: string) {
    super(message);
    this.code = code;
  }
}

const sudo = (c: HelperConfig, cmd: string, args: string[]) => [c.privileged[0], [...c.privileged.slice(1), cmd, ...args]] as const;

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

/** The packet filter is on, and the job users' anchor holds rules (R1.4). */
export async function checkFirewall(c: HelperConfig, sys: System): Promise<void> {
  const info = await sys.run(...sudo(c, "/sbin/pfctl", ["-s", "info"]));
  if (info.code !== 0 || !/^Status:\s+Enabled\b/m.test(info.stdout)) throw new Refusal("firewall-off", "the firewall is not enabled");
  const rules = await sys.run(...sudo(c, "/sbin/pfctl", ["-a", c.firewall.anchor, "-s", "rules"]));
  const count = rules.stdout.split("\n").filter((l) => /^(block|pass)\b/.test(l.trim())).length;
  if (rules.code !== 0 || count === 0) throw new Refusal("firewall-rules-missing", `the firewall anchor ${c.firewall.anchor} holds no rules`);
}
