// What is being worked on, read once for the whole app: the side bar, Today and Work all show the same, and it moves while
// something is being done.
import { useEffect, useState, useSyncExternalStore } from "react";
import { api } from "./api.ts";
import type { WorkDo, WorkItem, WorkView } from "../../../packages/shared/src/work-item.ts";
import { ended } from "./work-list-model.ts";

const LOOK_MS = 2_500;
const REST_MS = 20_000;
interface Snap { view: WorkView | null; /** When it was read, on this device's clock. */ at: number; lost: string | null; busy: ReadonlySet<string> }
let snap: Snap = { view: null, at: 0, lost: null, busy: new Set() };
const heard = new Set<() => void>();
const enders = new Set<(items: WorkItem[]) => void>();
const set = (more: Partial<Snap>): void => { snap = { ...snap, ...more }; for (const h of heard) h(); };
let reading: Promise<void> | null = null;
/** Counts what was done, so that a reading that was on its way before it is not taken for the newest. */
let turn = 0;

function take(view: WorkView): void {
  const over = snap.view === null ? [] : ended(snap.view.items, view.items);
  set({ view, at: Date.now(), lost: null });
  if (over.length > 0) for (const e of enders) e(over);
}

/** Reads the list anew. Called also when something was started elsewhere in the app. */
export function lookAtWork(): Promise<void> {
  if (reading !== null) return reading;
  const mine = turn;
  reading = api.work().then((v) => { if (mine === turn) take(v); }).catch((e: unknown) => { if (mine === turn) set({ lost: e instanceof Error && e.message !== "" ? e.message : "The work could not be read." }); }).finally(() => { reading = null; if (mine !== turn) void lookAtWork(); });
  return reading;
}

/** Does something and shows at once how things stand. Throws what went wrong, in words. */
async function doing(key: string, call: () => Promise<WorkView>): Promise<void> {
  if (snap.busy.has(key)) return;
  set({ busy: new Set([...snap.busy, key]) });
  turn += 1;
  try { const v = await call(); turn += 1; take(v); } catch (e) { void lookAtWork(); throw e; } finally { set({ busy: new Set([...snap.busy].filter((k) => k !== key)) }); }
}
export const doWork = (key: string, what: WorkDo, words?: string): Promise<void> => doing(key, () => api.workDo(key, what, words));
export const moveWork = (key: string, before: string | null): Promise<void> => doing(key, () => api.workMove(key, before));
export const holdWork = (held: boolean): Promise<void> => doing("all", () => api.workHold(held));

const live = (v: WorkView | null): boolean => v !== null && v.items.some((i) => i.state === "working");
/** Kept running by the shell for as long as somebody is signed in. */
export function useWorkWatch(on: boolean, onEnded: (items: WorkItem[]) => void): void {
  const working = live(useWork().view);
  useEffect(() => {
    if (!on) { set({ view: null, lost: null }); return; }
    void lookAtWork();
    const back = (): void => { if (!document.hidden) void lookAtWork(); };
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, [on]);
  useEffect(() => {
    if (!on) return;
    const timer = setInterval(() => { if (!document.hidden) void lookAtWork(); }, working ? LOOK_MS : REST_MS);
    return () => clearInterval(timer);
  }, [on, working]);
  useEffect(() => { enders.add(onEnded); return () => { enders.delete(onEnded); }; });
}

const listen = (h: () => void): (() => void) => { heard.add(h); return () => { heard.delete(h); }; };
export const useWork = (): Snap => useSyncExternalStore(listen, () => snap, () => snap);

/** Seconds that go by on the screen between two readings. */
export function useSince(at: number, on: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { if (!on) return; setNow(Date.now()); const t = setInterval(() => setNow(Date.now()), 1_000); return () => clearInterval(t); }, [on, at]);
  return Math.max(0, (now - at) / 1000);
}
