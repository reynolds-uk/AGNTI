// Approvals that run out of time are answered by the record and their jobs stop.
import type { DatabaseSync } from "node:sqlite";
import type { JobStore } from "./jobs.ts";

interface DueApproval {
  id: string;
  job_id: string;
}

export function expireDue(db: DatabaseSync, jobs: JobStore, nowIso: string): string[] {
  db.exec("BEGIN IMMEDIATE");
  try {
    const due = db
      .prepare(
        `SELECT id, job_id FROM approvals
         WHERE state = 'waiting' AND expires_at <= ?
         ORDER BY created_at ASC, rowid ASC`,
      )
      .all(nowIso) as unknown as DueApproval[];
    const expire = db.prepare(
      `UPDATE approvals
       SET state = 'expired', answered_at = ?, answered_how = 'expired'
       WHERE id = ? AND state = 'waiting'`,
    );
    const expired: string[] = [];

    for (const approval of due) {
      const result = expire.run(nowIso, approval.id);
      if (result.changes === 0) continue;
      expired.push(approval.id);
      const job = jobs.get(approval.job_id);
      if (job?.status === "needs-you") {
        jobs.finish(job.id, "stopped", "Not approved in time");
      }
    }

    db.exec("COMMIT");
    return expired;
  } catch (error) {
    if (db.isTransaction) db.exec("ROLLBACK");
    throw error;
  }
}
