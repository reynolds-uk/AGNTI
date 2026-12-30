// Tells the app when the server says it is no longer signed in.

/** `anew` is false when the page was opened after the session had ended: there is nothing on it to take away, only on the device. */
type Listener = (anew: boolean) => void;
const listeners = new Set<Listener>();

export function onSignedOut(fn: Listener): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function signedOut(anew = true): void {
  for (const fn of [...listeners]) {
    try {
      fn(anew);
    } catch {
      // A failing listener does not stop the others.
    }
  }
}
