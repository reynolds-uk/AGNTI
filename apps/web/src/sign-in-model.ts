// What the sign-in screen says when a try fails, and when the Sign in button is off.

export const WRONG_CODE_LINE = "That code isn't right. Check it and try again.";
export const TOO_MANY_LINE = "Too many tries. Wait a minute, then try again.";
export const UNREACHABLE_LINE = "Can't reach your AGNTI. Check you're on your private network.";
export const OTHER_LINE = "Sign-in didn't work. Try again.";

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
}

function waitFromText(text: string | null | undefined): number | null {
  if (!text) return null;
  const seconds = /\bwait(?:\s+for)?\s+(\d+)\s*(?:s|sec|secs|second|seconds)\b/i.exec(text);
  if (seconds) {
    const n = Number(seconds[1]);
    return Number.isFinite(n) && n > 0 ? n : null;
  }
  const minutes = /\bwait(?:\s+for)?\s+(\d+)\s*(?:m|min|mins|minute|minutes)\b/i.exec(text);
  if (minutes) {
    const n = Number(minutes[1]);
    return Number.isFinite(n) && n > 0 ? n * 60 : null;
  }
  if (/\bwait(?:\s+for)?\s+a\s+(?:second|sec|s)\b/i.test(text)) return 1;
  if (/\bwait(?:\s+for)?\s+a\s+(?:minute|min|m)\b/i.test(text)) return 60;
  return null;
}

function waitFromReply(reply: SignInReply): number | null {
  const raw = reply.retryAfter;
  if (typeof raw === "number") {
    return Number.isFinite(raw) && raw > 0 ? raw : null;
  }
  if (typeof raw === "string") {
    const text = raw.trim();
    if (/^\d+(?:\.\d+)?$/.test(text)) {
      const n = Number(text);
      return Number.isFinite(n) && n > 0 ? n : null;
    }
    return waitFromText(text);
  }
  return null;
}

function waitWords(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds) || seconds <= 0) return "a minute";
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
  return entry.busy || entry.code.trim() === "";
}

export function signInDisabledReason(entry: SignInEntry): string | null {
  if (entry.busy) return "Signing in. Wait for this try to finish.";
  if (entry.code.trim() === "") return "Enter the sign-in code first.";
  return null;
}
