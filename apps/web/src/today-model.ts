import { clock, money } from "./dates.ts";

export interface TodayInput {
  approvals: { id: string; jobTitle: string; amountPence: number; expiresAt: string }[];
  jobs: {
    id: string;
    title: string;
    status: "queued" | "running" | "needs-you" | "passed" | "failed" | "stopping" | "stopped";
    endedAt: string | null;
  }[];
}

export interface TodayLine {
  key: string;
  rank: number;
  words: string;
  go: "work" | "approval";
}

function endedWithinDay(endedAt: string | null, nowMs: number): boolean {
  if (endedAt === null) return false;
  const ended = Date.parse(endedAt);
  if (Number.isNaN(ended)) return false;
  return ended >= nowMs - 24 * 60 * 60 * 1000 && ended <= nowMs;
}

export function todayLines(i: TodayInput, now: Date, max = 7): TodayLine[] {
  const nowMs = now.getTime();
  const limit = Number.isFinite(max) ? Math.max(0, Math.floor(max)) : 0;
  if (limit === 0) return [];

  const lines: Omit<TodayLine, "rank">[] = [];

  const approvals = i.approvals
    .map((approval) => ({ approval, expires: Date.parse(approval.expiresAt) }))
    .filter(({ expires }) => !Number.isNaN(expires) && expires > nowMs)
    .sort((a, b) => a.expires - b.expires);

  for (const { approval } of approvals) {
    lines.push({
      key: `approval:${approval.id}`,
      words: `Approve ${money(approval.amountPence)} for ${approval.jobTitle} by ${clock(new Date(approval.expiresAt))}`,
      go: "approval",
    });
  }

  for (const job of i.jobs) {
    if (job.status === "needs-you") {
      lines.push({
        key: `job:${job.id}`,
        words: `${job.title} needs you`,
        go: "work",
      });
    }
  }

  for (const job of i.jobs) {
    if (job.status === "failed" && endedWithinDay(job.endedAt, nowMs)) {
      lines.push({
        key: `job:${job.id}`,
        words: `${job.title} failed`,
        go: "work",
      });
    }
  }

  for (const job of i.jobs) {
    if (job.status === "running") {
      lines.push({
        key: `job:${job.id}`,
        words: `${job.title} is running`,
        go: "work",
      });
    }
  }

  for (const job of i.jobs) {
    if (job.status === "passed" && endedWithinDay(job.endedAt, nowMs)) {
      lines.push({
        key: `job:${job.id}`,
        words: `${job.title} is done`,
        go: "work",
      });
    }
  }

  return lines.slice(0, limit).map((line, index) => ({
    ...line,
    rank: index + 1,
  }));
}
