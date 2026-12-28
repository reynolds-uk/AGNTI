// T38-05: one answer to "are we online" for the whole app, from the browser's
// online and offline events and from the result of the app's own calls.

export type OnlinePhase = "online" | "offline" | "back";

export const OFFLINE_WORDS = "You're offline. What you see may be out of date.";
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
  if (!state.browserOnline) {
    if (
      state.offline &&
      state.failures === 0 &&
      state.firstFailureAt === null &&
      state.lastFailureAt === null &&
      state.backUntil === null
    ) return state;
    return {
      ...state,
      offline: true,
      failures: 0,
      firstFailureAt: null,
      lastFailureAt: null,
      backUntil: null,
    };
  }
  if (state.offline) {
    if (
      state.failures === 0 &&
      state.firstFailureAt === null &&
      state.lastFailureAt === null &&
      state.backUntil === null
    ) return state;
    return {
      ...state,
      failures: 0,
      firstFailureAt: null,
      lastFailureAt: null,
      backUntil: null,
    };
  }
  let next = state;
  if (
    next.failures > 0 &&
    next.firstFailureAt !== null &&
    now - next.firstFailureAt >= OFFLINE_AFTER_MS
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
  if (next.backUntil !== null && now >= next.backUntil) {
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
  const settled = settleOnline(state, at);
  const wasOffline = !settled.browserOnline || settled.offline;
  if (!wasOffline) return settled.browserOnline ? settled : { ...settled, browserOnline: true };
  return {
    ...settled,
    browserOnline: true,
    offline: false,
    failures: 0,
    firstFailureAt: null,
    lastFailureAt: null,
    backUntil: at + BACK_FOR_MS,
  };
}

/** A call reached the server: clear any failure and come back from offline. */
export function onCallSucceeded(state: OnlineState, at: number): OnlineState {
  const settled = settleOnline(state, at);
  const wasOffline = !settled.browserOnline || settled.offline;
  const cleared: OnlineState = {
    ...settled,
    browserOnline: true,
    offline: false,
    failures: 0,
    firstFailureAt: null,
    lastFailureAt: null,
  };
  return wasOffline ? { ...cleared, backUntil: at + BACK_FOR_MS } : cleared;
}

/** A call could not reach the server: one failure waits, a second (or three seconds) is offline. */
export function onCallFailed(state: OnlineState, at: number): OnlineState {
  const settled = settleOnline(state, at);
  if (!settled.browserOnline || settled.offline) return settled;

  // A failed call ends the good news of "back"; the no-flicker rule below still applies.
  const base = settled.backUntil !== null ? { ...settled, backUntil: null } : settled;
  const sameWave =
    base.failures > 0 &&
    base.lastFailureAt !== null &&
    at - base.lastFailureAt < FAILURE_BURST_MS;
  if (sameWave) {
    return { ...base, lastFailureAt: Math.max(base.lastFailureAt ?? at, at) };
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
    firstFailureAt: at,
    lastFailureAt: at,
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
export function onlineLine(phase: OnlinePhase): string | null {
  if (phase === "offline") return OFFLINE_WORDS;
  if (phase === "back") return BACK_WORDS;
  return null;
}
