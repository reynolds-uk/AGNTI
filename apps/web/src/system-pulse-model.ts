// The reading rhythm of the System screen and the Account attention dot.
// Pure functions on a clock passed in, so tests can drive time without waiting.
import type { SystemStatusRow } from "./system-model.ts";
import { countWords } from "./count-words.ts";

export const SYSTEM_PULSE_MS = 30_000;
export const ACCOUNT_STATUS_MS = 60_000;
export const CHECKED_TICK_MS = 1_000;

function safeNow(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

// ---------------------------------------------------------------- System screen pulse

export interface PulseState {
  open: boolean;
  visible: boolean;
  inFlight: boolean;
  /** When the last read finished well, for the words on screen. */
  lastCheckedAt: number | null;
  /** When the last read finished, well or not, for the next turn. */
  lastAttemptAt: number | null;
}

export function initialPulse(open = true, visible = true): PulseState {
  return {
    open: open === true,
    visible: visible === true,
    inFlight: false,
    lastCheckedAt: null,
    lastAttemptAt: null,
  };
}

/** True when a read may start now: open, visible, idle and its 30 seconds have come. */
export function pulseDue(state: PulseState, now: number): boolean {
  if (!state.open || !state.visible || state.inFlight) return false;
  if (state.lastAttemptAt === null) return true;
  return safeNow(now) - state.lastAttemptAt >= SYSTEM_PULSE_MS;
}

/** How long until the next read, or null when no timer should run now. */
export function pulseWaitMs(state: PulseState, now: number): number | null {
  if (!state.open || !state.visible || state.inFlight) return null;
  if (state.lastAttemptAt === null) return 0;
  const wait = state.lastAttemptAt + SYSTEM_PULSE_MS - safeNow(now);
  return wait > 0 ? wait : 0;
}

/** Marks a read as in flight, or null when one may not start now. */
export function pulseStart(state: PulseState, now: number): PulseState | null {
  if (!pulseDue(state, now)) return null;
  return { ...state, inFlight: true };
}

export function pulseFinish(state: PulseState, now: number, ok: boolean): PulseState {
  const at = safeNow(now);
  return {
    ...state,
    inFlight: false,
    lastAttemptAt: at,
    lastCheckedAt: ok ? at : state.lastCheckedAt,
  };
}

export function pulseVisible(state: PulseState, visible: boolean): PulseState {
  const next = visible === true;
  return next === state.visible ? state : { ...state, visible: next };
}

export function pulseClosed(state: PulseState): PulseState {
  return { ...state, open: false, inFlight: false };
}

/** "Checked 12 seconds ago" and the same line as time moves on. */
export function checkedWords(lastCheckedAt: number | null, now: number): string {
  if (lastCheckedAt === null || !Number.isFinite(lastCheckedAt)) return "Not checked yet";
  const elapsed = Math.max(0, safeNow(now) - lastCheckedAt);
  const seconds = Math.floor(elapsed / 1000);
  if (seconds < 1) return "Checked just now";
  if (seconds < 60) {
    return `Checked ${countWords(seconds, "second", "seconds")} ago`;
  }
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) {
    return `Checked ${countWords(minutes, "minute", "minutes")} ago`;
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return `Checked ${countWords(hours, "hour", "hours")} ago`;
  }
  const days = Math.floor(hours / 24);
  return `Checked ${countWords(days, "day", "days")} ago`;
}

/** The keys of rows whose words or tone changed since the read before. */
export function changedRows(
  previous: readonly SystemStatusRow[] | null,
  next: readonly SystemStatusRow[],
): string[] {
  if (previous === null) return [];
  const before = new Map(previous.map((row) => [row.key, row]));
  const changed: string[] = [];
  for (const row of next) {
    const old = before.get(row.key);
    if (!old) continue;
    if (
      old.label !== row.label ||
      old.value !== row.value ||
      old.tone !== row.tone ||
      (old.detail ?? "") !== (row.detail ?? "")
    ) {
      changed.push(row.key);
    }
  }
  return changed;
}

// ---------------------------------------------------------------- Account attention read

export interface AttentionState {
  inFlight: boolean;
  /** When the read started, so no more than one starts in a minute. */
  lastReadAt: number | null;
  problem: boolean;
}

export function initialAttention(): AttentionState {
  return { inFlight: false, lastReadAt: null, problem: false };
}

export function attentionDue(state: AttentionState, now: number): boolean {
  if (state.inFlight) return false;
  if (state.lastReadAt === null) return true;
  return safeNow(now) - state.lastReadAt >= ACCOUNT_STATUS_MS;
}

export function attentionWaitMs(state: AttentionState, now: number): number | null {
  if (state.inFlight) return null;
  if (state.lastReadAt === null) return 0;
  const wait = state.lastReadAt + ACCOUNT_STATUS_MS - safeNow(now);
  return wait > 0 ? wait : 0;
}

export function attentionStart(state: AttentionState, now: number): AttentionState {
  return { ...state, inFlight: true, lastReadAt: safeNow(now) };
}

export function attentionFinish(
  state: AttentionState,
  now: number,
  problem: boolean,
  ok = true,
): AttentionState {
  return {
    inFlight: false,
    lastReadAt: state.lastReadAt ?? safeNow(now),
    problem: ok ? problem === true : state.problem,
  };
}

export function attentionAbandon(state: AttentionState): AttentionState {
  return { ...state, inFlight: false };
}
