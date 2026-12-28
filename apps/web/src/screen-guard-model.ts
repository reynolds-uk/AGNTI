// The pure model behind the screen guard: its plain words and the two state moves.
export const SCREEN_GUARD_TITLE = "This screen couldn't be drawn";
export const SCREEN_GUARD_BODY = "Something in this screen broke while it was being drawn. Your record is still safe.";
export const SCREEN_GUARD_TRY_AGAIN = "Try again";
export const SCREEN_GUARD_GO_TODAY = "Go to Today";

export interface ScreenGuardStatus {
  /** True while the panel stands in the screen's place. */
  failed: boolean;
  /** Counts retries so each Try again mounts the screen afresh. */
  attempt: number;
}

export const SCREEN_GUARD_START: ScreenGuardStatus = { failed: false, attempt: 0 };

export interface ScreenGuardView {
  title: string;
  body: string;
  tryAgainLabel: string;
  goTodayLabel: string;
}

/** The calm panel's words: never the raw error's words. */
export function screenGuardView(_cause?: unknown): ScreenGuardView {
  return {
    title: SCREEN_GUARD_TITLE,
    body: SCREEN_GUARD_BODY,
    tryAgainLabel: SCREEN_GUARD_TRY_AGAIN,
    goTodayLabel: SCREEN_GUARD_GO_TODAY,
  };
}

/** The patch React merges when a screen throws while drawing. */
export function screenGuardFailed(): { failed: true } {
  return { failed: true };
}

/** Clears the panel and counts a fresh attempt so Try again draws the screen again. */
export function screenGuardRetry(status: ScreenGuardStatus = SCREEN_GUARD_START): ScreenGuardStatus {
  return { failed: false, attempt: status.attempt + 1 };
}
