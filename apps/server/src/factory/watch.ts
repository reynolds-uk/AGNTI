// T53-12: decides which factory notices a phone should hear, in one pure place.
import type { FactoryStatus } from "./status.ts";

export interface WatchLastTold {
  idleSince: string | null;
  needs: number;
}

export interface WatchNotice {
  title: string;
  body: string;
}

/** The kind of a notice: all that may leave the machine with a phone notice. */
export type WatchNoticeKind = "factory-idle" | "factory-needs-you";

export interface WatchResult {
  notices: WatchNotice[];
  lastTold: WatchLastTold | null;
}

const IDLE_TITLE = "The factory has run out of work";
const IDLE_BODY = "Nothing is running and nothing is waiting.";
const NEEDS_TITLE = "The factory needs you";

function clockSeconds(value: string): number | null {
  const match = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(value);
  if (match === null) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  const second = match[3] === undefined ? 0 : Number(match[3]);
  if (hour > 23 || minute > 59 || second > 59) return null;
  return hour * 3600 + minute * 60 + second;
}

function isLater(current: string, previous: string): boolean {
  const currentClock = clockSeconds(current);
  const previousClock = clockSeconds(previous);
  if (currentClock !== null && previousClock !== null) return currentClock > previousClock;
  const currentTime = Date.parse(current);
  const previousTime = Date.parse(previous);
  if (!Number.isNaN(currentTime) && !Number.isNaN(previousTime)) return currentTime > previousTime;
  return current !== previous;
}

export function watchNoticeKind(notice: WatchNotice): WatchNoticeKind {
  return notice.title === IDLE_TITLE ? "factory-idle" : "factory-needs-you";
}

function needsBody(count: number): string {
  if (count === 1) return "1 task will not run again by itself.";
  return `${count} tasks will not run again by themselves.`;
}

/**
 * Given what was last told and the status read now, returns the notices to send
 * and the new "last told" state. Never repeats a state, and names no task.
 */
export function watchFactory(
  lastTold: WatchLastTold | null,
  status: FactoryStatus | null,
): WatchResult {
  if (status === null) return { notices: [], lastTold };

  const notices: WatchNotice[] = [];
  const idleSince = status.idleSince ?? null;
  const needs = status.needsYou?.length ?? 0;

  if (idleSince !== null) {
    const seen = lastTold?.idleSince ?? null;
    if (seen === null || (idleSince !== seen && isLater(idleSince, seen))) {
      notices.push({ title: IDLE_TITLE, body: IDLE_BODY });
    }
  }

  const seenNeeds = lastTold?.needs ?? 0;
  if (needs > seenNeeds) {
    notices.push({ title: NEEDS_TITLE, body: needsBody(needs) });
  }

  return { notices, lastTold: { idleSince, needs } };
}
