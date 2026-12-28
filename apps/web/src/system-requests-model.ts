// T50-10: the System Status page's Requests line: what the server's last hour looks like.

import { countWords } from "./count-words.ts";

export interface SystemRequestsReply {
  lastHour: number;
  errorsLastHour: number;
  slowestMs: number | null;
  since: string;
}

export type RequestsTone = "good" | "attention" | "quiet";

export interface SystemRequestsView {
  line: string;
  tone: RequestsTone;
  slowest: string | null;
}

export const SYSTEM_REQUESTS_TITLE = "Requests";
export const SYSTEM_REQUESTS_NONE = "No requests in the last hour.";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function isSlowest(value: unknown): value is number | null {
  return value === null ||
    (typeof value === "number" && Number.isFinite(value) && value >= 0);
}

function isSince(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "" && Number.isFinite(Date.parse(value));
}

function formatNumber(value: number): string {
  return new Intl.NumberFormat("en-GB", { maximumFractionDigits: 3 }).format(value);
}

/** Reads only a well-formed requests reply and returns a clean copy; never throws. */
export function parseSystemRequests(value: unknown): SystemRequestsReply | null {
  try {
    if (!isRecord(value)) return null;
    if (
      !Object.hasOwn(value, "lastHour") ||
      !Object.hasOwn(value, "errorsLastHour") ||
      !Object.hasOwn(value, "slowestMs") ||
      !Object.hasOwn(value, "since")
    ) {
      return null;
    }
    const lastHour = value.lastHour;
    const errorsLastHour = value.errorsLastHour;
    const slowestMs = value.slowestMs;
    const since = value.since;
    if (!isCount(lastHour) || !isCount(errorsLastHour)) return null;
    if (errorsLastHour > lastHour) return null;
    if (!isSlowest(slowestMs)) return null;
    if (!isSince(since)) return null;
    return { lastHour, errorsLastHour, slowestMs, since };
  } catch {
    return null;
  }
}

/** One plain line, its tone, and the slowest request line when there was one. */
export function systemRequestsView(value: unknown): SystemRequestsView | null {
  const clean = parseSystemRequests(value);
  if (clean === null) return null;
  if (clean.lastHour === 0) {
    return { line: SYSTEM_REQUESTS_NONE, tone: "quiet", slowest: null };
  }
  const requests = `${countWords(clean.lastHour, "request", "requests", undefined, formatNumber)} in the last hour`;
  const line = clean.errorsLastHour === 0
    ? `${requests}, none failed.`
    : `${requests}, ${formatNumber(clean.errorsLastHour)} failed.`;
  return {
    line,
    tone: clean.errorsLastHour === 0 ? "good" : "attention",
    slowest: clean.slowestMs === null ? null : `Slowest: ${formatNumber(clean.slowestMs)} ms`,
  };
}
