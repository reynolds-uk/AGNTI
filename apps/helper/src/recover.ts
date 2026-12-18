// Review's J8: when the helper starts, any job a previous run left prepared is stopped first, before its door opens.
// A job is left prepared when its folder still has home/ or work/ (agnti-priv's verified stop deletes both).
// The stop goes through agnti-priv like every other; a user whose stop is not verified is held.
import { lstatSync, readdirSync, readFileSync } from "node:fs";
import type { HelperConfig } from "./config.ts";
import type { UserPool } from "./pool.ts";
import type { System } from "./system.ts";
import { verifiedStop } from "./stop.ts";

export interface LeftJobsFs {
  /** Names in a folder; [] if it cannot be read. */
  list(dir: string): string[];
  /** Whether a path exists, without following a link. */
  exists(path: string): boolean;
  /** The trimmed text of a root-owned file no one else can write; null otherwise. */
  rootText(path: string): string | null;
}

export interface LeftJob {
  jobId: string;
  user: string | null;
  verified: boolean;
  left: string[];
}

const JOB_ID = /^[a-z0-9][a-z0-9-]{2,63}$/;

export const realLeftJobsFs: LeftJobsFs = {
  list(dir) {
    try { return readdirSync(dir); } catch { return []; }
  },
  exists(path) {
    try { lstatSync(path); return true; } catch { return false; }
  },
  rootText(path) {
    try {
      const s = lstatSync(path);
      if (!s.isFile() || s.uid !== 0 || (s.mode & 0o022) !== 0 || s.size > 200) return null;
      return readFileSync(path, "utf8").trim();
    } catch {
      return null;
    }
  },
};

export async function stopLeftJobs(c: HelperConfig, sys: System, pool: UserPool, fs: LeftJobsFs = realLeftJobsFs): Promise<LeftJob[]> {
  const out: LeftJob[] = [];
  for (const name of fs.list(c.workRoot).sort()) {
    if (!JOB_ID.test(name)) continue;
    const dir = `${c.workRoot}/${name}`;
    if (!fs.exists(`${dir}/home`) && !fs.exists(`${dir}/work`)) continue;
    const user = fs.rootText(`${dir}/owner`);
    if (user === null || !c.jobUsers.includes(user)) {
      out.push({ jobId: name, user: null, verified: false, left: ["its owner note does not name one of the job users"] });
      continue;
    }
    const report = await verifiedStop(c, sys, user, 0, dir);
    if (!report.verified) pool.hold(user);
    out.push({ jobId: name, user, verified: report.verified, left: report.left.slice(0, 5) });
  }
  return out;
}
