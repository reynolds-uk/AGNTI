// Data hooks for the System screen: fetching and refreshing the status, apart from how it is drawn.
import { useCallback, useEffect, useRef, useState } from "react";
import { getSystem } from "./system-api.ts";
import { fetchChatStatus } from "./chat-status.ts";
import { useKeptPage } from "./kept-page.ts";
import type { PaletteSetting } from "./palette-model.ts";
import { paletteSettingsLoader } from "./palette-settings-model.ts";
import type { SystemReply } from "./system-model.ts";
import {
  initialPulse,
  pulseClosed,
  pulseFinish,
  pulseStart,
  pulseVisible,
  pulseWaitMs,
} from "./system-pulse-model.ts";
import type { PulseState } from "./system-pulse-model.ts";

const ERROR_FALLBACK = "The system status could not be loaded.";

export interface SystemLoad {
  reply: SystemReply | null;
  loading: boolean;
  error: string | null;
  lastCheckedAt: number | null;
  /** The AI that answers Chat, when it is not the local one. The status knows only of the local one. */
  answers: string | null;
  reload: () => Promise<void>;
}

const paletteSettings = paletteSettingsLoader();

/** The settings the palette may offer by name, without any value. */
export function loadPaletteSettings(): Promise<readonly PaletteSetting[]> {
  return paletteSettings.load();
}

/** Loads the palette's settings when first needed and keeps them while the app is open. */
export function usePaletteSettings(active: boolean): readonly PaletteSetting[] {
  const [settings, setSettings] = useState<readonly PaletteSetting[]>([]);
  useEffect(() => {
    if (!active) return;
    let live = true;
    void loadPaletteSettings().then((next) => {
      if (live) setSettings(next);
    });
    return () => {
      live = false;
    };
  }, [active]);
  return settings;
}

export function pageVisible(): boolean {
  return typeof document === "undefined" || document.visibilityState !== "hidden";
}

function loadError(cause: unknown): string {
  return cause instanceof Error && cause.message ? cause.message : ERROR_FALLBACK;
}

export function useSystem(): SystemLoad {
  const [reply, setReply] = useKeptPage<SystemReply>("system");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastCheckedAt, setLastCheckedAt] = useKeptPage<number>("system at");
  const [answers, setAnswers] = useKeptPage<string>("system answers");
  const pulse = useRef<PulseState>(initialPulse(true, pageVisible()));
  const mounted = useRef(true);
  const timer = useRef<number | undefined>(undefined);
  const readRef = useRef<(initial: boolean, force?: boolean) => Promise<void>>(async () => {});

  const clearTimer = useCallback(() => {
    if (timer.current !== undefined) {
      window.clearTimeout(timer.current);
      timer.current = undefined;
    }
  }, []);

  const schedule = useCallback(() => {
    clearTimer();
    if (!mounted.current) return;
    const wait = pulseWaitMs(pulse.current, Date.now());
    if (wait === null) return;
    timer.current = window.setTimeout(() => {
      timer.current = undefined;
      void readRef.current(false);
    }, wait);
  }, [clearTimer]);

  const read = useCallback(async (initial: boolean, force = false) => {
    if (!mounted.current || !pageVisible()) return;
    const nowStart = Date.now();
    let started: PulseState | null;
    if (force) {
      if (pulse.current.inFlight || !pulse.current.open || !pulse.current.visible) return;
      started = { ...pulse.current, inFlight: true };
    } else {
      started = pulseStart(pulse.current, nowStart);
    }
    if (started === null) return;
    pulse.current = started;
    clearTimer();
    if (initial) {
      setLoading(true);
      setError(null);
    }
    try {
      const [next, chat] = await Promise.all([getSystem(), fetchChatStatus()]);
      if (!mounted.current) return;
      const now = Date.now();
      if (chat.on !== "unknown") setAnswers(chat.on ? chat.ai?.name ?? null : null);
      pulse.current = pulseFinish(pulse.current, now, true);
      setReply(next);
      setError(null);
      setLoading(false);
      setLastCheckedAt(pulse.current.lastCheckedAt);
    } catch (cause) {
      if (!mounted.current) return;
      pulse.current = pulseFinish(pulse.current, Date.now(), false);
      setError(loadError(cause));
      setLoading(false);
    } finally {
      if (mounted.current) schedule();
    }
  }, [clearTimer, schedule]);

  readRef.current = read;

  useEffect(() => {
    mounted.current = true;
    pulse.current = initialPulse(true, pageVisible());
    if (pageVisible()) void read(true);
    const onVisibility = () => {
      const visible = pageVisible();
      pulse.current = pulseVisible(pulse.current, visible);
      if (!visible) clearTimer();
      else schedule();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      mounted.current = false;
      pulse.current = pulseClosed(pulse.current);
      clearTimer();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [clearTimer, read, schedule]);

  const reload = useCallback(async () => {
    await read(true, true);
  }, [read]);

  return { reply, loading, error, lastCheckedAt, answers, reload };
}
