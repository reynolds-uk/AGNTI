// A list that the find box offers, read again each time it opens. What was read before is there at once, and stays when the next
// reading fails, so the box never waits and never loses what it had.
export interface FreshList<T> {
  kept: () => readonly T[];
  /** Asks again. Two that ask at the same time share one answer, and no error comes out of it. */
  load: () => Promise<readonly T[]>;
}

export function freshList<T>(read: () => Promise<unknown>, parse: (reply: unknown) => readonly T[]): FreshList<T> {
  let kept: readonly T[] = [];
  let asking: Promise<readonly T[]> | null = null;
  return {
    kept: () => kept,
    load: () => asking ??= Promise.resolve().then(read).then((reply) => { kept = parse(reply); return kept; }).catch(() => kept).finally(() => { asking = null; }),
  };
}
