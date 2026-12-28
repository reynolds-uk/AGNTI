// One timing rule for skeletons: show nothing for the first 150 ms, and once
// a skeleton shows keep it at least 300 ms. Pure, on a clock passed in.

export const LOADING_DELAY_MS = 150;
export const LOADING_HOLD_MS = 300;

export type LoadingPhase = "idle" | "waiting" | "showing" | "holding";

export interface LoadingState {
  phase: LoadingPhase;
  /** Waiting: when loading started. Showing or holding: when the skeleton showed. */
  since: number;
}

export type LoadingEvent =
  | { type: "start"; at: number }
  | { type: "done"; at: number }
  | { type: "tick"; at: number };

export function initialLoading(): LoadingState {
  return { phase: "idle", since: 0 };
}

function eventTime(state: LoadingState, event: LoadingEvent): number {
  if (!Number.isFinite(event.at) || event.at < state.since) return state.since;
  return event.at;
}

export function loadingStep(state: LoadingState, event: LoadingEvent): LoadingState {
  const at = eventTime(state, event);

  switch (event.type) {
    case "start": {
      if (state.phase === "idle") return { phase: "waiting", since: at };
      if (state.phase === "holding") return { phase: "showing", since: state.since };
      return state;
    }

    case "done": {
      if (state.phase === "waiting") return { phase: "idle", since: at };
      if (state.phase === "showing") {
        if (at - state.since < LOADING_HOLD_MS) {
          return { phase: "holding", since: state.since };
        }
        return { phase: "idle", since: at };
      }
      return state;
    }

    case "tick": {
      if (state.phase === "waiting" && at - state.since >= LOADING_DELAY_MS) {
        return { phase: "showing", since: at };
      }
      if (state.phase === "holding" && at - state.since >= LOADING_HOLD_MS) {
        return { phase: "idle", since: at };
      }
      return state;
    }
  }
}

export function showsSkeleton(state: LoadingState): boolean {
  return state.phase === "showing" || state.phase === "holding";
}

export function nextWake(state: LoadingState): number | null {
  if (state.phase === "waiting") return state.since + LOADING_DELAY_MS;
  if (state.phase === "holding") return state.since + LOADING_HOLD_MS;
  return null;
}
