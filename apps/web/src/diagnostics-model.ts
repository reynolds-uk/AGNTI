// T48-05: the pure model for the "Copy diagnostics" button and its announced result.
import { signedOut } from "./signed-out.ts";

export type DiagnosticsFetch = (url: string, init: RequestInit) => Promise<Response>;

export type DiagnosticsState = "idle" | "busy" | "copied" | "failed";

export const DIAGNOSTICS_COPY_LABEL = "Copy diagnostics";
export const DIAGNOSTICS_COPIED_LABEL = "Copied";
export const DIAGNOSTICS_FAILED_LABEL = "Couldn't copy";
export const DIAGNOSTICS_COPIED_ANNOUNCEMENT = "Copied.";
export const DIAGNOSTICS_FAILED_ANNOUNCEMENT = "Couldn't copy.";
export const DIAGNOSTICS_OFFLINE_WHY = "You're offline";
export const DIAGNOSTICS_BUSY_WHY = "Wait for the summary to be copied.";
export const DIAGNOSTICS_REFUSED = "The diagnostics summary could not be read.";
export const DIAGNOSTICS_SIGNED_OUT = "You're signed out. Sign in again to continue.";
/** How long the button says Copied or Couldn't copy before returning to Copy diagnostics. */
export const DIAGNOSTICS_WORDS_MS = 2000;

export interface DiagnosticsSurfaceInput {
  online: boolean;
  busy: boolean;
  state: DiagnosticsState;
}

/** GETs the diagnostics summary as plain text; 401 signs out and any failure gives a plain error. */
export async function readDiagnostics(fetchFn: DiagnosticsFetch = fetch): Promise<string> {
  const res = await fetchFn("/api/system/diagnostics", {
    method: "GET",
    credentials: "same-origin",
  });
  if (res.status === 401) {
    signedOut();
    throw new Error(DIAGNOSTICS_SIGNED_OUT);
  }
  if (!res.ok) throw new Error(DIAGNOSTICS_REFUSED);
  const text = await res.text();
  if (text.trim() === "") throw new Error(DIAGNOSTICS_REFUSED);
  return text;
}

export interface DiagnosticsSurface {
  buttonLabel: string;
  announcement: string;
  disabled: boolean;
  waiting: boolean;
  why: string | null;
}

/** The state after a copy attempt. */
export function diagnosticsStateAfterCopy(ok: boolean): "copied" | "failed" {
  return ok ? "copied" : "failed";
}

/** The button's words: Copy diagnostics at rest, Copied or Couldn't copy after a try. */
export function diagnosticsLabel(state: DiagnosticsState): string {
  if (state === "copied") return DIAGNOSTICS_COPIED_LABEL;
  if (state === "failed") return DIAGNOSTICS_FAILED_LABEL;
  return DIAGNOSTICS_COPY_LABEL;
}

/** What the live region says after a copy: "" at rest, "Copied." or "Couldn't copy.". */
export function diagnosticsAnnouncement(state: DiagnosticsState): string {
  if (state === "copied") return DIAGNOSTICS_COPIED_ANNOUNCEMENT;
  if (state === "failed") return DIAGNOSTICS_FAILED_ANNOUNCEMENT;
  return "";
}

/** The button's words, announcement and disabled or waiting flags. Offline and busy win. */
export function diagnosticsSurface(input: DiagnosticsSurfaceInput): DiagnosticsSurface {
  const raw: Partial<DiagnosticsSurfaceInput> =
    input !== null && typeof input === "object" && !Array.isArray(input) ? input : {};
  const state: DiagnosticsState = raw.state ?? "idle";
  if (raw.online !== true) {
    return {
      buttonLabel: DIAGNOSTICS_COPY_LABEL,
      announcement: "",
      disabled: true,
      waiting: false,
      why: DIAGNOSTICS_OFFLINE_WHY,
    };
  }
  if (raw.busy === true || state === "busy") {
    return {
      buttonLabel: DIAGNOSTICS_COPY_LABEL,
      announcement: "",
      disabled: true,
      waiting: true,
      why: DIAGNOSTICS_BUSY_WHY,
    };
  }
  return {
    buttonLabel: diagnosticsLabel(state),
    announcement: diagnosticsAnnouncement(state),
    disabled: false,
    waiting: false,
    why: null,
  };
}

/** Returns to Copy diagnostics once the result words have been shown long enough. */
export function diagnosticsStateAfterWait(state: DiagnosticsState, elapsedMs: number): DiagnosticsState {
  if ((state === "copied" || state === "failed") && elapsedMs >= DIAGNOSTICS_WORDS_MS) return "idle";
  return state;
}
