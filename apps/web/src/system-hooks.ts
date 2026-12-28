// Data hooks for the System screen: fetching and refreshing the status, apart from how it is drawn.
import { useCallback, useEffect, useRef, useState } from "react";
import { getSystem } from "./system-api.ts";
import type { PaletteSetting } from "./palette-model.ts";
import { systemNeedsLook, systemView } from "./system-model.ts";
import type { SystemReply, SystemView } from "./system-model.ts";
import {
  attentionAbandon,
  attentionDue,
  attentionFinish,
  attentionStart,
  attentionWaitMs,
  changedRows,
  initialAttention,
  initialPulse,
  pulseClosed,
  pulseFinish,
  pulseStart,
  pulseVisible,
  pulseWaitMs,
} from "./system-pulse-model.ts";
import type { AttentionState, PulseState } from "./system-pulse-model.ts";

const ERROR_FALLBACK = "The system status could not be loaded.";

export interface SystemLoad {
  reply: SystemReply | null;
  loading: boolean;
  error: string | null;
  lastCheckedAt: number | null;
  changedKeys: string[];
  reload: () => Promise<void>;
}

function paletteSettingOf(raw: unknown): PaletteSetting | null {
  if (typeof raw !== "object" || raw === null) return null;
  const value = raw as { name?: unknown; label?: unknown; livesIn?: unknown; editable?: unknown };
  if (typeof value.name !== "string" || value.name === "") return null;
  if (value.livesIn !== "app" && value.livesIn !== "file") return null;
  if (typeof value.editable !== "boolean") return null;
  return {
    name: value.name,
    label: typeof value.label === "string" ? value.label : null,
    livesIn: value.livesIn,
    editable: value.editable,
  };
}

function settingsListOf(reply: unknown): readonly unknown[] {
  if (typeof reply !== "object" || reply === null) return [];
  const settings = (reply as { settings?: unknown }).settings;
  return Array.isArray(settings) ? settings : [];
}

export interface PaletteSettingsLoader {
  load: () => Promise<readonly PaletteSetting[]>;
}

/** One loader asks for the settings once, keeps them while the app is open and never reports an error. */
export function paletteSettingsLoader(read: () => Promise<unknown> = getSystem): PaletteSettingsLoader {
  let outcome: readonly PaletteSetting[] | null = null;
  let inFlight: Promise<readonly PaletteSetting[]> | null = null;
  const empty: readonly PaletteSetting[] = [];
  const load = (): Promise<readonly PaletteSetting[]> => {
    if (outcome !== null) return Promise.resolve(outcome);
    if (inFlight !== null) return inFlight;
    inFlight = Promise.resolve()
      .then(read)
      .then((reply) => {
        const settings: PaletteSetting[] = [];
        for (const raw of settingsListOf(reply)) {
          const setting = paletteSettingOf(raw);
          if (setting !== null) settings.push(setting);
        }
        outcome = settings;
        return settings;
      })
      .catch(() => {
        outcome = empty;
        return empty;
      })
      .finally(() => {
        inFlight = null;
      });
    return inFlight;
  };
  return { load };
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
  const [reply, setReply] = useState<SystemReply | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastCheckedAt, setLastCheckedAt] = useState<number | null>(null);
  const [changedKeys, setChangedKeys] = useState<string[]>([]);
  const pulse = useRef<PulseState>(initialPulse(true, pageVisible()));
  const previousRows = useRef<SystemView["rows"] | null>(null);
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
      setReply(null);
      setChangedKeys([]);
    }
    try {
      const next = await getSystem();
      if (!mounted.current) return;
      const now = Date.now();
      const rows = systemView(next, new Date(now)).rows;
      const changed = changedRows(previousRows.current, rows);
      previousRows.current = rows;
      pulse.current = pulseFinish(pulse.current, now, true);
      setReply(next);
      setError(null);
      setLoading(false);
      setLastCheckedAt(pulse.current.lastCheckedAt);
      setChangedKeys(changed);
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
    previousRows.current = null;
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

  return { reply, loading, error, lastCheckedAt, changedKeys, reload };
}

/** Whether the status has a known problem, read at most once a minute and never blocking a screen. */
export function useAccountAttention(active: boolean): boolean {
  const [problem, setProblem] = useState(false);
  const state = useRef<AttentionState>(initialAttention());

  useEffect(() => {
    if (!active) return;
    let live = true;
    let timer: number | undefined;
    const clear = () => {
      if (timer !== undefined) {
        window.clearTimeout(timer);
        timer = undefined;
      }
    };
    const schedule = () => {
      clear();
      if (!live || !pageVisible()) return;
      const wait = attentionWaitMs(state.current, Date.now());
      if (wait === null) return;
      timer = window.setTimeout(() => {
        timer = undefined;
        void read();
      }, wait);
    };
    const read = async () => {
      if (!live || !pageVisible() || !attentionDue(state.current, Date.now())) return;
      state.current = attentionStart(state.current, Date.now());
      try {
        const next = await getSystem();
        if (!live) return;
        const problemNow = systemNeedsLook(systemView(next, new Date()).rows);
        state.current = attentionFinish(state.current, Date.now(), problemNow, true);
        setProblem(problemNow);
      } catch {
        if (!live) return;
        state.current = attentionFinish(state.current, Date.now(), false, false);
      }
      schedule();
    };
    const onVisibility = () => {
      if (!pageVisible()) clear();
      else schedule();
    };
    document.addEventListener("visibilitychange", onVisibility);
    schedule();
    return () => {
      live = false;
      clear();
      state.current = attentionAbandon(state.current);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [active]);

  return problem;
}
