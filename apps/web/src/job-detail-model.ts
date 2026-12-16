import { duration, money } from "./dates.ts";

export interface JobDetailInput {
  title: string;
  status: "queued" | "running" | "needs-you" | "passed" | "failed" | "stopping" | "stopped";
  lastStep: string | null;
  spentPence: number;
  budgetPence: number;
  startedAt: string | null;
  endedAt: string | null;
}

export interface JobDetail {
  title: string;
  state: string;
  lines: string[];
  canStop: boolean;
  canRedirect: boolean;
  spentShare: number;
}

const STATES: Record<JobDetailInput["status"], string> = {
  queued: "Waiting to start",
  running: "Working",
  "needs-you": "Needs you",
  stopping: "Stopping",
  passed: "Passed",
  failed: "Failed",
  stopped: "Stopped",
};

function parseTime(iso: string): number {
  const t = Date.parse(iso);
  return Number.isNaN(t) ? 0 : t;
}

export function jobDetail(j: JobDetailInput, now: Date): JobDetail {
  const lines: string[] = [];

  if (j.status === "running" && j.lastStep) {
    lines.push(`Now: ${j.lastStep}`);
  }

  if (j.startedAt !== null) {
    const started = parseTime(j.startedAt);
    if (j.endedAt !== null) {
      lines.push(`Took ${duration(parseTime(j.endedAt) - started)}`);
    } else {
      lines.push(`Running for ${duration(now.getTime() - started)}`);
    }
  }

  lines.push(`Spent ${money(j.spentPence)} of ${money(j.budgetPence)}`);

  const share = j.budgetPence <= 0 ? 0 : j.spentPence / j.budgetPence;
  const spentShare = Math.min(1, Math.max(0, share));

  return {
    title: j.title,
    state: STATES[j.status],
    lines,
    canStop: j.status === "queued" || j.status === "running" || j.status === "needs-you",
    canRedirect: j.status === "running",
    spentShare,
  };
}
