// Reads whether chat is on from GET /api/chat, standing alone so it can be tested without the app.

import { signedOut } from "./signed-out.ts";
import type { Kind } from "./api.ts";
import type { Said } from "./chat-store.ts";

export type ChatStatus =
  | { on: true; model: string }
  | { on: false; reason: string }
  | { on: "unknown"; reason: string };

const UNKNOWN_REASON = "Could not check whether chat is on.";

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseStatus(value: unknown): ChatStatus | null {
  if (!isObject(value)) return null;
  if (value.on === true && typeof value.model === "string") {
    return { on: true, model: value.model };
  }
  if (value.on === false && typeof value.reason === "string") {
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
  return s.on === true ? null : s.reason;
}

export const CHAT_LOADING_LABEL = "Loading chat";
export const CHAT_ERROR_TITLE = "Couldn't check Chat";
export const CHAT_ERROR_REASON = "Could not check whether chat is on.";
export const CHAT_EMPTY_TITLE = "Ask, or tell me something to keep";
export const CHAT_EMPTY_BODY =
  "What you say here is kept in your record at once, and can be taken back for five minutes.";
export const CHAT_EMPTY_ACTION = "Start typing";
export const CHAT_NEW_WHY = "No turns to clear";
export const CHAT_OFFLINE_TITLE = "You're offline";
export const CHAT_OFFLINE_BODY = "What you type stays here until you're back online.";
export const CHAT_OFFLINE_WHY = "You're offline";
export const CHAT_BLANK_ASK_WHY = "Type a question to ask";
export const CHAT_BLANK_KEEP_WHY = "Type something to keep";
export const CHAT_RETRY_LABEL = "Try again";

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

function cleanLine(text: string | null): string | null {
  return text !== null && text.length > 0 ? text : null;
}

function statusLine(input: ChatSurfaceInput): string | null {
  if (input.offWords !== undefined && input.offWords !== null) {
    return cleanLine(input.offWords);
  }
  return input.status === null ? null : cleanLine(chatStatusLine(input.status));
}

/** Which designed state the Chat surface is in for any online setting, status check and list of turns. */
export function chatSurface(input: ChatSurfaceInput): ChatSurfaceState {
  if (!input.online) {
    return {
      kind: "offline",
      title: CHAT_OFFLINE_TITLE,
      body: CHAT_OFFLINE_BODY,
      why: CHAT_OFFLINE_WHY,
      said: input.said,
    };
  }
  if (input.status === null) {
    return {
      kind: "loading",
      label: CHAT_LOADING_LABEL,
      rows: Math.max(1, Math.min(input.said.length, 3)),
    };
  }
  if (input.status.on === "unknown") {
    const reason = input.status.reason.length > 0 ? input.status.reason : CHAT_ERROR_REASON;
    return { kind: "error", title: CHAT_ERROR_TITLE, reason, said: input.said };
  }
  const line = statusLine(input);
  if (input.said.length === 0) {
    return {
      kind: "empty",
      title: CHAT_EMPTY_TITLE,
      body: CHAT_EMPTY_BODY,
      action: CHAT_EMPTY_ACTION,
      line,
    };
  }
  if (input.said.length === 1) {
    return { kind: "one", said: input.said, line };
  }
  return { kind: "many", said: input.said, line };
}

/** Why Send is disabled, or null when it can send. */
export function chatSendWhy(online: boolean, text: string, kind: Kind | null): string | null {
  if (!online) return CHAT_OFFLINE_WHY;
  if (text.trim() === "") return kind === null ? CHAT_BLANK_ASK_WHY : CHAT_BLANK_KEEP_WHY;
  return null;
}

/** What the live region says when the Chat surface changes state. Errors are alerts. */
export function chatAnnouncement(state: ChatSurfaceState): string {
  switch (state.kind) {
    case "loading":
      return state.label;
    case "offline":
      return "You're offline.";
    case "empty":
      return state.line === null ? "No turns yet." : `No turns yet. ${state.line}`;
    case "one":
    case "many":
      return state.line === null ? "Conversation loaded." : `Conversation loaded. ${state.line}`;
    case "error":
      return "";
  }
}
