// Reads whether chat is on from GET /api/chat, standing alone so it can be tested without the app.

import { signedOut } from "./signed-out.ts";
import type { Kind } from "./api.ts";
import type { Said } from "./chat-store.ts";
import { START_NO_MODEL_BEFORE } from "./start-words.ts";
import { chatRecordGuide } from "./chat-suggest-model.ts";
import type { ChatRecordGuide } from "./chat-suggest-model.ts";
import { readOthers } from "./chat-second-model.ts";
import type { OtherAi } from "./chat-second-model.ts";
import { readWebAis } from "./chat-web-model.ts";
import type { WebAi } from "./chat-web-model.ts";

/** The AI that answers, when it is not the local one. */
export interface ChatAi { name: string; outside: boolean; notes: boolean }

export type ChatStatus =
  /** `words`: the most a question and its files hold together. `pictures`: false when the AI that answers can be given none. */
  | { on: true; id?: string; model: string; ai?: ChatAi; limit?: number; words?: number; pictures?: boolean; /** Those that can look on the web, the one that answers among them when it can. */ web?: WebAi[]; /** All that could be asked now, the one that answers among them. */ ais?: OtherAi[] }
  | { on: false; reason: string }
  | { on: "unknown"; reason: string };

const UNKNOWN_REASON = "Could not check whether chat is on.";
const SAID_KINDS = new Set(["fact", "decision", "commitment", "note"]);
const SAID_STATES = new Set(["sending", "kept", "failed", "undone"]);

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOwn(value: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(value, key);
}

function parseStatus(value: unknown): ChatStatus | null {
  if (!isObject(value) || !hasOwn(value, "on")) return null;
  if (value.on === true && hasOwn(value, "model") && typeof value.model === "string") {
    const ai = hasOwn(value, "ai") ? value.ai : undefined;
    const longest = hasOwn(value, "limit") && typeof value.limit === "number" && Number.isSafeInteger(value.limit) && value.limit > 0 ? { limit: value.limit } : {};
    const files = {
      ...(hasOwn(value, "id") && typeof value.id === "string" ? { id: value.id } : {}),
      ...(hasOwn(value, "words") && typeof value.words === "number" && Number.isSafeInteger(value.words) && value.words > 0 ? { words: value.words } : {}),
      ...(hasOwn(value, "pictures") && typeof value.pictures === "boolean" ? { pictures: value.pictures } : {}),
      ...(hasOwn(value, "web") && readWebAis(value.web).length > 0 ? { web: readWebAis(value.web) } : {}),
      ...(hasOwn(value, "ais") && readOthers(value.ais).length > 0 ? { ais: readOthers(value.ais) } : {}),
    };
    if (isObject(ai) && typeof ai.name === "string") {
      // Only a plain no means the notes are kept from it.
      return { on: true, model: value.model, ai: { name: ai.name, outside: ai.outside !== false, notes: ai.notes !== false }, ...longest, ...files };
    }
    return { on: true, model: value.model, ...longest, ...files };
  }
  if (value.on === false && hasOwn(value, "reason") && typeof value.reason === "string") {
    return { on: false, reason: value.reason };
  }
  return null;
}

/** GETs /api/chat and returns its status; any failure gives an unknown status. Never throws. */
export async function fetchChatStatus(fetchFn: typeof fetch = fetch): Promise<ChatStatus> {
  try {
    const res = await fetchFn("/api/chat", {
      method: "GET",
      credentials: "same-origin",
    });
    if (res.status === 401) signedOut();
    if (res.status !== 200) return { on: "unknown", reason: UNKNOWN_REASON };
    const body: unknown = await res.json();
    return parseStatus(body) ?? { on: "unknown", reason: UNKNOWN_REASON };
  } catch {
    return { on: "unknown", reason: UNKNOWN_REASON };
  }
}

/** null when chat is on; otherwise the words to show. */
export function chatStatusLine(s: ChatStatus): string | null {
  const value: unknown = s;
  if (!isObject(value)) return null;
  if (hasOwn(value, "on") && value.on === true) return null;
  const reason = hasOwn(value, "reason") ? value.reason : undefined;
  return typeof reason === "string" ? reason : null;
}

export const CHAT_LOADING_LABEL = "Loading chat";
export const CHAT_ERROR_TITLE = "Couldn't check Chat";
export const CHAT_ERROR_REASON = "Could not check whether chat is on.";
export const CHAT_EMPTY_TITLE = "Ask, or tell me something to keep";
export const CHAT_EMPTY_BODY =
  "What you say here is kept in your record at once, and can be taken back for five minutes.";
export const CHAT_EMPTY_ACTION = "Start typing";
export const CHAT_OFFLINE_TITLE = "You're offline";
export const CHAT_OFFLINE_BODY = "What you type stays here until you're back online.";
export const CHAT_OFFLINE_WHY = "You're offline";
export const CHAT_BLANK_ASK_WHY = "Type a question to ask";
export const CHAT_BLANK_KEEP_WHY = "Type something to keep";
/** What the local AI takes, used until AGNTI has said what the chosen one takes. */
export const CHAT_ASK_LIMIT = 8000;
export const CHAT_KEEP_LIMIT = 20000;
export const CHAT_ASK_TOO_LONG_WHY = "Keep the question to 8,000 characters";
export const CHAT_KEEP_TOO_LONG_WHY = "Keep the message to 20,000 characters";
export const CHAT_RETRY_LABEL = "Try again";
export const CHAT_NO_MODEL_LINE = "No chat model is answering. Check System.";
export const CHAT_NO_MODEL_WHY = CHAT_NO_MODEL_LINE;
export const CHAT_AIS_LABEL = "Your AIs";
export const CHAT_AIS_HREF = "/system?show=ais";
export const CHAT_NO_MODEL_BEFORE = "No chat model is answering. Check ";
export const CHAT_NO_MODEL_AFTER = ".";
export const CHAT_SYSTEM_LABEL = "System";
export const CHAT_SYSTEM_HREF = "/system";

export interface ChatModelNotice {
  line: string;
  before: string;
  linkLabel: string;
  linkHref: string;
  after: string;
  why: string;
}

export interface ChatGuideInput {
  online: boolean;
  status: ChatStatus | null;
  modelReachable?: boolean | null;
  /** What the record holds for an empty conversation: no added items, items, or not known yet. */
  record: "empty" | "items" | "unknown";
}

export interface ChatGuide {
  model: ChatModelNotice | null;
  record: ChatRecordGuide;
}

/** How the server begins its reason when no model is chosen yet. System says the rest of it, with the address. */
export const CHAT_NOT_SET_UP = "Chat needs a model server running on this machine";

function noModelNotice(reason?: unknown): ChatModelNotice {
  const base = cleanLine(reason);
  if (base !== null && base.trim().startsWith(CHAT_NOT_SET_UP)) {
    const line = `${START_NO_MODEL_BEFORE}${CHAT_AIS_LABEL}${CHAT_NO_MODEL_AFTER}`;
    return {
      line,
      before: START_NO_MODEL_BEFORE,
      linkLabel: CHAT_AIS_LABEL,
      linkHref: CHAT_AIS_HREF,
      after: CHAT_NO_MODEL_AFTER,
      why: line,
    };
  }
  if (base !== null) {
    const before = `${base.trim()} Check `;
    const line = `${before}${CHAT_SYSTEM_LABEL}${CHAT_NO_MODEL_AFTER}`;
    return {
      line,
      before,
      linkLabel: CHAT_SYSTEM_LABEL,
      linkHref: CHAT_SYSTEM_HREF,
      after: CHAT_NO_MODEL_AFTER,
      why: line,
    };
  }
  return {
    line: CHAT_NO_MODEL_LINE,
    before: CHAT_NO_MODEL_BEFORE,
    linkLabel: CHAT_SYSTEM_LABEL,
    linkHref: CHAT_SYSTEM_HREF,
    after: CHAT_NO_MODEL_AFTER,
    why: CHAT_NO_MODEL_WHY,
  };
}

/** The calm no-model line and the empty-record guide that apply to the Chat screen. */
export function chatGuide(input: ChatGuideInput): ChatGuide {
  const raw: unknown = input;
  const value = isObject(raw) ? raw : {};
  const online = value.online === true;
  const status = safeStatus(value.status);
  const record = chatRecordGuide(value.record);
  if (!online) return { model: null, record };
  let model: ChatModelNotice | null = null;
  if (status !== null && status.on === false) {
    model = noModelNotice(status.reason);
  } else if (status !== null && status.on === true) {
    const name = status.model.trim();
    if (name === "" || value.modelReachable === false) model = noModelNotice();
  }
  return { model, record };
}

export interface ChatSurfaceInput {
  online: boolean;
  /** null while the first status check is still in flight. */
  status: ChatStatus | null;
  said: Said[];
  offWords?: string | null;
}

export type ChatSurfaceState =
  | { kind: "offline"; title: string; body: string; why: string; said: Said[] }
  | { kind: "loading"; label: string; rows: number }
  | { kind: "error"; title: string; reason: string; said: Said[] }
  | { kind: "empty"; title: string; body: string; action: string; line: string | null }
  | { kind: "one"; said: Said[]; line: string | null }
  | { kind: "many"; said: Said[]; line: string | null };

function cleanLine(text: unknown): string | null {
  return typeof text === "string" && text.trim().length > 0 ? text : null;
}

function safeStatus(value: unknown): ChatStatus | null {
  if (value === null || value === undefined) return null;
  if (!isObject(value)) return { on: "unknown", reason: "" };
  if (!hasOwn(value, "on")) return { on: "unknown", reason: "" };
  if (value.on === true) {
    const model = hasOwn(value, "model") ? value.model : undefined;
    return typeof model === "string"
      ? { on: true, model }
      : { on: "unknown", reason: "" };
  }
  if (value.on === false) {
    const reason = hasOwn(value, "reason") ? value.reason : undefined;
    return typeof reason === "string"
      ? { on: false, reason }
      : { on: "unknown", reason: "" };
  }
  if (value.on === "unknown") {
    const reason = hasOwn(value, "reason") ? value.reason : undefined;
    return { on: "unknown", reason: typeof reason === "string" ? reason : "" };
  }
  return { on: "unknown", reason: "" };
}

function statusLine(offWords: unknown, status: ChatStatus): string | null {
  if (offWords !== undefined && offWords !== null) {
    return cleanLine(offWords);
  }
  return cleanLine(chatStatusLine(status));
}

function safeSaid(value: unknown): Said | null {
  if (!isObject(value)) return null;
  if (typeof value.key !== "number" || !Number.isFinite(value.key)) return null;
  if (typeof value.text !== "string") return null;
  if (typeof value.kind !== "string" || !SAID_KINDS.has(value.kind)) return null;
  if (typeof value.state !== "string" || !SAID_STATES.has(value.state)) return null;
  return value as unknown as Said;
}

function saidList(value: unknown): Said[] {
  if (!Array.isArray(value)) return [];
  const out: Said[] = [];
  for (const entry of value) {
    const safe = safeSaid(entry);
    if (safe !== null) out.push(safe);
  }
  return out;
}

/** Which designed state the Chat surface is in for any online setting, status check and list of turns. */
export function chatSurface(input: ChatSurfaceInput): ChatSurfaceState {
  const value: unknown = input;
  if (!isObject(value)) {
    return { kind: "error", title: CHAT_ERROR_TITLE, reason: CHAT_ERROR_REASON, said: [] };
  }
  const said = saidList(value.said);
  if (value.online !== true) {
    return {
      kind: "offline",
      title: CHAT_OFFLINE_TITLE,
      body: CHAT_OFFLINE_BODY,
      why: CHAT_OFFLINE_WHY,
      said,
    };
  }
  const status = safeStatus(value.status);
  if (status === null) {
    return {
      kind: "loading",
      label: CHAT_LOADING_LABEL,
      rows: Math.max(1, Math.min(said.length, 3)),
    };
  }
  if (status.on === "unknown") {
    const reason = cleanLine(status.reason) ?? CHAT_ERROR_REASON;
    return { kind: "error", title: CHAT_ERROR_TITLE, reason, said };
  }
  const line = statusLine(value.offWords, status);
  if (said.length === 0) {
    return {
      kind: "empty",
      title: CHAT_EMPTY_TITLE,
      body: CHAT_EMPTY_BODY,
      action: CHAT_EMPTY_ACTION,
      line,
    };
  }
  if (said.length === 1) {
    return { kind: "one", said, line };
  }
  return { kind: "many", said, line };
}

/** Why Send is disabled, or null when it can send. */
export function chatSendWhy(
  online: boolean,
  text: string,
  kind: Kind | null,
  noChatModel = false,
  noModelWhy: string = CHAT_NO_MODEL_WHY,
  limit: number = CHAT_ASK_LIMIT,
): string | null {
  if (online !== true) return CHAT_OFFLINE_WHY;
  if (kind == null && noChatModel === true) return cleanLine(noModelWhy) ?? CHAT_NO_MODEL_WHY;
  const words = typeof text === "string" ? text.trim() : "";
  if (words.length === 0) {
    return kind == null ? CHAT_BLANK_ASK_WHY : CHAT_BLANK_KEEP_WHY;
  }
  if (kind == null) {
    return words.length > limit ? `Keep the question to ${limit.toLocaleString("en-GB")} characters` : null;
  }
  return [...words].length > CHAT_KEEP_LIMIT ? CHAT_KEEP_TOO_LONG_WHY : null;
}

/** The line over the composer when a question is longer than the AI that answers can take, or null. */
export function chatTooLongLine(text: string, limit: number, localAnswers: boolean): string | null {
  const length = text.trim().length;
  if (length <= limit) return null;
  const n = (x: number): string => x.toLocaleString("en-GB");
  return `${n(length)} characters. ${localAnswers ? `The local AI takes ${n(limit)}: choose another AI, or make it shorter.` : `The most is ${n(limit)}: make it shorter.`}`;
}

/** What the live region says when the Chat surface changes state. Errors are alerts. */
export function chatAnnouncement(state: ChatSurfaceState): string {
  const value: unknown = state;
  if (!isObject(value)) return "";
  switch (value.kind) {
    case "loading":
      return cleanLine(value.label) ?? CHAT_LOADING_LABEL;
    case "offline":
      return "You're offline.";
    case "empty": {
      const line = cleanLine(value.line);
      return line === null ? "No turns yet." : `No turns yet. ${line}`;
    }
    case "one":
    case "many": {
      const line = cleanLine(value.line);
      return line === null ? "Conversation loaded." : `Conversation loaded. ${line}`;
    }
    case "error":
      return "";
    default:
      return "";
  }
}
