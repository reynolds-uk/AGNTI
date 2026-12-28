// One signal on the window after a change the server accepted, so a count shown elsewhere is read again at once.
export const RECORD_CHANGED = "agnti:changed";

export function recordChanged(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(RECORD_CHANGED));
}
