import { clock, longDay, money, ordinal } from "./dates.ts";
import type { Brief } from "./brief-model.ts";
import type { FirstDayRow } from "./first-day-model.ts";

export const TODAY_LOADING_LABEL = "Loading Today";
export const TODAY_ERROR_TITLE = "Couldn't load Today";
export const TODAY_EMPTY_TITLE = "Nothing needs you";
export const TODAY_EMPTY_BODY =
  "When work finishes, waits for your yes, or a promise falls due, it shows here first.";
export const TODAY_EMPTY_ACTION = "Open Work";
export const TODAY_OFFLINE_TITLE = "You're offline";
export const TODAY_OFFLINE_BODY = "Today can't be reloaded until you're back online.";
export const TODAY_OFFLINE_WHY = "You're offline";
export const TODAY_RETRY_LABEL = "Try again";
export const TODAY_BRIEF_LOADING_LABEL = "Loading the brief";
export const TODAY_BRIEF_ERROR_TITLE = "The brief did not load";

/** A stuck job's time in words: "1 minute", "45 minutes", "3 hours". */
export function runFor(minutes: number): string {
  const m = Math.max(0, Math.floor(minutes));
  if (m < 120) return m === 1 ? "1 minute" : `${m} minutes`;
  return `${Math.floor(m / 60)} hours`;
}

export interface TodayInput {
  approvals: { id: string; jobTitle: string; amountPence: number; expiresAt: string }[];
  stuck?: { id: string; title: string; minutes: number }[];
  jobs: {
    id: string;
    title: string;
    status: "queued" | "running" | "needs-you" | "passed" | "failed" | "stopping" | "stopped";
    endedAt: string | null;
  }[];
  commitments?: { id: number; text: string; due: string | null }[];
}

export interface TodayLine {
  key: string;
  rank: number;
  words: string;
  go: "work" | "approval";
}

export type TodayBriefState =
  | { kind: "none" }
  | { kind: "loading"; label: string }
  | { kind: "error"; title: string; reason: string }
  | { kind: "ready"; brief: Brief };

export interface TodaySurfaceInput {
  online: boolean;
  loading: boolean;
  error: string | null;
  lines: TodayLine[] | null;
  startHereRows?: FirstDayRow[];
  brief?: Brief | null;
  briefLoading?: boolean;
  briefError?: string | null;
}

export type TodaySurfaceState =
  | { kind: "offline"; title: string; body: string; why: string }
  | { kind: "loading"; label: string; startHereRows: FirstDayRow[]; brief: TodayBriefState }
  | { kind: "error"; title: string; reason: string; brief: TodayBriefState }
  | { kind: "empty"; title: string; body: string; startHereRows: FirstDayRow[]; brief: TodayBriefState }
  | { kind: "one"; lines: TodayLine[]; startHereRows: FirstDayRow[]; brief: TodayBriefState }
  | { kind: "many"; lines: TodayLine[]; startHereRows: FirstDayRow[]; brief: TodayBriefState };

function todayBriefState(input: TodaySurfaceInput): TodayBriefState {
  if (input.briefError !== null && input.briefError !== undefined) {
    return { kind: "error", title: TODAY_BRIEF_ERROR_TITLE, reason: input.briefError };
  }
  if (input.briefLoading) return { kind: "loading", label: TODAY_BRIEF_LOADING_LABEL };
  if (input.brief !== null && input.brief !== undefined) {
    return { kind: "ready", brief: input.brief };
  }
  return { kind: "none" };
}

/** Which designed state the Today surface is in for any input. Offline wins over all else. */
export function todaySurface(input: TodaySurfaceInput): TodaySurfaceState {
  const startHereRows = input.startHereRows ?? [];
  if (!input.online) {
    return {
      kind: "offline",
      title: TODAY_OFFLINE_TITLE,
      body: TODAY_OFFLINE_BODY,
      why: TODAY_OFFLINE_WHY,
    };
  }
  const brief = todayBriefState(input);
  if (input.error !== null) {
    return { kind: "error", title: TODAY_ERROR_TITLE, reason: input.error, brief };
  }
  if (input.loading || input.lines === null) {
    return { kind: "loading", label: TODAY_LOADING_LABEL, startHereRows, brief };
  }
  const lines = input.lines;
  if (lines.length === 0) {
    return {
      kind: "empty",
      title: TODAY_EMPTY_TITLE,
      body: TODAY_EMPTY_BODY,
      startHereRows,
      brief,
    };
  }
  if (lines.length === 1) {
    return { kind: "one", lines, startHereRows, brief };
  }
  return { kind: "many", lines, startHereRows, brief };
}

/** What the live region says when the Today surface changes state. Errors are alerts. */
export function todayAnnouncement(state: TodaySurfaceState): string {
  switch (state.kind) {
    case "loading":
      return state.label;
    case "offline":
      return "You're offline.";
    case "empty":
      return "Nothing needs you.";
    case "one":
    case "many":
      return "Today loaded.";
    case "error":
      return "";
  }
}

function endedWithinDay(endedAt: string | null, nowMs: number): boolean {
  if (endedAt === null) return false;
  const ended = Date.parse(endedAt);
  if (Number.isNaN(ended)) return false;
  return ended >= nowMs - 24 * 60 * 60 * 1000 && ended <= nowMs;
}

function parseDue(due: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(due);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(year, month - 1, day);
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return null;
  }
  return date;
}

function dateKey(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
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

  for (const job of i.stuck ?? []) {
    lines.push({
      key: `stuck-${job.id}`,
      words: `${job.title} has run for ${runFor(job.minutes)}, longer than expected`,
      go: "work",
    });
  }

  const today = dateKey(now);
  const commitments = i.commitments ?? [];
  const dated: { commitment: { id: number; text: string; due: string }; due: Date }[] = [];
  const undated: { id: number; text: string; due: string | null }[] = [];

  for (const commitment of commitments) {
    if (commitment.due === null) {
      undated.push(commitment);
      continue;
    }
    const due = parseDue(commitment.due);
    if (due === null) {
      undated.push(commitment);
      continue;
    }
    dated.push({ commitment: { ...commitment, due: commitment.due }, due });
  }

  dated.sort((a, b) => a.commitment.due.localeCompare(b.commitment.due));

  for (const { commitment, due } of dated) {
    let when: string;
    if (commitment.due < today) {
      when = "overdue";
    } else if (commitment.due === today) {
      when = "due today";
    } else {
      when = `due ${longDay(due).slice(0, 3)} ${ordinal(due.getDate())}`;
    }
    lines.push({
      key: `commitment-${commitment.id}`,
      words: `${commitment.text} · ${when}`,
      go: "work",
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

  for (const commitment of undated) {
    lines.push({
      key: `commitment-${commitment.id}`,
      words: commitment.text,
      go: "work",
    });
  }

  return lines.slice(0, limit).map((line, index) => ({
    ...line,
    rank: index + 1,
  }));
}
