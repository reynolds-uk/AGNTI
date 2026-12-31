// What the sign-in screen says when a try fails, and when the Sign in button is off.

export const WRONG_CODE_LINE = "That code isn't right. Check it and try again.";
export const TOO_MANY_LINE = "Too many tries. Wait a minute, then try again.";
export const UNREACHABLE_LINE = "Can't reach your AGNTI. Check you're on your private network.";
export const OTHER_LINE = "Sign-in didn't work. Try again.";

export const PASSKEY_FAILED_LINE = "That didn't work. Try again, or type a code.";
export const SIGN_IN_TITLE = "Sign in";
export const SIGN_IN_USE_CODE = "Type a code instead";
/** Where a code is to be had: the quick way first. */
export const SIGN_IN_WAYS = [
  "Just installed: it is on the clipboard of the computer AGNTI runs on. Paste it above, before you copy anything else.",
  "On a device that is signed in: open Account, then Sign in another device.",
] as const;
/** The line for Terminal, which is shown whole on the computer itself. Elsewhere nobody is told where AGNTI's folder is. */
export const signInAgain = (setup: string | null): { words: string; line: string } => (setup === null
  ? { words: "On the computer AGNTI runs on: in Terminal, in AGNTI's own folder, this puts it on the clipboard again.", line: "./setup code" }
  : { words: "Copied something else since? In Terminal, this puts it on the clipboard again.", line: `${setup} code` });

/** What to say when Face ID did not sign in, or null when the owner put it away himself. */
export function passkeyFailure(error: unknown): string | null {
  if (error instanceof Error && error.message === "cancelled") return null;
  const status = (error as { status?: unknown } | null)?.status;
  if (status === 429) return tooManyWords(null);
  return typeof status === "number" || error instanceof DOMException ? PASSKEY_FAILED_LINE : UNREACHABLE_LINE;
}

export const SIGN_IN_BUTTON_LABEL = "Sign in";
export const SIGN_IN_HINT_ID = "sign-in-hint";
export const SIGN_IN_LOADING_LABEL = "Signing in";
export const SIGN_IN_OFFLINE_TITLE = "You're offline";
export const SIGN_IN_OFFLINE_BODY = "Sign-in can't be tried until you're back online.";
export const SIGN_IN_OFFLINE_WHY = "You're offline";
export const SIGN_IN_BUSY_WHY = "Signing in. Wait for this try to finish.";
export const SIGN_IN_EMPTY_WHY = "Enter the sign-in code first.";

export type SignInFailureKind = "wrong-code" | "too-many" | "unreachable" | "other";

export interface SignInFailure {
  kind: SignInFailureKind;
  words: string;
  /** Clear the code field only when the server says the code itself is wrong. */
  clearCode: boolean;
}

export interface SignInReply {
  status: number;
  error?: string | null;
  retryAfter?: number | string | null;
}

export interface SignInEntry {
  code: string;
  busy: boolean;
  online?: boolean;
}

/** The server only asks for a minute; a longer wait is not a real wait and is ignored like zero. */
const MAX_WAIT_SECONDS = 60 * 60;

function validWait(seconds: number): number | null {
  return Number.isFinite(seconds) && seconds > 0 && seconds <= MAX_WAIT_SECONDS ? seconds : null;
}

function waitFromText(text: unknown): number | null {
  if (typeof text !== "string" || !text) return null;
  const seconds = /\bwait(?:\s+for)?\s+(\d+)\s*(?:s|sec|secs|second|seconds)\b/i.exec(text);
  if (seconds) return validWait(Number(seconds[1]));
  const minutes = /\bwait(?:\s+for)?\s+(\d+)\s*(?:m|min|mins|minute|minutes)\b/i.exec(text);
  if (minutes) return validWait(Number(minutes[1]) * 60);
  if (/\bwait(?:\s+for)?\s+a\s+(?:second|sec|s)\b/i.test(text)) return 1;
  if (/\bwait(?:\s+for)?\s+a\s+(?:minute|min|m)\b/i.test(text)) return 60;
  return null;
}

function waitFromReply(reply: SignInReply): number | null {
  const raw = reply.retryAfter;
  if (typeof raw === "number") return validWait(raw);
  if (typeof raw === "string") {
    const text = raw.trim();
    if (/^\d+(?:\.\d+)?$/.test(text)) return validWait(Number(text));
    return waitFromText(text);
  }
  return null;
}

function waitWords(seconds: number | null): string {
  if (seconds === null || validWait(seconds) === null) return "a minute";
  const whole = Math.ceil(seconds);
  if (whole === 60) return "a minute";
  if (whole % 60 === 0) {
    const minutes = whole / 60;
    return `${minutes} ${minutes === 1 ? "minute" : "minutes"}`;
  }
  return `${whole} ${whole === 1 ? "second" : "seconds"}`;
}

export function tooManyWords(waitSeconds: number | null = null): string {
  return `Too many tries. Wait ${waitWords(waitSeconds)}, then try again.`;
}

export function signInReplyFailure(reply: SignInReply): SignInFailure {
  if (typeof reply !== "object" || reply === null) {
    return { kind: "other", words: OTHER_LINE, clearCode: false };
  }
  if (reply.status === 401) {
    return { kind: "wrong-code", words: WRONG_CODE_LINE, clearCode: true };
  }
  if (reply.status === 429) {
    const wait = waitFromReply(reply) ?? waitFromText(reply.error);
    return { kind: "too-many", words: tooManyWords(wait), clearCode: false };
  }
  return { kind: "other", words: OTHER_LINE, clearCode: false };
}

export function signInFailure(error: unknown): SignInFailure {
  if (typeof error === "object" && error !== null) {
    const record = error as {
      status?: unknown;
      message?: unknown;
      error?: unknown;
      retryAfter?: unknown;
      retryAfterSeconds?: unknown;
    };
    if (typeof record.status === "number" && Number.isFinite(record.status)) {
      const detail =
        typeof record.error === "string"
          ? record.error
          : typeof record.message === "string"
            ? record.message
            : null;
      const retryAfter = record.retryAfter ?? record.retryAfterSeconds ?? null;
      return signInReplyFailure({
        status: record.status,
        error: detail,
        retryAfter: typeof retryAfter === "number" || typeof retryAfter === "string" ? retryAfter : null,
      });
    }
  }
  return { kind: "unreachable", words: UNREACHABLE_LINE, clearCode: false };
}

export function signInButtonDisabled(entry: SignInEntry): boolean {
  return entry.online === false || entry.busy || entry.code.trim() === "";
}

export function signInDisabledReason(entry: SignInEntry): string | null {
  if (entry.online === false) return SIGN_IN_OFFLINE_WHY;
  if (entry.busy) return SIGN_IN_BUSY_WHY;
  if (entry.code.trim() === "") return SIGN_IN_EMPTY_WHY;
  return null;
}

export interface SignInSurfaceInput {
  online: boolean;
  code: string;
  busy: boolean;
  failure: SignInFailure | null;
}

export type SignInSurfaceState =
  | { kind: "offline"; title: string; body: string; why: string }
  | { kind: "loading"; label: string; why: string }
  | { kind: "error"; failure: SignInFailure; why: string | null }
  | { kind: "empty"; why: string }
  | { kind: "ready"; why: null };

/** Which designed state the sign-in screen is in for any input. */
export function signInSurface(input: SignInSurfaceInput): SignInSurfaceState {
  if (!input.online) {
    return {
      kind: "offline",
      title: SIGN_IN_OFFLINE_TITLE,
      body: SIGN_IN_OFFLINE_BODY,
      why: SIGN_IN_OFFLINE_WHY,
    };
  }
  if (input.busy) {
    return { kind: "loading", label: SIGN_IN_LOADING_LABEL, why: SIGN_IN_BUSY_WHY };
  }
  const why = signInDisabledReason({ code: input.code, busy: false, online: true });
  if (input.failure !== null) {
    return { kind: "error", failure: input.failure, why };
  }
  if (why !== null) return { kind: "empty", why };
  return { kind: "ready", why: null };
}

export interface SignInButtonView {
  label: string;
  hint: string | null;
  describedBy: string | undefined;
  waiting: boolean;
  disabled: boolean;
}

/** The Sign in button's words, its hint while it cannot be used, and the tie between them. */
export function signInButton(state: SignInSurfaceState): SignInButtonView {
  const hint = state.kind === "ready" ? null : state.why;
  return {
    label: SIGN_IN_BUTTON_LABEL,
    hint,
    describedBy: hint === null ? undefined : SIGN_IN_HINT_ID,
    waiting: state.kind === "loading",
    disabled: hint !== null,
  };
}

/** The short announcement for the screen's live region when its state changes. */
export function signInAnnouncement(state: SignInSurfaceState): string {
  switch (state.kind) {
    case "loading":
      return state.label;
    case "offline":
      return `${state.title}.`;
    case "error":
    case "empty":
    case "ready":
      return "";
  }
}
