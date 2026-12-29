// Keeps the chat conversation outside the screen, so closing and reopening the app keeps it.
// No React here, so it can be tested on its own.
import type { Item, Kind } from "./api.ts";
import type { AnswerSource } from "./answer.tsx";
import { recordChanged } from "./record-changed.ts";
import { signedOut } from "./signed-out.ts";

export interface Reply {
  text: string;
  sources: AnswerSource[];
  used: number[];
  writing: boolean;
  error: string | null;
  /** Who wrote it, when it was not the local AI, and whether it could read the notes. */
  by?: { name: string; notes: boolean };
}

export interface Said {
  key: number;
  text: string;
  kind: Kind;
  state: "sending" | "kept" | "failed" | "undone";
  item?: Item;
  undoUntil?: number;
  answer?: Reply;
  /** True when the answer was asked while a project was chosen in Chat. */
  askedInProject?: boolean;
}

export interface ChatProject {
  id: number;
  name: string;
}

export interface ChatSnapshot {
  said: Said[];
  conversationId: string;
  offWords: string | null;
  /** The project this conversation is asking inside, or null for the whole record. */
  project: ChatProject | null;
}

const KEY = "agnti.chat.v1";
const MAX_SAID = 50;
const CUT_OFF = "This answer was cut off when the app closed. Try again.";
const CONVERSATION_ID = /^[A-Za-z0-9-]{1,64}$/;
const KINDS = new Set<Kind>(["fact", "decision", "commitment", "note"]);

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isKey(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 1;
}

function isKind(value: unknown): value is Kind {
  return typeof value === "string" && KINDS.has(value as Kind);
}

function isOrigin(value: unknown): value is "said" | "inferred" | "checked" {
  return value === "said" || value === "inferred" || value === "checked";
}

function isSourceRef(value: unknown): value is { title: string; locator: string | null; kind: string } {
  return isObject(value)
    && typeof value.title === "string"
    && (value.locator === null || typeof value.locator === "string")
    && typeof value.kind === "string";
}

function isAnswerSource(value: unknown): value is AnswerSource {
  return isObject(value)
    && isNumber(value.n)
    && isNumber(value.id)
    && typeof value.kind === "string"
    && typeof value.text === "string"
    && isOrigin(value.origin)
    && isSourceRef(value.source)
    && (value.passage === null || typeof value.passage === "string")
    && typeof value.at === "string";
}

function isReply(value: unknown): value is Reply {
  return isObject(value)
    && typeof value.text === "string"
    && Array.isArray(value.sources)
    && value.sources.every(isAnswerSource)
    && Array.isArray(value.used)
    && value.used.every(isNumber)
    && typeof value.writing === "boolean"
    && (value.error === null || typeof value.error === "string")
    && (value.by === undefined || (isObject(value.by) && typeof value.by.name === "string" && typeof value.by.notes === "boolean"));
}

function isItem(value: unknown): value is Item {
  return isObject(value)
    && isNumber(value.id)
    && isKind(value.kind)
    && typeof value.text === "string"
    && isOrigin(value.origin)
    && (value.passage === null || typeof value.passage === "string")
    && typeof value.importedAt === "string"
    && (value.retractedAt === null || typeof value.retractedAt === "string")
    && isSourceRef(value.source);
}

function isSaid(value: unknown): value is Said {
  return isObject(value)
    && isKey(value.key)
    && typeof value.text === "string"
    && isKind(value.kind)
    && (value.state === "sending" || value.state === "kept" || value.state === "failed" || value.state === "undone")
    && (value.item === undefined || isItem(value.item))
    && (value.undoUntil === undefined || isNumber(value.undoUntil))
    && (value.answer === undefined || isReply(value.answer))
    && (value.askedInProject === undefined || typeof value.askedInProject === "boolean");
}

export interface KeptReply {
  item: Item;
  undoUntil: string;
}

/** The body Keep sends: projectId only when a project is chosen. */
export function keepRecordBody(text: string, kind: Kind, projectId: number | null = null): { text: string; kind: Kind; projectId?: number } {
  return projectId === null ? { text, kind } : { text, kind, projectId };
}

function isKeptReply(value: unknown): value is KeptReply {
  return isObject(value)
    && isItem(value.item)
    && typeof value.undoUntil === "string";
}

/** POST /api/records with the words and kind, and projectId when a project is chosen. */
export async function keepRecord(
  text: string,
  kind: Kind,
  projectId: number | null = null,
  fetchFn: typeof fetch = fetch,
): Promise<KeptReply> {
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    throw new Error("You're offline. Try again when you're back online.");
  }
  let res: Response;
  try {
    res = await fetchFn("/api/records", {
      method: "POST",
      credentials: "same-origin",
      headers: { "X-AGNTI": "1", "Content-Type": "application/json" },
      body: JSON.stringify(keepRecordBody(text, kind, projectId)),
    });
  } catch {
    throw new Error("Can't reach AGNTI. Check you're on your private network and try again.");
  }
  let data: unknown = null;
  let parsed = false;
  try {
    data = await res.json();
    parsed = true;
  } catch {
    parsed = false;
  }
  if (!res.ok) {
    if (res.status === 401) signedOut();
    const message = parsed && isObject(data) && typeof data.error === "string" && data.error.trim() !== ""
      ? data.error
      : `Something went wrong (${res.status}).`;
    throw new Error(message);
  }
  recordChanged();
  if (!parsed || !isKeptReply(data)) throw new Error("The reply could not be read.");
  return data;
}

function isSnapshot(value: unknown): value is { said: unknown[]; conversationId: string; offWords: string | null; project?: unknown } {
  return isObject(value)
    && Array.isArray(value.said)
    && typeof value.conversationId === "string"
    && CONVERSATION_ID.test(value.conversationId)
    && (value.offWords === null || typeof value.offWords === "string");
}

/** A kept project is only a positive whole number and a non-empty name; anything else is ignored. */
function projectOf(value: unknown): ChatProject | null {
  if (!isObject(value) || !isKey(value.id) || typeof value.name !== "string") return null;
  const name = value.name.trim();
  return name === "" ? null : { id: value.id, name };
}

function fresh(): ChatSnapshot {
  return { said: [], conversationId: crypto.randomUUID(), offWords: null, project: null };
}

function restore(value: unknown): ChatSnapshot | null {
  if (!isSnapshot(value)) return null;
  const said: Said[] = [];
  for (const entry of value.said.slice(-MAX_SAID)) {
    if (!isSaid(entry)) return null;
    let next: Said = entry;
    if (next.state === "sending") next = { ...next, state: "failed" };
    if (next.answer?.writing) {
      next = { ...next, answer: { ...next.answer, writing: false, error: CUT_OFF } };
    }
    said.push(next);
  }
  return {
    said,
    conversationId: value.conversationId,
    offWords: value.offWords,
    project: projectOf(value.project),
  };
}

/** True when a turn holds a confidential item: the note it kept, or a source its answer was written from. */
function isConfidentialTurn(turn: Said): boolean {
  const marked = (value: unknown) => isObject(value) && value.confidential === true;
  return marked(turn.item) || (turn.answer?.sources ?? []).some(marked);
}

/** The conversation as it may be written to the browser: a turn with a confidential item is left out whole. */
function storable(s: ChatSnapshot): ChatSnapshot {
  return s.said.some(isConfidentialTurn)
    ? { ...s, said: s.said.filter((turn) => !isConfidentialTurn(turn)) }
    : s;
}

function maxKey(said: Said[]): number {
  return said.reduce((max, s) => (s.key > max ? s.key : max), 0);
}

type ChatStorage = Pick<Storage, "getItem" | "setItem"> & Partial<Pick<Storage, "removeItem">>;

export function createChatStore(storage: ChatStorage | null) {
  let snapshot: ChatSnapshot;
  let topKey = 0;

  if (storage) {
    try {
      const raw = storage.getItem(KEY);
      const parsed: unknown = raw === null ? null : JSON.parse(raw);
      const restored = restore(parsed);
      if (restored) {
        snapshot = storable(restored);
        topKey = maxKey(restored.said);
        // An older version of the app wrote these turns: take them off the device at once.
        if (snapshot !== restored) save(snapshot);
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
      storage.setItem(KEY, JSON.stringify(storable(capped(s))));
    } catch {
      // Saving is best effort; a full or blocked storage must not break chat.
    }
  }

  /** Take the old words off the device first, so they are gone even when the empty conversation cannot be saved. */
  function forget() {
    try {
      storage?.removeItem?.(KEY);
    } catch {
      // Nothing to remove when storage is blocked.
    }
  }

  function publish(next: ChatSnapshot) {
    snapshot = next;
    topKey = Math.max(topKey, maxKey(snapshot.said));
    for (const fn of [...subscribers]) {
      try {
        fn();
      } catch {
        // A failing listener must not stop the others or the save.
      }
    }
    save(snapshot);
  }

  function newConversation(): void {
    for (const control of controls.values()) control.abort();
    controls.clear();
    forget();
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
      let key = topKey >= Number.MAX_SAFE_INTEGER ? 1 : topKey + 1;
      const used = new Set(snapshot.said.map((s) => s.key));
      while (used.has(key)) key = key >= Number.MAX_SAFE_INTEGER ? 1 : key + 1;
      topKey = key;
      return key;
    },
    controls,
  };
}

function browserStore(): ChatStorage | null {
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
