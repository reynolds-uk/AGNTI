// Tells the app when the server says it is no longer signed in.

const listeners = new Set<() => void>();

export function onSignedOut(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function signedOut(): void {
  for (const fn of [...listeners]) {
    try {
      fn();
    } catch {
      // A failing listener does not stop the others.
    }
  }
}
