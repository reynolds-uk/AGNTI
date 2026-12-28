// One place for copying text and showing whether it worked.
import { useCallback, useEffect, useRef, useState } from "react";

export type CopyState = "idle" | "copied" | "failed";

/** How long a button says Copied or Could not copy before returning to rest. */
export const COPY_DONE_MS = 2000;
export const COPY_FAIL_MS = 4000;

export const COPY_LABEL = "Copy";
export const COPIED_LABEL = "Copied";
export const COPY_FAILED_LABEL = "Could not copy";

/** Copies text and answers whether it worked. Never throws. */
export async function copyText(text: string): Promise<boolean> {
  if (typeof text !== "string" || text === "") return false;
  try {
    if (typeof navigator === "undefined" || typeof navigator.clipboard?.writeText !== "function") {
      return false;
    }
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export function copyLabel(state: CopyState, rest: string = COPY_LABEL): string {
  if (state === "copied") return COPIED_LABEL;
  if (state === "failed") return COPY_FAILED_LABEL;
  return rest;
}

export function copyAnnouncement(state: CopyState): string {
  if (state === "copied") return `${COPIED_LABEL}.`;
  if (state === "failed") return `${COPY_FAILED_LABEL}.`;
  return "";
}

/** The state of a copy button: its words, its live-region words and the copy action. */
export function useCopyButton(restLabel: string = COPY_LABEL) {
  const [state, setState] = useState<CopyState>("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  const copy = useCallback(async (text: string) => {
    if (timer.current) clearTimeout(timer.current);
    const ok = await copyText(text);
    if (!alive.current) return ok;
    setState(ok ? "copied" : "failed");
    timer.current = setTimeout(() => {
      timer.current = null;
      if (alive.current) setState("idle");
    }, ok ? COPY_DONE_MS : COPY_FAIL_MS);
    return ok;
  }, []);

  return {
    state,
    label: copyLabel(state, restLabel),
    announcement: copyAnnouncement(state),
    copy,
  };
}
