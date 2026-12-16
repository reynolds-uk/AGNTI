import { duration, money, shortDay } from "./dates.ts";

export interface ResultJob {
  title: string;
  lane: "research" | "build";
  status: "passed" | "failed" | "stopped" | "needs-you";
  spentPence: number;
  budgetPence: number;
  startedAt: string | null;
  endedAt: string | null;
  reasons: string[];
}

const BADGES: Record<ResultJob["status"], "Passed" | "Failed" | "Stopped" | "Needs you"> = {
  passed: "Passed",
  failed: "Failed",
  stopped: "Stopped",
  "needs-you": "Needs you",
};

export function resultCard(
  job: ResultJob,
  now: Date,
): { title: string; badge: "Passed" | "Failed" | "Stopped" | "Needs you"; lines: string[]; reasons: string[]; needsYou: boolean } {
  const lines: string[] = [];
  lines.push(job.lane === "research" ? "Research" : "Build");
  if (job.startedAt !== null && job.endedAt !== null) {
    lines.push(`Took ${duration(Date.parse(job.endedAt) - Date.parse(job.startedAt))}`);
  }
  lines.push(`Cost ${money(job.spentPence)} of ${money(job.budgetPence)}`);
  if (job.endedAt !== null) {
    lines.push(`Finished ${shortDay(new Date(job.endedAt), now)}`);
  }

  const reasons = job.reasons.slice(0, 5);
  if (job.reasons.length > 5) {
    reasons.push(`and ${job.reasons.length - 5} more`);
  }

  const needsYou = job.status === "needs-you" || (job.status === "failed" && job.reasons.length > 0);

  return {
    title: job.title,
    badge: BADGES[job.status],
    lines,
    reasons,
    needsYou,
  };
}
