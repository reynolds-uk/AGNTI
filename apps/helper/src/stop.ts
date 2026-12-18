// R4: "stopped" means all four: no process, no socket, no file outside the job folder, home deleted.
// agnti-priv does the stop and the four checks as root (Review M1) and reports them; the helper reads the report.
// A report that is missing, unreadable or late counts as not stopped.
import type { HelperConfig } from "./config.ts";
import type { System } from "./system.ts";
import { priv, refusalOf } from "./preflight.ts";

export interface StopReport {
  verified: boolean;
  tookMs: number;
  points: { processes: boolean; sockets: boolean; filesOutside: boolean; homeDeleted: boolean };
  left: string[];
  /** The job's gateway key, closed by agnti-priv's stop before its checks, and what it spent (Review's J5). */
  key?: { closed: true; spent: number; requests: number; overshoots: number } | { closed: false; why: string };
}

const NOT_STOPPED = { processes: false, sockets: false, filesOutside: false, homeDeleted: false };

function readReport(text: string): StopReport | null {
  try {
    const r = JSON.parse(text.trim().split("\n").pop() ?? "") as StopReport;
    const p = r?.points;
    if (typeof r?.verified !== "boolean" || typeof p !== "object" || p === null || !Array.isArray(r.left)) return null;
    for (const k of ["processes", "sockets", "filesOutside", "homeDeleted"] as const) if (typeof p[k] !== "boolean") return null;
    return r;
  } catch {
    return null;
  }
}

export async function verifiedStop(c: HelperConfig, sys: System, user: string, _uid: number, jobDir: string): Promise<StopReport> {
  const started = sys.now();
  const jobId = jobDir.slice(jobDir.lastIndexOf("/") + 1);
  const r = await sys.run(...priv(c, "stop", [user, jobId]), { timeoutMs: c.stopWithinMs + 5000 });
  const took = sys.now() - started;
  const report = r.code === 0 || r.code === 3 ? readReport(r.stdout) : null;
  if (!report) {
    const why = refusalOf(r.stderr);
    return { verified: false, tookMs: took, points: { ...NOT_STOPPED }, left: [`stop check failed: ${why ? `${why.code}: ${why.words}` : r.stderr.trim() || `exit ${r.code}`}`] };
  }
  // agnti-priv's own clock decides within-time; the helper still refuses a "verified" that disagrees with its points.
  const all = report.points.processes && report.points.sockets && report.points.filesOutside && report.points.homeDeleted;
  return { ...report, verified: report.verified && all && r.code === 0, tookMs: Math.max(report.tookMs, 0) };
}
