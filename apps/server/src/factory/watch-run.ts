// T53-13: keeps the factory watch's memory between readings and sends what it decides.
// No timer here: the server calls tick(). A phone notice names a kind only, never a task or a count.
import { watchFactory, watchNoticeKind } from "./watch.ts";
import type { WatchLastTold, WatchNoticeKind } from "./watch.ts";
import type { FactoryBody } from "./status.ts";

/** send now; wait and try again at the next reading (quiet hours); or drop (switched off). */
export type WatchGate = "send" | "wait" | "drop";

export interface FactoryWatchOptions {
  read: () => FactoryBody;
  gate: (kind: WatchNoticeKind) => WatchGate;
  send: (kind: WatchNoticeKind) => void;
}

export interface FactoryWatch {
  /** Reads the factory status once and sends what is new. Returns the kinds sent. Never throws. */
  tick(): WatchNoticeKind[];
  lastTold(): WatchLastTold | null;
}

export function createFactoryWatch(options: FactoryWatchOptions): FactoryWatch {
  let told: WatchLastTold | null = null;
  let started = false;

  const tick = (): WatchNoticeKind[] => {
    let body: FactoryBody;
    try {
      body = options.read();
    } catch {
      return [];
    }
    if (body === null || typeof body !== "object" || body.on !== true || !("status" in body)) return [];
    const status = body.status;

    // The first reading is the starting point: a restart never repeats old news.
    if (!started) {
      started = true;
      told = watchFactory(null, status).lastTold;
      return [];
    }

    const result = watchFactory(told, status);
    const next = result.lastTold ?? told;
    const sent: WatchNoticeKind[] = [];
    let waitIdle = false;
    let waitNeeds = false;
    for (const notice of result.notices) {
      const kind = watchNoticeKind(notice);
      let gate: WatchGate;
      try {
        gate = options.gate(kind);
      } catch {
        gate = "wait";
      }
      if (gate === "wait") {
        if (kind === "factory-idle") waitIdle = true;
        else waitNeeds = true;
        continue;
      }
      if (gate !== "send") continue;
      try {
        options.send(kind);
        sent.push(kind);
      } catch {
        // A failed notice never stops the watch.
      }
    }
    told = {
      idleSince: waitIdle ? (told?.idleSince ?? null) : (next?.idleSince ?? null),
      needs: waitNeeds ? (told?.needs ?? 0) : (next?.needs ?? 0),
    };
    return sent;
  };

  return { tick, lastTold: () => (told === null ? null : { ...told }) };
}
