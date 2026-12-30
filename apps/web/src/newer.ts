// AGNTI was updated while this page stayed open, on a phone's Home Screen or in a tab. The page then asks for parts that are
// no longer there, so it is loaded anew: at once when nothing would be lost, and otherwise when the owner goes somewhere else.
import { useEffect } from "react";
import { isNewer } from "./newer-model.ts";
import { pageHolds } from "./typed-words.ts";

/** At most one look a minute, however often the page comes into view. */
export const NEWER_LOOK_MS = 60_000;
const KEY = "agnti:loaded-for";

const mine = (): string | null => {
  const s = typeof document === "undefined" ? null : document.querySelector<HTMLScriptElement>('script[type="module"][src]');
  return s === null ? null : new URL(s.src).pathname;
};

let found: string | null = null;
let looked = 0;
let looking: Promise<string | null> | null = null;
/** Asks for the page itself. `now` looks even when it was looked at just before. */
export function lookForNewer(now = false): Promise<string | null> {
  if (found !== null || (!now && Date.now() - looked < NEWER_LOOK_MS)) return Promise.resolve(found);
  if (looking !== null) return looking;
  looked = Date.now();
  looking = fetch("/", { cache: "no-store", credentials: "same-origin" }).then(async (r) => (r.ok ? isNewer(mine(), await r.text()) : null)).catch(() => null)
    .then((there) => { found = there; return there; }).finally(() => { looking = null; });
  return looking;
}

/** Loads the page anew, once for each version: should that not help, it is not done over and over. */
function load(there: string, to?: string): boolean {
  try {
    if (sessionStorage.getItem(KEY) === there) return false;
    sessionStorage.setItem(KEY, there);
  } catch { return false; }
  if (to === undefined) window.location.reload(); else window.location.assign(to);
  return true;
}

/** Something is typed or added that is only on this page. */
const wouldLose = (): boolean => pageHolds()
  || [...document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("textarea, input:not([type=checkbox], [type=radio], [type=file], [type=time], [type=search], [type=range])")].some((e) => e.value !== "" && !e.readOnly);

/** Nothing would be lost, nothing is open and nothing has the keyboard. */
const calm = (): boolean => {
  const at = document.activeElement;
  return !wouldLose() && document.querySelector("dialog[open], [popover]:popover-open") === null && !(at instanceof HTMLInputElement || at instanceof HTMLTextAreaElement || at instanceof HTMLSelectElement);
};

/** Before going to another page of the app: true when it is loaded from the new version instead. */
export const goesToNewer = (to: string): boolean => found !== null && !wouldLose() && load(found, to);

/** A part of the app could not be loaded. Resolves false when that has another reason, or when words would be lost. */
export async function partIsGone(): Promise<boolean> {
  const there = await lookForNewer(true);
  return there !== null && !wouldLose() && load(there);
}

export function useNewer(): void {
  useEffect(() => {
    const look = (): void => { if (!document.hidden) void lookForNewer().then((there) => { if (there !== null && calm()) load(there); }); };
    document.addEventListener("visibilitychange", look);
    const timer = window.setInterval(look, 5 * NEWER_LOOK_MS);
    return () => { document.removeEventListener("visibilitychange", look); window.clearInterval(timer); };
  }, []);
}
