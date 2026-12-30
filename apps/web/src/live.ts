// Wires the pure live-model timing to React, the browser's clock, visibility and online state.
import { useCallback, useEffect, useRef, useState } from "react";
import {
  addedKeys,
  initialLive,
  liveActive,
  liveFinish,
  liveOnline,
  liveStart,
  liveVisible,
  liveWaitMs,
  updatedWords,
} from "./live-model.ts";
import type { LiveState } from "./live-model.ts";

export const LIVE_WORDS_TICK_MS = 1_000;

/** Said by the shell when AGNTI answers again after it could not be reached: whatever waits longer after each failure looks at once. */
const BACK = "agnti:back";
export const saidBack = (): void => { window.dispatchEvent(new Event(BACK)); };

function pageVisible(): boolean {
  return typeof document === "undefined" || document.visibilityState !== "hidden";
}

function errorText(cause: unknown, fallback: string): string {
  return cause instanceof Error && cause.message ? cause.message : fallback;
}

export interface UseLiveOptions<T> {
  read: () => Promise<T>;
  keys?: (data: T) => readonly string[];
  active?: boolean;
  online?: boolean;
  errorFallback?: string;
}

export interface UseLiveResult<T> {
  data: T | null;
  error: string | null;
  loading: boolean;
  lastReadAt: number | null;
  newKeys: readonly string[];
  reload: () => Promise<void>;
}

export function useLive<T>({
  read,
  keys,
  active = true,
  online = true,
  errorFallback = "The answer from AGNTI could not be read. Try again.",
}: UseLiveOptions<T>): UseLiveResult<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [lastReadAt, setLastReadAt] = useState<number | null>(null);
  const [newKeys, setNewKeys] = useState<readonly string[]>([]);

  const model = useRef<LiveState>(initialLive(active, pageVisible(), online));
  const readRef = useRef(read);
  readRef.current = read;
  const keysRef = useRef(keys);
  keysRef.current = keys;
  const errorFallbackRef = useRef(errorFallback);
  errorFallbackRef.current = errorFallback;
  const dataRef = useRef<T | null>(null);
  const previousKeys = useRef<readonly string[] | null>(null);
  const mounted = useRef(true);
  const timer = useRef<number | undefined>(undefined);
  const inFlight = useRef<Promise<void> | null>(null);
  const attemptRef = useRef<(manual: boolean) => Promise<void>>(async () => {});

  const clearTimer = useCallback(() => {
    if (timer.current !== undefined) {
      window.clearTimeout(timer.current);
      timer.current = undefined;
    }
  }, []);

  const schedule = useCallback(() => {
    clearTimer();
    if (!mounted.current) return;
    const visible = pageVisible();
    if (model.current.visible !== visible) model.current = liveVisible(model.current, visible);
    const wait = liveWaitMs(model.current, Date.now());
    if (wait === null) return;
    timer.current = window.setTimeout(() => {
      timer.current = undefined;
      void attemptRef.current(false);
    }, wait);
  }, [clearTimer]);

  const attempt = useCallback(async (manual: boolean): Promise<void> => {
    if (!mounted.current) return;
    const visible = pageVisible();
    if (model.current.visible !== visible) model.current = liveVisible(model.current, visible);
    if (manual) model.current = { ...model.current, dueNow: true };
    if (model.current.inFlight) {
      const running = inFlight.current;
      if (!manual) return;
      const first = model.current.lastAttemptAt === null;
      if (running) await running;
      if (first) return;
      return attempt(true);
    }
    const started = liveStart(model.current, Date.now());
    if (started === null) return;
    model.current = started;
    clearTimer();
    if (dataRef.current === null) {
      setLoading(true);
      setError(null);
    }
    const run = (async () => {
      try {
        const next = await readRef.current();
        if (!mounted.current) return;
        const now = Date.now();
        model.current = liveFinish(model.current, now, true);
        dataRef.current = next;
        setData(next);
        setError(null);
        setLoading(false);
        setLastReadAt(model.current.lastReadAt);
        const keyList = keysRef.current ? keysRef.current(next) : [];
        const fresh = addedKeys(previousKeys.current, keyList);
        previousKeys.current = keyList;
        setNewKeys(fresh);
      } catch (cause) {
        if (!mounted.current) return;
        model.current = liveFinish(model.current, Date.now(), false);
        if (dataRef.current === null) {
          setError(errorText(cause, errorFallbackRef.current));
          setLoading(false);
        }
      } finally {
        if (mounted.current) {
          inFlight.current = null;
          schedule();
        }
      }
    })();
    inFlight.current = run;
    await run;
  }, [clearTimer, schedule]);
  attemptRef.current = attempt;

  const reload = useCallback(() => attempt(true), [attempt]);

  useEffect(() => {
    mounted.current = true;
    schedule();
    const onVisibility = () => {
      const visible = pageVisible();
      model.current = liveVisible(model.current, visible);
      if (visible) void attempt(false);
      else clearTimer();
    };
    const onBack = (): void => { if (pageVisible() && model.current.active) void attempt(true); };
    if (typeof document !== "undefined") document.addEventListener("visibilitychange", onVisibility);
    if (typeof window !== "undefined") window.addEventListener(BACK, onBack);
    return () => {
      if (typeof window !== "undefined") window.removeEventListener(BACK, onBack);
      mounted.current = false;
      clearTimer();
      if (typeof document !== "undefined") document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [attempt, clearTimer, schedule]);

  useEffect(() => {
    if (model.current.active !== (active === true)) {
      model.current = liveActive(model.current, active);
    }
    if (model.current.online !== (online === true)) {
      model.current = liveOnline(model.current, online);
    }
    if (active && online && pageVisible()) {
      void attempt(false);
      schedule();
    } else {
      clearTimer();
    }
  }, [active, online, attempt, schedule, clearTimer]);

  return { data, error, loading, lastReadAt, newKeys, reload };
}

/** The small header line: "Updated just now", "Updated 2 minutes ago", and it moves with the clock. */
export function useLiveUpdated(lastReadAt: number | null): string | null {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (lastReadAt === null) return;
    setNow(Date.now());
    const tick = () => {
      if (pageVisible()) setNow(Date.now());
    };
    const timer = window.setInterval(tick, LIVE_WORDS_TICK_MS);
    if (typeof document !== "undefined") document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(timer);
      if (typeof document !== "undefined") document.removeEventListener("visibilitychange", tick);
    };
  }, [lastReadAt]);
  return updatedWords(lastReadAt, now);
}
