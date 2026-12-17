// Runs one job: checks, a leased job user, the sandbox runtime around it, a lease, then a verified stop.
// Everything done as root goes through agnti-priv (Review M1): the helper never runs another command through sudo.
import { buildSettings, maskCredentials } from "../../../packages/isolation/src/index.ts";
import { checkManifest } from "../../../packages/shared/src/manifest.ts";
import type { HelperConfig } from "./config.ts";
import { checkConfig } from "./config.ts";
import type { System } from "./system.ts";
import { Refusal, checkFirewall, checkJobUser, checkSandboxRuntime, priv, refusalOf } from "./preflight.ts";
import type { UserPool } from "./pool.ts";
import { verifiedStop } from "./stop.ts";
import type { StopReport } from "./stop.ts";

export interface JobRequest {
  manifest: unknown;
  /** The engine's program and arguments, run inside the sandbox as the job user. */
  argv: string[];
  /** Folders the engine needs to read (its own install). agnti-priv allows only those named in its own config. */
  readOnly?: string[];
  /** The job's gateway key, minted by the helper (P4). Handed to agnti-priv on its input, never on a command line (M2). */
  gatewayKey?: string;
  /** Extra variables for the job. Names must start AGNTI_ (agnti-priv allows nothing else; Review N1). */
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
/** agnti-priv's exit code when the lease ran out. */
const LEASE_EXPIRED = 124;

export async function runJob(c: HelperConfig, sys: System, pool: UserPool, req: JobRequest): Promise<JobResult> {
  const bad = checkConfig(c);
  if (bad.length > 0) throw new Refusal("bad-config", bad.join("; "));
  const m = checkManifest(req.manifest);
  if (!m.ok) throw new Refusal("bad-manifest", m.problems.map((p) => `${p.path} ${p.message}`).join("; "));
  const manifest = m.manifest;
  if (!JOB_ID.test(manifest.jobId)) throw new Refusal("bad-manifest", "jobId: letters, digits and dashes only");
  const vars: Record<string, string> = {};
  for (const [k, v] of Object.entries(req.env ?? {})) {
    if (!/^AGNTI_[A-Z0-9_]+$/.test(k) || RESERVED.test(k)) throw new Refusal("bad-manifest", `job variable not allowed (only AGNTI_ names): ${k}`);
    vars[k] = v;
  }
  if (req.gatewayKey) vars.AGNTI_GATEWAY_KEY = req.gatewayKey;

  // Every check before anything is made or started (R1.2, R1.4). Any failure refuses the job.
  checkSandboxRuntime(c, sys);
  await checkFirewall(c, sys);
  const user = pool.lease(manifest.jobId);
  if (!user) throw new Refusal("no-free-job-user", "every job user is busy or held");
  let uid: number;
  try { uid = await checkJobUser(c, sys, user); } catch (e) { pool.release(user, true); throw e; }

  const jobDir = `${c.workRoot}/${manifest.jobId}`;
  const settings = buildSettings(manifest.environment.network, c.doors, {
    jobDir, readOnly: [...(req.readOnly ?? []), c.sandboxRuntime.dir, c.node.replace(/\/bin\/node$/, "")], deny: c.deny,
  });

  let exitCode: number | null = null;
  let leaseExpired = false;
  let failure: unknown = null;
  let prepared = false;
  try {
    // agnti-priv makes the folders (home/ and work/ for the job user, evidence/ for the helper), checks the
    // settings against its own config and writes them, and keeps the variables in a file only root can read.
    const prep = await sys.run(...priv(c, "prepare", [user, manifest.jobId]), {
      timeoutMs: 30_000, input: JSON.stringify({ settings, env: vars }),
    });
    prepared = prep.code === 0;
    if (prep.code !== 0) {
      const why = refusalOf(prep.stderr);
      throw new Refusal("privileged-refused", `agnti-priv prepare: ${why ? `${why.code}: ${why.words}` : prep.stderr.trim() || "no answer"}`);
    }
    const leaseS = manifest.environment.timeLimitSeconds;
    const run = await sys.run(...priv(c, "run", [user, manifest.jobId, String(leaseS), "--", ...req.argv]), {
      timeoutMs: leaseS * 1000 + 15_000,
    });
    leaseExpired = run.code === LEASE_EXPIRED || run.timedOut;
    exitCode = leaseExpired ? null : run.code;
    const known = req.gatewayKey ? [req.gatewayKey] : [];
    sys.writeText(`${jobDir}/evidence/run.txt`, maskCredentials(
      `exit: ${exitCode}\nlease expired: ${leaseExpired}\n--- out\n${run.stdout}\n--- err\n${run.stderr}\n`, known));
  } catch (e) {
    failure = e;
  }
  // The stop always runs, whatever happened above.
  let stop = await verifiedStop(c, sys, user, uid, jobDir);
  // agnti-priv refuses to stop a job it never prepared. When prepare was refused before it made anything,
  // nothing ran as the job user for this job (the user's last stop was verified, or it would be held),
  // so there is nothing to stop and the user goes back to the pool.
  if (!prepared && stop.left.length === 1 && stop.left[0].startsWith("stop check failed: nothing-prepared:")) {
    stop = { verified: true, tookMs: stop.tookMs, points: { processes: true, sockets: true, filesOutside: true, homeDeleted: true }, left: [] };
  }
  pool.release(user, stop.verified);
  try { sys.writeText(`${jobDir}/evidence/stop.txt`, maskCredentials(`${JSON.stringify(stop, null, 2)}\n`)); } catch { /* reported below */ }
  if (failure) throw failure;
  return { jobId: manifest.jobId, user, exitCode, leaseExpired, stop };
}
