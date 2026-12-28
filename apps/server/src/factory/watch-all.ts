// T80-01: one watch for every factory, not only the first. Each factory keeps its own memory
// (what it was last told), so one going quiet never hides another. A phone notice still names
// a kind only: never a factory's name (it is the person's own folder name), a task or a count.
// No timer here: the server calls tick().
import { createFactoryWatch } from "./watch-run.ts";
import type { FactoryWatch, WatchGate } from "./watch-run.ts";
import type { WatchNoticeKind } from "./watch.ts";
import type { FactoryBody } from "./status.ts";

export interface WatchedFactory {
  name: string;
  read: () => FactoryBody;
}

export interface FactoriesWatchOptions {
  /** The factories there are now. Asked at every tick, so one added or taken away is seen. */
  list: () => WatchedFactory[];
  gate: (kind: WatchNoticeKind) => WatchGate;
  /** Sends one notice. It is given the kind and nothing else. */
  send: (kind: WatchNoticeKind) => void;
}

export interface FactoriesWatch {
  /** Reads every factory once and sends what is new. Returns the kinds sent. Never throws. */
  tick(): WatchNoticeKind[];
  /** The names being watched after the last tick, in the order they were listed. */
  watched(): string[];
}

export function createFactoriesWatch(options: FactoriesWatchOptions): FactoriesWatch {
  const watches = new Map<string, FactoryWatch>();
  const readers = new Map<string, () => FactoryBody>();
  // The kinds already sent in the tick that is running. Two factories with the same news in
  // one reading make one notice: the notice names no factory, so a second would say nothing new.
  let sentNow = new Set<WatchNoticeKind>();
  // T85-01: the names as the latest list gave them. The map above keeps a name in the place it
  // first had, so a list given in a new order would be reported in the old one.
  let order: string[] = [];

  const sendOnce = (kind: WatchNoticeKind): void => {
    if (sentNow.has(kind)) return;
    options.send(kind);
    sentNow.add(kind);
  };

  const tick = (): WatchNoticeKind[] => {
    let now: WatchedFactory[];
    try {
      now = options.list();
    } catch {
      return [];
    }
    sentNow = new Set<WatchNoticeKind>();

    const seen = new Set<string>();
    for (const factory of now) {
      if (typeof factory?.name !== "string" || seen.has(factory.name)) continue;
      seen.add(factory.name);
      readers.set(factory.name, factory.read);
      if (!watches.has(factory.name)) {
        const name = factory.name;
        watches.set(name, createFactoryWatch({
          read: () => {
            const read = readers.get(name);
            if (!read) throw new Error("this factory is no longer listed");
            return read();
          },
          gate: options.gate,
          send: sendOnce,
        }));
      }
    }
    // A factory that is no longer listed is forgotten: if it comes back, its first reading is
    // a starting point again and old news is never repeated.
    for (const name of [...watches.keys()]) {
      if (!seen.has(name)) {
        watches.delete(name);
        readers.delete(name);
      }
    }

    order = [...seen];

    for (const name of seen) {
      const watch = watches.get(name);
      if (watch) watch.tick();
    }
    return [...sentNow];
  };

  return { tick, watched: () => [...order] };
}
