// Where this device stands with notices, read from AGNTI and from the browser together, and turning them on and off.
import { useEffect, useRef, useState } from "react";
import { api } from "./api.ts";
import { noticesHere, turnNoticesOff, turnNoticesOn } from "./phone-notices-here.ts";
import { NOTICES_ENDED, noticesState } from "./phone-notices-model.ts";
import type { NoticesHere, NoticesState, NoticesView } from "./phone-notices-model.ts";

export interface Notices {
  view: NoticesView | null; state: NoticesState | null; lost: string | null;
  busy: boolean; failed: string | null; look: () => void; turn: (on: boolean) => void;
}

const words = (e: unknown, other: string): string => (e instanceof Error && e.message !== "" ? e.message : other);

export function useNotices(watching = true, onChanged?: () => void): Notices {
  const [read, setRead] = useState<{ view: NoticesView; here: NoticesHere } | null>(null);
  const [lost, setLost] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const live = useRef(true);
  const wasOn = useRef(false);
  const took = (view: NoticesView, here: NoticesHere): void => { wasOn.current = view.on; setRead({ view, here }); };
  const look = (): void => {
    void Promise.all([api.notices(), noticesHere()])
      .then(([view, here]) => { if (!live.current) return; if (wasOn.current && !view.on) setFailed(NOTICES_ENDED); took(view, here); setLost(null); })
      .catch((e: unknown) => { if (live.current) setLost(words(e, "It could not be read whether notices are on.")); });
  };
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  useEffect(() => {
    if (!watching) return;
    look();
    // Back from the phone's settings, where they may have been allowed.
    const back = (): void => { if (!document.hidden) look(); };
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, [watching]);
  const turn = (on: boolean): void => {
    if (busy || read === null) return;
    setBusy(true);
    setFailed(null);
    // The browser is asked here and now, before anything is waited for.
    void (on ? turnNoticesOn(read.view) : turnNoticesOff())
      .then(async (view) => { const here = await noticesHere(); if (live.current) took(view, here); onChanged?.(); })
      .catch(async (e: unknown) => {
        const here = await noticesHere().catch(() => read.here);
        if (!live.current) return;
        setRead({ view: read.view, here });
        // Refused for good is said by the state, with how to undo it.
        if (here.permission !== "denied") setFailed(words(e, "That did not work. Try again."));
      })
      .finally(() => { if (live.current) setBusy(false); });
  };
  return { view: read?.view ?? null, state: read === null ? null : noticesState(read.view, read.here), lost, busy, failed, look, turn };
}
