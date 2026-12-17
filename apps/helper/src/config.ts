// The helper's settings. Real users, ports, paths and hashes live in the private instance repository;
// this file only says their shape and checks them.

export interface HelperConfig {
  /** How the helper reaches agnti-priv, the only program it may run as root, e.g. ["/usr/bin/sudo", "-n", "/usr/local/sbin/agnti-priv"].
   * The owner installs one sudo rule naming that program and nothing else (Review M1). */
  privileged: string[];
  /** The pool of job users: one job per user at a time (R4). */
  jobUsers: string[];
  /** Where job folders are made: <workRoot>/<jobId>. */
  workRoot: string;
  /** Folders every job is denied (homes, other workshops, volumes, shared temp). */
  deny: string[];
  /** Folders swept for files a job user left behind (R4.3). */
  sweepRoots: string[];
  node: string;
  sandboxRuntime: {
    /** The folder the pinned sandbox runtime was installed into (see packages/isolation). */
    dir: string;
    /** sha256 of its dist/cli.js, recorded when the owner installed it. */
    cliSha256: string;
  };
  firewall: {
    /** The packet filter anchor holding the job users' rules. */
    anchor: string;
  };
  doors: { gatewayPort: number; searchPort: number };
  /** How long a stop may take before it counts as failed (R4: 10 s). */
  stopWithinMs: number;
}

export function checkConfig(c: HelperConfig): string[] {
  const problems: string[] = [];
  const abs = (p: string) => p.startsWith("/") && !p.split("/").includes("..");
  if (c.privileged.length === 0 || !/(^|\/)agnti-priv$/.test(c.privileged[c.privileged.length - 1])) {
    problems.push("privileged: must end with the agnti-priv program");
  }
  if (c.jobUsers.length === 0) problems.push("jobUsers: none");
  for (const u of c.jobUsers) if (!/^[a-z_][a-z0-9_-]{0,31}$/.test(u)) problems.push(`jobUsers: bad name ${JSON.stringify(u)}`);
  if (new Set(c.jobUsers).size !== c.jobUsers.length) problems.push("jobUsers: repeated");
  for (const [k, p] of [["workRoot", c.workRoot], ["node", c.node], ["sandboxRuntime.dir", c.sandboxRuntime.dir]] as const) {
    if (!abs(p)) problems.push(`${k}: not an absolute path`);
  }
  for (const p of [...c.deny, ...c.sweepRoots]) if (!abs(p)) problems.push(`not an absolute path: ${p}`);
  if (c.deny.length === 0) problems.push("deny: none");
  if (c.sweepRoots.length === 0) problems.push("sweepRoots: none");
  if (!/^[0-9a-f]{64}$/.test(c.sandboxRuntime.cliSha256)) problems.push("sandboxRuntime.cliSha256: not a sha256");
  if (!/^[A-Za-z0-9_/.-]+$/.test(c.firewall.anchor)) problems.push("firewall.anchor: bad name");
  if (c.stopWithinMs <= 0 || c.stopWithinMs > 10_000) problems.push("stopWithinMs: must be 1 to 10000");
  return problems;
}
