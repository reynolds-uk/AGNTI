// Reads whether chat is on from GET /api/chat, standing alone so it can be tested without the app.

import { signedOut } from "./signed-out.ts";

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
