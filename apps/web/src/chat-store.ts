// Keeps the chat conversation outside the screen, so closing and reopening the app keeps it.
// No React here, so it can be tested on its own.
import type { Item, Kind } from "./api.ts";
import type { AnswerSource } from "./answer.tsx";

export interface Reply {
  text: string;
  sources: AnswerSource[];
  used: number[];
  writing: boolean;
  error: string | null;
}

export interface Said {
  key: number;
  text: string;
  kind: Kind;
  state: "sending" | "kept" | "failed" | "undone";
  item?: Item;
  undoUntil?: number;
  answer?: Reply;
}

export interface ChatSnapshot {
  said: Said[];
  conversationId: string;
  offWords: string | null;
}

const KEY = "agnti.chat.v1";
const MAX_SAID = 50;
const CUT_OFF = "This answer was cut off when the app closed. Try again.";

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isReply(value: unknown): value is Reply {
  return isObject(value)
    && typeof value.text === "string"
    && Array.isArray(value.sources)
    && Array.isArray(value.used)
    && typeof value.writing === "boolean"
    && (value.error === null || typeof value.error === "string");
}

function isSaid(value: unknown): value is Said {
  return isObject(value)
    && typeof value.key === "number"
    && Number.isFinite(value.key)
    && typeof value.text === "string"
    && typeof value.kind === "string"
    && (value.state === "sending" || value.state === "kept" || value.state === "failed" || value.state === "undone")
    && (value.answer === undefined || isReply(value.answer));
}

function isSnapshot(value: unknown): value is ChatSnapshot {
  return isObject(value)
    && Array.isArray(value.said)
    && value.said.every(isSaid)
    && typeof value.conversationId === "string"
    && (value.offWords === null || typeof value.offWords === "string");
}

function fresh(): ChatSnapshot {
  return { said: [], conversationId: crypto.randomUUID(), offWords: null };
}

function restore(value: unknown): ChatSnapshot | null {
  if (!isSnapshot(value)) return null;
  const said = value.said.slice(-MAX_SAID).map((entry) => {
    let next: Said = entry;
    if (next.state === "sending") next = { ...next, state: "failed" };
    if (next.answer?.writing) {
      next = { ...next, answer: { ...next.answer, writing: false, error: CUT_OFF } };
    }
    return next;
  });
  return { said, conversationId: value.conversationId, offWords: value.offWords };
}

function maxKey(said: Said[]): number {
  return said.reduce((max, s) => (s.key > max ? s.key : max), 0);
}

export function createChatStore(storage: Pick<Storage, "getItem" | "setItem"> | null) {
  let snapshot: ChatSnapshot;
  let topKey = 0;

  if (storage) {
    try {
      const raw = storage.getItem(KEY);
      const parsed: unknown = raw === null ? null : JSON.parse(raw);
      const restored = restore(parsed);
      if (restored) {
        snapshot = restored;
        topKey = maxKey(restored.said);
      } else {
        snapshot = fresh();
      }
    } catch {
      snapshot = fresh();
    }
  } else {
    snapshot = fresh();
  }

  const subscribers = new Set<() => void>();
  const controls = new Map<number, AbortController>();

  function capped(s: ChatSnapshot): ChatSnapshot {
    if (s.said.length <= MAX_SAID) return s;
    return { ...s, said: s.said.slice(-MAX_SAID) };
  }

  function save(s: ChatSnapshot) {
    if (!storage) return;
    try {
      storage.setItem(KEY, JSON.stringify(capped(s)));
    } catch {
      // Saving is best effort; a full or blocked storage must not break chat.
    }
  }

  function publish(next: ChatSnapshot) {
    snapshot = next;
    topKey = Math.max(topKey, maxKey(snapshot.said));
    for (const fn of subscribers) fn();
    save(snapshot);
  }

  function newConversation(): void {
    for (const control of controls.values()) control.abort();
    controls.clear();
    publish({ ...fresh(), offWords: snapshot.offWords });
  }

  return {
    get(): ChatSnapshot {
      return snapshot;
    },
    set(fn: (s: ChatSnapshot) => ChatSnapshot): void {
      publish(capped(fn(snapshot)));
    },
    clear(): void {
      newConversation();
    },
    newConversation,
    subscribe(fn: () => void): () => void {
      subscribers.add(fn);
      return () => { subscribers.delete(fn); };
    },
    nextKey(): number {
      topKey += 1;
      return topKey;
    },
    controls,
  };
}

function browserStore(): Pick<Storage, "getItem" | "setItem"> | null {
  try {
    if (typeof window === "undefined") return null;
    if (typeof localStorage === "undefined") return null;
    localStorage.getItem(KEY);
    return localStorage;
  } catch {
    return null;
  }
}

export const chatStore = createChatStore(browserStore());
