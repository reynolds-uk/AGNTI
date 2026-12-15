// Runs one job: checks, a leased job user, the sandbox runtime around it, a lease, then a verified stop.
import { buildSettings, settingsFile, wrappedCommand, jobEnvironment, maskCredentials, SANDBOX_RUNTIME_CLI } from "../../../packages/isolation/src/index.ts";
import { checkManifest } from "../../../packages/shared/src/manifest.ts";
import type { HelperConfig } from "./config.ts";
import { checkConfig } from "./config.ts";
import type { System } from "./system.ts";
import { Refusal, checkFirewall, checkJobUser, checkSandboxRuntime } from "./preflight.ts";
import type { UserPool } from "./pool.ts";
import { verifiedStop } from "./stop.ts";
import type { StopReport } from "./stop.ts";

export interface JobRequest {
  manifest: unknown;
  /** The engine's program and arguments, run inside the sandbox as the job user. */
  argv: string[];
  /** Folders the engine needs to read (its own install). */
  readOnly?: string[];
  /** The job's gateway key, minted by the helper (P4). Passed in the job's environment; never written down. */
  gatewayKey?: string;
  /** Extra variables for the job. Names must be upper case; they can never replace HOME, PATH, TMPDIR or a proxy variable. */
  env?: Record<string, string>;
}

const RESERVED = /^(HOME|PATH|TMPDIR|.*PROXY.*|AGNTI_GATEWAY_KEY)$/i;

export interface JobResult {
  jobId: string;
  user: string;
  exitCode: number | null;
  leaseExpired: boolean;
  stop: StopReport;
}

const JOB_ID = /^[a-z0-9][a-z0-9-]{2,63}$/;

export async function runJob(c: HelperConfig, sys: System, pool: UserPool, req: JobRequest): Promise<JobResult> {
  const bad = checkConfig(c);
  if (bad.length > 0) throw new Refusal("bad-config", bad.join("; "));
  const m = checkManifest(req.manifest);
  if (!m.ok) throw new Refusal("bad-manifest", m.problems.map((p) => `${p.path} ${p.message}`).join("; "));
  const manifest = m.manifest;
  if (!JOB_ID.test(manifest.jobId)) throw new Refusal("bad-manifest", "jobId: letters, digits and dashes only");

  // Every check before anything is made or started (R1.2, R1.4). Any failure refuses the job.
  checkSandboxRuntime(c, sys);
  await checkFirewall(c, sys);
  const user = pool.lease(manifest.jobId);
  if (!user) throw new Refusal("no-free-job-user", "every job user is busy or held");
  let uid: number;
  try { uid = await checkJobUser(c, sys, user); } catch (e) { pool.release(user, true); throw e; }

  const jobDir = `${c.workRoot}/${manifest.jobId}`;
  const home = `${jobDir}/home`;
  const p = (cmd: string, args: string[]) => sys.run(c.privileged[0], [...c.privileged.slice(1), cmd, ...args], { timeoutMs: 10_000 });
  const settings = buildSettings(manifest.environment.network, c.doors, {
    jobDir, readOnly: [...(req.readOnly ?? []), c.sandboxRuntime.dir, c.node.replace(/\/bin\/node$/, "")], deny: c.deny,
  });

  let exitCode: number | null = null;
  let leaseExpired = false;
  let failure: unknown = null;
  try {
    // The helper owns the job folder and its evidence; only home/ and work/ belong to the job user.
    sys.mkdir(`${jobDir}/evidence`);
    await p("/bin/mkdir", ["-p", `${home}/tmp`, `${jobDir}/work`]);
    sys.writeText(`${c.workRoot}/.${manifest.jobId}.sandbox.json`, settingsFile(settings));
    await p("/usr/sbin/chown", ["-R", `${user}`, home, `${jobDir}/work`]);

    const env = jobEnvironment({ PATH: "/usr/bin:/bin" }, home);
    for (const [k, v] of Object.entries(req.env ?? {})) {
      if (!/^[A-Z][A-Z0-9_]*$/.test(k) || RESERVED.test(k)) throw new Refusal("bad-manifest", `job variable not allowed: ${k}`);
      env[k] = v;
    }
    if (req.gatewayKey) env.AGNTI_GATEWAY_KEY = req.gatewayKey;
    const envArgs = Object.entries(env).map(([k, v]) => `${k}=${v}`);
    const leaseMs = manifest.environment.timeLimitSeconds * 1000;
    const run = await sys.run(c.privileged[0], [
      ...c.privileged.slice(1), "-u", user, "--", "/usr/bin/env", "-i", ...envArgs,
      c.node, `${c.sandboxRuntime.dir}/${SANDBOX_RUNTIME_CLI}`,
      "--settings", `${c.workRoot}/.${manifest.jobId}.sandbox.json`,
      "-c", wrappedCommand(req.argv),
    ], { timeoutMs: leaseMs });
    exitCode = run.code;
    leaseExpired = run.timedOut;
    const known = req.gatewayKey ? [req.gatewayKey] : [];
    sys.writeText(`${jobDir}/evidence/run.txt`, maskCredentials(
      `exit: ${run.code}\nlease expired: ${run.timedOut}\n--- out\n${run.stdout}\n--- err\n${run.stderr}\n`, known));
  } catch (e) {
    failure = e;
  }
  // The stop always runs, whatever happened above.
  const stop = await verifiedStop(c, sys, user, uid, jobDir);
  pool.release(user, stop.verified);
  try { sys.writeText(`${jobDir}/evidence/stop.txt`, maskCredentials(`${JSON.stringify(stop, null, 2)}\n`)); } catch { /* reported below */ }
  if (failure) throw failure;
  return { jobId: manifest.jobId, user, exitCode, leaseExpired, stop };
}
