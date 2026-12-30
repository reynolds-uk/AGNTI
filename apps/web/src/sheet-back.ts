// Hears the back button for the sheets that are open. What a step means is in sheet-back-model.ts.
import { useEffect, useRef } from "react";
import { createSheetBack } from "./sheet-back-model.ts";

type Entries = { currentEntry?: { index?: number } | null };
/** Where in the history the page is, in a browser that tells. */
const entry = (): number | null => {
  const index = (window as { navigation?: Entries }).navigation?.currentEntry?.index;
  return typeof index === "number" ? index : null;
};

const sheetBack = typeof window === "undefined" ? null : createSheetBack(window.history);
if (sheetBack !== null) {
  let last = entry();
  let before = last;
  // Told of every step, the app's own among them, so that it knows whether the last one was back or forward.
  (window as { navigation?: { addEventListener?: (name: string, fn: () => void) => void } }).navigation?.addEventListener?.("currententrychange", () => { before = last; last = entry(); });
  window.addEventListener("popstate", (event) => {
    // The app tells itself of its own steps with the same event. Those are not the back button.
    if (!event.isTrusted) return;
    const back = before === null || last === null || last < before;
    if (sheetBack.moved(back)) event.stopImmediatePropagation();
  }, true);
}

export function useBackCloses(open: boolean, close: () => void, byAddress = false): void {
  const latest = useRef(close);
  useEffect(() => { latest.current = close; });
  useEffect(() => (open ? sheetBack?.add({ close: () => latest.current(), byAddress }) : undefined), [open, byAddress]);
}
