// T38-05: one answer to "are we online" for the whole app, from the browser's
// online and offline events and from the result of the app's own calls.

export type OnlinePhase = "online" | "offline" | "back";

export const OFFLINE_WORDS = "You're offline. What you see may be out of date.";
/** The device has a network, and AGNTI does not answer: its computer is off or starting, or the private network is. */
export const AWAY_WORDS = "Can't reach AGNTI. What you see may be out of date.";
/** How often AGNTI is asked whether it is there again. */
export const LOOK_AGAIN_MS = 5_000;
export const BACK_WORDS = "Back online.";

/** A single failed call while the browser says online becomes offline after this long. */
export const OFFLINE_AFTER_MS = 3_000;
/** How long "Back online." stays before the app goes quiet again. */
export const BACK_FOR_MS = 3_000;
/** Failures closer together than this are one wave of calls failing at once. */
export const FAILURE_BURST_MS = 250;

export interface OnlineState {
  readonly browserOnline: boolean;
  readonly offline: boolean;
  readonly failures: number;
  readonly firstFailureAt: number | null;
  readonly lastFailureAt: number | null;
  readonly backUntil: number | null;
}

function finiteTime(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function safeNow(now: unknown): number {
  return typeof now === "number" && Number.isFinite(now) ? now : 0;
}

/** Keep a state from the network or the Record in the shape the logic expects. */
function cleanOnline(input: unknown): OnlineState {
  const source =
    typeof input === "object" && input !== null
      ? (input as Record<string, unknown>)
      : {};
  const browserOnline = source.browserOnline === true;
  const offline = browserOnline ? source.offline === true : true;
  const rawFailures = source.failures;
  let failures =
    browserOnline &&
    !offline &&
    typeof rawFailures === "number" &&
    Number.isInteger(rawFailures) &&
    rawFailures > 0
      ? rawFailures
      : 0;
  let firstFailureAt = finiteTime(source.firstFailureAt);
  let lastFailureAt = finiteTime(source.lastFailureAt);
  let backUntil = browserOnline && !offline ? finiteTime(source.backUntil) : null;
  if (failures > 0 && firstFailureAt === null) failures = 0;
  if (failures === 0) {
    firstFailureAt = null;
    lastFailureAt = null;
  } else {
    if (lastFailureAt === null) lastFailureAt = firstFailureAt;
    backUntil = null;
  }
  if (
    source.browserOnline !== browserOnline ||
    source.offline !== offline ||
    source.failures !== failures ||
    source.firstFailureAt !== firstFailureAt ||
    source.lastFailureAt !== lastFailureAt ||
    source.backUntil !== backUntil
  ) {
    return { browserOnline, offline, failures, firstFailureAt, lastFailureAt, backUntil };
  }
  return input as OnlineState;
}

/** The starting state, taking the browser's first report as the truth. */
export function initialOnline(browserOnline: boolean): OnlineState {
  const on = browserOnline === true;
  return {
    browserOnline: on,
    offline: !on,
    failures: 0,
    firstFailureAt: null,
    lastFailureAt: null,
    backUntil: null,
  };
}

/** Let time pass: a pending failure becomes offline at its deadline, and "back" ends. */
export function settleOnline(state: OnlineState, now: number): OnlineState {
  const current = cleanOnline(state);
  const at = safeNow(now);
  if (!current.browserOnline) {
    if (
      current.offline &&
      current.failures === 0 &&
      current.firstFailureAt === null &&
      current.lastFailureAt === null &&
      current.backUntil === null
    ) return current;
    return {
      ...current,
      offline: true,
      failures: 0,
      firstFailureAt: null,
      lastFailureAt: null,
      backUntil: null,
    };
  }
  if (current.offline) {
    if (
      current.failures === 0 &&
      current.firstFailureAt === null &&
      current.lastFailureAt === null &&
      current.backUntil === null
    ) return current;
    return {
      ...current,
      failures: 0,
      firstFailureAt: null,
      lastFailureAt: null,
      backUntil: null,
    };
  }
  let next = current;
  if (
    next.failures > 0 &&
    next.firstFailureAt !== null &&
    at - next.firstFailureAt >= OFFLINE_AFTER_MS
  ) {
    next = {
      ...next,
      offline: true,
      failures: 0,
      firstFailureAt: null,
      lastFailureAt: null,
      backUntil: null,
    };
  }
  if (next.backUntil !== null && at >= next.backUntil) {
    next = { ...next, backUntil: null };
  }
  return next;
}

/** The browser fired offline: the app is offline at once. */
export function onBrowserOffline(state: OnlineState, at: number): OnlineState {
  const settled = settleOnline(state, at);
  return {
    ...settled,
    browserOnline: false,
    offline: true,
    failures: 0,
    firstFailureAt: null,
    lastFailureAt: null,
    backUntil: null,
  };
}

/** The browser fired online: come back from offline, without restarting a "back" already showing. */
export function onBrowserOnline(state: OnlineState, at: number): OnlineState {
  const when = safeNow(at);
  const settled = settleOnline(state, when);
  const wasOffline = !settled.browserOnline || settled.offline;
  if (!wasOffline) return settled.browserOnline ? settled : { ...settled, browserOnline: true };
  return {
    ...settled,
    browserOnline: true,
    offline: false,
    failures: 0,
    firstFailureAt: null,
    lastFailureAt: null,
    backUntil: when + BACK_FOR_MS,
  };
}

/** A call reached the server: clear any failure and come back from offline. */
export function onCallSucceeded(state: OnlineState, at: number): OnlineState {
  const when = safeNow(at);
  const settled = settleOnline(state, when);
  const wasOffline = !settled.browserOnline || settled.offline;
  const cleared: OnlineState = {
    ...settled,
    browserOnline: true,
    offline: false,
    failures: 0,
    firstFailureAt: null,
    lastFailureAt: null,
  };
  return wasOffline ? { ...cleared, backUntil: when + BACK_FOR_MS } : cleared;
}

/** A call could not reach the server: one failure waits, a second (or three seconds) is offline. */
export function onCallFailed(state: OnlineState, at: number): OnlineState {
  const when = safeNow(at);
  const settled = settleOnline(state, when);
  if (!settled.browserOnline || settled.offline) return settled;

  // A failed call ends the good news of "back"; the no-flicker rule below still applies.
  const base = settled.backUntil !== null ? { ...settled, backUntil: null } : settled;
  const gap = base.lastFailureAt === null ? Number.POSITIVE_INFINITY : Math.abs(when - base.lastFailureAt);
  const sameWave = base.failures > 0 && gap < FAILURE_BURST_MS;
  if (sameWave) {
    return { ...base, lastFailureAt: Math.max(base.lastFailureAt ?? when, when) };
  }
  if (base.failures > 0) {
    return {
      ...base,
      offline: true,
      failures: 0,
      firstFailureAt: null,
      lastFailureAt: null,
      backUntil: null,
    };
  }
  return {
    ...base,
    failures: 1,
    firstFailureAt: when,
    lastFailureAt: when,
    backUntil: null,
  };
}

/** Which of the three answers holds at `now`. */
export function onlinePhase(state: OnlineState, now: number): OnlinePhase {
  const settled = settleOnline(state, now);
  if (!settled.browserOnline || settled.offline) return "offline";
  if (settled.backUntil !== null) return "back";
  return "online";
}

/** The next moment the answer changes by itself, or null if only an event can change it. */
export function onlineDeadline(state: OnlineState, now: number): number | null {
  const settled = settleOnline(state, now);
  if (!settled.browserOnline || settled.offline) return null;
  const deadlines: number[] = [];
  if (settled.failures > 0 && settled.firstFailureAt !== null) {
    deadlines.push(settled.firstFailureAt + OFFLINE_AFTER_MS);
  }
  if (settled.backUntil !== null) deadlines.push(settled.backUntil);
  if (deadlines.length === 0) return null;
  return Math.min(...deadlines);
}

/** The one calm line to show at the top of the app, or null while everything is normal. */
export function onlineLine(phase: OnlinePhase, network = false): string | null {
  if (phase === "offline") return network ? AWAY_WORDS : OFFLINE_WORDS;
  if (phase === "back") return BACK_WORDS;
  return null;
}
