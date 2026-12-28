// The reading rhythm for screens that stay fresh: pure functions on a clock passed in.
import { shortDay } from "./dates.ts";
import { countWords } from "./count-words.ts";

export const LIVE_READ_MS = 30_000;
export const LIVE_BACKOFF_MAX_MS = 5 * 60_000;

export interface LiveState {
  active: boolean;
  visible: boolean;
  online: boolean;
  inFlight: boolean;
  /** When the last read finished well, for the words on screen. */
  lastReadAt: number | null;
  /** When the last read finished, well or not, for the next turn. */
  lastAttemptAt: number | null;
  failures: number;
  /** A wake-up asks for a read at once instead of waiting for the clock. */
  dueNow: boolean;
}

function safeNow(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

export function initialLive(active = true, visible = true, online = true): LiveState {
  return {
    active: active === true,
    visible: visible === true,
    online: online === true,
    inFlight: false,
    lastReadAt: null,
    lastAttemptAt: null,
    failures: 0,
    dueNow: false,
  };
}

/** 30 seconds normally, doubling after each failure up to 5 minutes. */
export function liveInterval(failures: number): number {
  const count = typeof failures === "number" && Number.isFinite(failures) && failures > 0
    ? Math.floor(failures)
    : 0;
  if (count === 0) return LIVE_READ_MS;
  return Math.min(LIVE_READ_MS * 2 ** count, LIVE_BACKOFF_MAX_MS);
}

export function liveDue(state: LiveState, now: number): boolean {
  if (!state.active || !state.visible || !state.online || state.inFlight) return false;
  if (state.lastAttemptAt === null || state.dueNow) return true;
  return safeNow(now) >= state.lastAttemptAt + liveInterval(state.failures);
}

/** How long until the next read, or null when no timer may run now. */
export function liveWaitMs(state: LiveState, now: number): number | null {
  if (!state.active || !state.visible || !state.online || state.inFlight) return null;
  if (state.lastAttemptAt === null || state.dueNow) return 0;
  const wait = state.lastAttemptAt + liveInterval(state.failures) - safeNow(now);
  return wait > 0 ? wait : 0;
}

/** Marks a read as in flight, or null when one may not start now. */
export function liveStart(state: LiveState, now: number): LiveState | null {
  if (!liveDue(state, now)) return null;
  return { ...state, inFlight: true, dueNow: false };
}

export function liveFinish(state: LiveState, now: number, ok: boolean): LiveState {
  const at = safeNow(now);
  if (ok === true) {
    return {
      ...state,
      inFlight: false,
      lastReadAt: at,
      lastAttemptAt: at,
      failures: 0,
    };
  }
  return {
    ...state,
    inFlight: false,
    lastAttemptAt: at,
    failures: Math.max(0, Math.floor(state.failures)) + 1,
  };
}

function wake(state: LiveState, key: "active" | "visible" | "online", value: boolean): LiveState {
  const next = value === true;
  if (state[key] === next) return state;
  return { ...state, [key]: next, dueNow: next };
}

/** The screen opened or closed. Opening asks for a read at once. */
export function liveActive(state: LiveState, active: boolean): LiveState {
  return wake(state, "active", active);
}

/** The page became visible or hidden. Becoming visible asks for a read at once. */
export function liveVisible(state: LiveState, visible: boolean): LiveState {
  return wake(state, "visible", visible);
}

/** The device came online or went offline. Coming online asks for a read at once. */
export function liveOnline(state: LiveState, online: boolean): LiveState {
  return wake(state, "online", online);
}

/** Keys that are in the new read but were not in the last one; the first read marks nothing. */
export function addedKeys(previous: readonly string[] | null, current: readonly string[]): string[] {
  if (!Array.isArray(previous) || !Array.isArray(current)) return [];
  const before = new Set(previous);
  const seen = new Set<string>();
  const added: string[] = [];
  for (const key of current) {
    if (typeof key !== "string" || before.has(key) || seen.has(key)) continue;
    seen.add(key);
    added.push(key);
  }
  return added;
}

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/** "Updated just now", "Updated 2 minutes ago", "Updated 3 hours ago", "Updated on the 5th". */
export function updatedWords(lastReadAt: number | null | undefined, now: number): string | null {
  if (typeof lastReadAt !== "number" || !Number.isFinite(lastReadAt)) return null;
  const at = typeof now === "number" && Number.isFinite(now) ? now : lastReadAt;
  const elapsed = Math.max(0, at - lastReadAt);
  if (elapsed < MINUTE_MS) return "Updated just now";
  if (elapsed < HOUR_MS) {
    const minutes = Math.floor(elapsed / MINUTE_MS);
    return `Updated ${countWords(minutes, "minute", "minutes")} ago`;
  }
  if (elapsed < DAY_MS) {
    const hours = Math.floor(elapsed / HOUR_MS);
    return `Updated ${countWords(hours, "hour", "hours")} ago`;
  }
  return `Updated on ${shortDay(new Date(lastReadAt), new Date(at))}`;
}
