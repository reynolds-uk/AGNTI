import { clock, duration, money } from "./dates.ts";

export interface JobApproval {
  id: string;
  jobId: string;
  kind: "spend";
  amountPence: number;
  reason: string;
  state: "waiting" | "approved" | "declined" | "expired";
  createdAt: string;
  expiresAt: string;
  answeredAt: string | null;
  answeredHow: string | null;
}

export interface JobDetailInput {
  title: string;
  status: "queued" | "running" | "needs-you" | "passed" | "failed" | "stopping" | "stopped";
  lastStep: string | null;
  spentPence: number;
  budgetPence: number;
  startedAt: string | null;
  endedAt: string | null;
  approvals?: JobApproval[];
}

export interface JobDetail {
  title: string;
  state: string;
  lines: string[];
  approvalLines: string[];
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

function approvalLine(a: JobApproval): string {
  const amount = money(a.amountPence);
  switch (a.state) {
    case "waiting":
      return `${amount} asked at ${clock(new Date(parseTime(a.createdAt)))} · waiting until ${clock(new Date(parseTime(a.expiresAt)))}`;
    case "approved": {
      const at = clock(new Date(parseTime(a.answeredAt ?? a.createdAt)));
      const how = a.answeredHow === "passkey" ? " with Face ID" : "";
      return `${amount} approved${how} at ${at}`;
    }
    case "declined":
      return `${amount} declined at ${clock(new Date(parseTime(a.answeredAt ?? a.createdAt)))}`;
    case "expired":
      return `${amount} ran out of time at ${clock(new Date(parseTime(a.expiresAt)))}`;
  }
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

  const approvalLines = [...(j.approvals ?? [])]
    .sort((a, b) => parseTime(a.createdAt) - parseTime(b.createdAt))
    .map(approvalLine);

  return {
    title: j.title,
    state: STATES[j.status],
    lines,
    approvalLines,
    canStop: j.status === "queued" || j.status === "running" || j.status === "needs-you",
    canRedirect: j.status === "running",
    spentShare,
  };
}
