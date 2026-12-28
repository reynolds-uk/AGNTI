// Whether a screen should show its skeleton now, following loading-model's rule.
import { useEffect, useRef, useState } from "react";
import {
  initialLoading,
  loadingStep,
  nextWake,
  showsSkeleton,
} from "./loading-model.ts";
import type { LoadingEvent, LoadingState } from "./loading-model.ts";

export function useShownLoading(loading: boolean): boolean {
  const [shown, setShown] = useState(false);
  const state = useRef<LoadingState>(initialLoading());

  useEffect(() => {
    let timer: number | undefined;

    const clear = () => {
      if (timer !== undefined) {
        window.clearTimeout(timer);
        timer = undefined;
      }
    };

    const apply = (event: LoadingEvent) => {
      const next = loadingStep(state.current, event);
      if (next === state.current) return;
      state.current = next;
      setShown(showsSkeleton(next));
    };

    const schedule = () => {
      clear();
      const wake = nextWake(state.current);
      if (wake === null) return;
      const wait = Math.max(0, wake - Date.now());
      timer = window.setTimeout(() => {
        timer = undefined;
        apply({ type: "tick", at: Math.max(Date.now(), wake) });
        schedule();
      }, wait);
    };

    apply({ type: loading ? "start" : "done", at: Date.now() });
    schedule();

    return clear;
  }, [loading]);

  return shown;
}
