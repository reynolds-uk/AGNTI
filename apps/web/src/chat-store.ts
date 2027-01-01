// Keeps the chat conversation outside the screen, so closing and reopening the app keeps it.
// No React here, so it can be tested on its own.
import type { Item, Kind } from "./api.ts";
import type { AnswerSource } from "./answer.tsx";
import { readSaidFiles } from "./chat-files-model.ts";
import type { ChatFile, SaidFile } from "./chat-files-model.ts";
import { readTold } from "./chat-second-model.ts";
import type { Told } from "./chat-second-model.ts";
import { readPicked } from "./picked-model.ts";
import type { PickedSaid } from "./picked-model.ts";
import { isWebAi } from "./chat-web-model.ts";
import type { WebAi } from "./chat-web-model.ts";
import { recordChanged } from "./record-changed.ts";
import { SAVE_ID_HEADER, saveIds } from "./save-id.ts";
import { signedOut } from "./signed-out.ts";
import { NOT_REACHED, statusReason } from "./went-wrong.ts";

export interface Reply {
  text: string;
  sources: AnswerSource[];
  used: number[];
  writing: boolean;
  error: string | null;
  /** Who wrote it, when it was not the local AI, and whether it could read the notes. */
  by?: { name: string; notes: boolean; id?: string };
  /** What it was told of the owner's days and mail. */
  told?: Told[];
  /** For a second opinion: what the first AI was told of and this one was not. */
  less?: Told[];
  /** True when the AI that wrote it was not shown the question before it. */
  unseen?: boolean;
  /** The conversation whose answer was in the way, when this one was not taken. */
  waitsOn?: string;
  /** The AI that was at its limit, in whose place this one answered. */
  over?: string;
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
  /** A question for an AI, not a note to keep. */
  asked?: boolean;
  /** The number AGNTI keeps the question under. Without one, it never got there. */
  turnId?: number;
  /** What went with the question. Their names alone are written to this device. */
  files?: SaidFile[];
  /** It is looked up on the web, by this AI. */
  web?: Pick<WebAi, "id" | "name">;
  /** It is read in the code of its project, by this AI. */
  code?: { id: string; name: string };
  /** The mail or event it was asked from. */
  picked?: PickedSaid;
  /** A second opinion: the number of the turn whose question it answers, and the AI it was put to. */
  also?: { first: number; to: string; name: string };
  /** It rests on a note made confidential or taken back since, so it is not written to this device. */
  closed?: true;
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
  /** Some of this conversation is not on this device, so it is read from AGNTI even when nothing is on the screen. */
  partial?: true;
  /** The next question here is looked up on the web. */
  web?: true;
  /** The next question here is about the code of the project. Never together with the web. */
  code?: true;
}

const KEY = "agnti.chat.v1";
// A conversation holds at most 200 questions; notes kept while talking stand among them.
const MAX_SAID = 260;
/** A conversation left for this long is not what somebody means to go on with: Chat then begins with a clean page. The old one stays in the list. */
export const LEFT_MS = 12 * 3_600_000;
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
    && (value.by === undefined || (isObject(value.by) && typeof value.by.name === "string" && typeof value.by.notes === "boolean" && (value.by.id === undefined || typeof value.by.id === "string")))
    && (value.told === undefined || readTold(value.told).length > 0)
    && (value.less === undefined || readTold(value.less).length > 0)
    && (value.unseen === undefined || typeof value.unseen === "boolean")
    && (value.waitsOn === undefined || typeof value.waitsOn === "string")
    && (value.over === undefined || typeof value.over === "string");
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
    && (value.askedInProject === undefined || typeof value.askedInProject === "boolean")
    && (value.asked === undefined || typeof value.asked === "boolean")
    && (value.turnId === undefined || isKey(value.turnId))
    && (value.files === undefined || readSaidFiles(value.files) !== undefined)
    && (value.web === undefined || isWebAi(value.web))
    && (value.code === undefined || isWebAi(value.code))
    && (value.picked === undefined || (readPicked(value.picked) !== null && ((value.picked as PickedSaid).to === undefined || isWebAi((value.picked as PickedSaid).to))))
    && (value.also === undefined || (isObject(value.also) && isKey(value.also.first) && typeof value.also.to === "string" && typeof value.also.name === "string"))
    && (value.closed === undefined || value.closed === true);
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
  const body = keepRecordBody(text, kind, projectId);
  let res: Response;
  try {
    res = await fetchFn("/api/records", {
      method: "POST",
      credentials: "same-origin",
      headers: { "X-AGNTI": "1", "Content-Type": "application/json", [SAVE_ID_HEADER]: saveIds.of(body) },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error(NOT_REACHED);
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
      : statusReason(res.status);
    throw new Error(message);
  }
  recordChanged();
  if (!parsed || !isKeptReply(data)) throw new Error("The answer from AGNTI could not be read. Try again.");
  saveIds.done(body);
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
    // An answer AGNTI knows of goes on without this device; Chat reads how it stands when it opens.
    if (next.answer?.writing && next.turnId === undefined) {
      next = { ...next, answer: { ...next.answer, writing: false, error: CUT_OFF } };
    }
    said.push(next);
  }
  return {
    said,
    conversationId: value.conversationId,
    offWords: value.offWords,
    project: projectOf(value.project),
    ...((value as { partial?: unknown }).partial === true ? { partial: true as const } : {}),
    ...((value as { web?: unknown }).web === true ? { web: true as const } : (value as { code?: unknown }).code === true ? { code: true as const } : {}),
  };
}

/** True when a turn holds a confidential item: the note it kept, or a source its answer was written from. */
function isConfidentialTurn(turn: Said): boolean {
  const marked = (value: unknown) => isObject(value) && value.confidential === true;
  return turn.closed === true || marked(turn.item) || (turn.answer?.sources ?? []).some(marked);
}

/** The conversation as it may be written to the browser: a turn with a confidential item is left out whole. */
function storable(s: ChatSnapshot): ChatSnapshot {
  return s.said.some(isConfidentialTurn)
    ? { ...s, partial: true, said: s.said.filter((turn) => !isConfidentialTurn(turn)) }
    : s;
}

/** True when something on the screen is on this device alone: a note or a question that did not get through. */
export const notSent = (said: readonly Said[]): boolean => said.some((s) => s.state === "failed" || s.state === "sending" || (s.asked === true && s.turnId === undefined));

function maxKey(said: Said[]): number {
  return said.reduce((max, s) => (s.key > max ? s.key : max), 0);
}

type ChatStorage = Pick<Storage, "getItem" | "setItem"> & Partial<Pick<Storage, "removeItem">>;

export function createChatStore(storage: ChatStorage | null, now: () => number = Date.now) {
  let snapshot: ChatSnapshot;
  /** When something last changed in the conversation on the screen. Null when nobody knows. */
  let changedAt: number | null = null;
  let topKey = 0;

  if (storage) {
    try {
      const raw = storage.getItem(KEY);
      const parsed: unknown = raw === null ? null : JSON.parse(raw);
      const restored = restore(parsed);
      if (restored) {
        snapshot = storable(restored);
        topKey = maxKey(restored.said);
        const at = (parsed as { changedAt?: unknown }).changedAt;
        changedAt = isNumber(at) ? at : null;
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
  /** The files of the questions asked from this screen, by the question's key: kept in memory alone, to be sent again if need be. */
  const held = new Map<number, ChatFile[]>();
  /** Whether the web or the code was on in the conversations that were left. */
  const onLeft = new Map<string, "web" | "code" | null>();
  const onNow = (s: ChatSnapshot): "web" | "code" | null => (s.web === true ? "web" : s.code === true ? "code" : null);

  function capped(s: ChatSnapshot): ChatSnapshot {
    if (s.said.length <= MAX_SAID) return s;
    return { ...s, said: s.said.slice(-MAX_SAID) };
  }

  function save(s: ChatSnapshot) {
    if (!storage) return;
    try {
      storage.setItem(KEY, JSON.stringify({ ...storable(capped(s)), changedAt }));
    } catch {
      // Saving is best effort; a full or blocked storage must not break chat. The older copy goes: it may hold what must
      // no longer be on this device, and AGNTI keeps the conversation.
      forget();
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

  function publish(next: ChatSnapshot, keep = true) {
    if (next.said !== snapshot.said || next.conversationId !== snapshot.conversationId) changedAt = now();
    snapshot = next;
    topKey = Math.max(topKey, maxKey(snapshot.said));
    for (const fn of [...subscribers]) {
      try {
        fn();
      } catch {
        // A failing listener must not stop the others or the save.
      }
    }
    if (keep) save(snapshot);
  }

  function newConversation(): void {
    for (const control of controls.values()) control.abort();
    controls.clear();
    held.clear();
    forget();
    onLeft.set(snapshot.conversationId, onNow(snapshot));
    publish({ ...fresh(), offWords: snapshot.offWords });
  }

  /** Begins a clean page where the conversation was left long ago. Never when something of it is on this device alone. */
  function leaveOld(): void {
    if (changedAt === null || now() - changedAt < LEFT_MS || (snapshot.said.length === 0 && snapshot.partial !== true)) return;
    if (notSent(snapshot.said) || snapshot.said.some((s) => s.answer?.writing === true)) return;
    newConversation();
  }

  /** Puts another conversation on the screen. An answer still being written in this one goes on without it. */
  function show(conversationId: string, said: Said[], project: ChatProject | null): void {
    for (const control of controls.values()) control.abort();
    controls.clear();
    const stays = new Set(said.map((s) => s.key));
    for (const key of [...held.keys()]) if (!stays.has(key)) held.delete(key);
    forget();
    onLeft.set(snapshot.conversationId, onNow(snapshot));
    // One that was left on another device is as its last question was. A standing job was not asked by hand, so there it is off.
    const last = conversationId.startsWith("standing-") ? undefined : said.findLast((s) => s.asked === true);
    const on = onLeft.has(conversationId) ? onLeft.get(conversationId)! : last?.web !== undefined ? "web" : last?.code !== undefined ? "code" : null;
    publish({ said, conversationId, offWords: snapshot.offWords, project, ...(on === null ? {} : { [on]: true }) });
  }

  leaveOld();

  return {
    show,
    leaveOld,
    get(): ChatSnapshot {
      return snapshot;
    },
    set(fn: (s: ChatSnapshot) => ChatSnapshot): void {
      publish(capped(fn(snapshot)));
    },
    /** For words that arrive many times a second: shown at once, and written to the device with the next change. */
    flow(fn: (s: ChatSnapshot) => ChatSnapshot): void {
      publish(capped(fn(snapshot)), false);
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
    held,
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
