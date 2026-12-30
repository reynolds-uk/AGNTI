// One place for copying text and showing whether it worked.
import { useCallback, useEffect, useRef, useState } from "react";
import {
  COPY_DONE_MS,
  COPY_FAIL_MS,
  COPY_LABEL,
  copyAnnouncement,
  copyLabel,
  copyText,
} from "./copy-words.ts";
import type { CopyState } from "./copy-words.ts";

export {
  COPIED_LABEL,
  COPY_DONE_MS,
  COPY_FAILED_LABEL,
  COPY_FAIL_MS,
  COPY_LABEL,
  copyAnnouncement,
  copyLabel,
  copyText,
} from "./copy-words.ts";
export type { CopyState } from "./copy-words.ts";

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

  const copy = useCallback(async (text: string | Promise<string>) => {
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
