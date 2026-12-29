// The reply to POST /api/chat: newline-delimited JSON, one event per line.
// No React and no DOM here beyond fetch, so the parser can be tested on its own.

import { signedOut } from "./signed-out.ts";

export interface ChatSource {
  n: number;
  id: number;
  kind: string;
  text: string;
  origin: string;
  source: { title: string; locator: string | null; kind: string };
  passage: string | null;
}

export type ChatEvent =
  | { type: "by"; name: string; notes: boolean }
  | { type: "sources"; sources: ChatSource[] }
  | { type: "delta"; text: string }
  | { type: "done"; used: number[] }
  | { type: "error"; kind: string; message: string };

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** One complete line, or null when the line is not an event. */
function parseEvent(line: string): ChatEvent | null {
  let value: unknown;
  try {
    value = JSON.parse(line);
  } catch {
    return null;
  }
  if (!isObject(value)) return null;
  switch (value.type) {
    case "by":
      return typeof value.name === "string" ? { type: "by", name: value.name, notes: value.notes !== false } : null;
    case "sources":
      return Array.isArray(value.sources)
        ? { type: "sources", sources: value.sources as ChatSource[] }
        : null;
    case "delta":
      return typeof value.text === "string" ? { type: "delta", text: value.text } : null;
    case "done":
      return Array.isArray(value.used) ? { type: "done", used: value.used as number[] } : null;
    case "error":
      return typeof value.kind === "string" && typeof value.message === "string"
        ? { type: "error", kind: value.kind, message: value.message }
        : null;
    default:
      return null;
  }
}

/** Splits a growing text buffer into complete events; returns the events and the unfinished rest. Bad lines are skipped. */
export function takeEvents(buffer: string): { events: ChatEvent[]; rest: string } {
  const events: ChatEvent[] = [];
  let start = 0;
  for (;;) {
    const end = buffer.indexOf("\n", start);
    if (end === -1) break;
    const line = buffer.slice(start, end).replace(/\r$/, "").trim();
    if (line) {
      const event = parseEvent(line);
      if (event) events.push(event);
    }
    start = end + 1;
  }
  return { events, rest: buffer.slice(start) };
}

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function isAbort(err: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) return true;
  return isObject(err) && err.name === "AbortError";
}

/** POSTs { question, conversationId } to /api/chat, adding projectId when one is chosen, with the app's header (X-AGNTI: 1, as in api.ts) and calls onEvent for each line. */
export async function askChat(
  question: string,
  conversationId: string,
  onEvent: (e: ChatEvent) => void,
  signal?: AbortSignal,
  projectId?: number | null,
): Promise<void> {
  const body = projectId === undefined || projectId === null
    ? { question, conversationId }
    : { question, conversationId, projectId };
  let res: Response;
  try {
    res = await fetch("/api/chat", {
      method: "POST",
      credentials: "same-origin",
      headers: { "X-AGNTI": "1", "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal,
    });
  } catch (err) {
    if (isAbort(err, signal)) return;
    onEvent({ type: "error", kind: "unreachable", message: messageOf(err) });
    return;
  }

  if (!res.ok) {
    if (res.status === 401) {
      signedOut();
      return;
    }
    let message = `error ${res.status}`;
    try {
      const text = await res.text();
      if (text) {
        try {
          const data: unknown = JSON.parse(text);
          message = isObject(data) && typeof data.error === "string" && data.error
            ? data.error
            : text;
        } catch {
          message = text;
        }
      }
    } catch {
      if (isAbort(null, signal)) return;
    }
    if (isAbort(null, signal)) return;
    onEvent({ type: "error", kind: "refused", message });
    return;
  }

  if (!res.body) {
    if (isAbort(null, signal)) return;
    onEvent({ type: "error", kind: "unreachable", message: "The reply could not be read." });
    return;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const { events, rest } = takeEvents(buffer);
      buffer = rest;
      for (const event of events) onEvent(event);
    }
    buffer += decoder.decode();
    // The last line may arrive without its newline.
    for (const event of takeEvents(buffer + "\n").events) onEvent(event);
  } catch (err) {
    if (isAbort(err, signal)) return;
    onEvent({ type: "error", kind: "unreachable", message: messageOf(err) });
  }
}
