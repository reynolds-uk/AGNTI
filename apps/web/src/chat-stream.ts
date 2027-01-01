// The reply to POST /api/chat: newline-delimited JSON, one event per line.
// No React and no DOM here beyond fetch, so the parser can be tested on its own.

import type { ChatFile } from "./chat-files-model.ts";
import { readTold } from "./chat-second-model.ts";
import type { Told } from "./chat-second-model.ts";
import type { Picked } from "./picked-model.ts";
import { signedOut } from "./signed-out.ts";
import { NOT_REACHED, statusReason } from "./went-wrong.ts";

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
  | { type: "turn"; id: number; unseen: boolean; told?: Told[]; less?: Told[] }
  | { type: "by"; id?: string; name: string; notes: boolean }
  /** The first is at its limit, and the second answers in its place. */
  | { type: "over"; from: string; to: string }
  | { type: "sources"; sources: ChatSource[] }
  | { type: "delta"; text: string }
  | { type: "done"; used: number[] }
  /** `other`: the conversation whose answer is in the way. */
  | { type: "error"; kind: string; message: string; other?: string };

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
    case "turn":
      return typeof value.id === "number" && Number.isSafeInteger(value.id) && value.id > 0
        ? { type: "turn", id: value.id, unseen: value.unseen === true, ...(readTold(value.told).length > 0 ? { told: readTold(value.told) } : {}), ...(readTold(value.less).length > 0 ? { less: readTold(value.less) } : {}) } : null;
    case "by":
      return typeof value.name === "string" ? { type: "by", ...(typeof value.id === "string" ? { id: value.id } : {}), name: value.name, notes: value.notes !== false } : null;
    case "over":
      return typeof value.from === "string" && typeof value.to === "string" ? { type: "over", from: value.from, to: value.to } : null;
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
        ? { type: "error", kind: value.kind, message: value.message, ...(typeof value.other === "string" ? { other: value.other } : {}) }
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

const UNREADABLE = "The answer from AGNTI could not be read. Try again.";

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
  /** The turn this is a new try of. */
  instead?: number,
  /** What goes with it, or how many files AGNTI keeps with the turn that is tried again. */
  files?: readonly ChatFile[] | number,
  /** Who the files, or a question for the web, were said to go to. AGNTI sends them to nobody else. */
  to?: string,
  /** Look it up on the web, without the notes. */
  web = false,
  /** The mail or event it is asked from. AGNTI reads that itself. */
  picked?: Picked,
  /** It is about the code of the project. */
  code = false,
): Promise<void> {
  const withFiles = files !== undefined && (typeof files === "number" || files.length > 0);
  const body = {
    question, conversationId, ...(web ? { web } : {}), ...(code ? { code } : {}), ...(picked === undefined ? {} : { picked: { [picked.kind]: picked.id } }), ...((web || code || withFiles || picked !== undefined) && to !== undefined ? { to } : {}),
    ...(projectId === undefined || projectId === null ? {} : { projectId }), ...(instead === undefined ? {} : { instead }),
    ...(!withFiles ? {} : { files: typeof files === "number" ? files : files.map((f) => ("words" in f ? { name: f.name, words: f.words } : { name: f.name, picture: f.picture })) }),
  };
  await send(body, onEvent, signal);
}

/** Asks another AI the question of an answer that is there. AGNTI takes the question, its project and its files from that one. */
export function askAnother(conversationId: string, also: number, to: string, onEvent: (e: ChatEvent) => void, signal?: AbortSignal, instead?: number): Promise<void> {
  return send({ conversationId, also, to, ...(instead === undefined ? {} : { instead }) }, onEvent, signal);
}

/** A line can go quiet without closing, as when the computer falls asleep. An AI may think for long, and nothing is lost by asking afresh. */
const QUIET_MS = 75_000;
let quietMs = QUIET_MS;
/** For the tests. */
export const setQuiet = (ms: number | null): void => { quietMs = ms ?? QUIET_MS; };
async function heardWithin<T>(next: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([next, new Promise<never>((_, fail) => { timer = setTimeout(() => fail(new Error("quiet")), quietMs); })]);
  } finally {
    clearTimeout(timer);
  }
}

async function send(body: unknown, onEvent: (e: ChatEvent) => void, signal?: AbortSignal): Promise<void> {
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
    onEvent({ type: "error", kind: "unreachable", message: NOT_REACHED });
    return;
  }

  if (!res.ok) {
    if (res.status === 401) {
      signedOut();
      return;
    }
    let message = statusReason(res.status);
    let kind = "refused";
    try {
      const text = await res.text();
      if (text) {
        try {
          const data: unknown = JSON.parse(text);
          if (isObject(data) && data.changed === true) kind = "changed";
          if (isObject(data) && typeof data.error === "string" && data.error) message = data.error;
        } catch {
          // A page from something that stands in between: its text is not for reading.
        }
      }
    } catch {
      if (isAbort(null, signal)) return;
    }
    if (isAbort(null, signal)) return;
    onEvent({ type: "error", kind, message });
    return;
  }

  if (!res.body) {
    if (isAbort(null, signal)) return;
    onEvent({ type: "error", kind: "unreachable", message: UNREADABLE });
    return;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let heard = false;
  const give = (event: ChatEvent) => { heard = true; onEvent(event); };
  try {
    for (;;) {
      const { value, done } = await heardWithin(reader.read());
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const { events, rest } = takeEvents(buffer);
      buffer = rest;
      for (const event of events) give(event);
    }
    buffer += decoder.decode();
    // The last line may arrive without its newline.
    for (const event of takeEvents(buffer + "\n").events) give(event);
    if (!heard && !isAbort(null, signal)) onEvent({ type: "error", kind: "unreachable", message: UNREADABLE });
  } catch (err) {
    if (isAbort(err, signal)) return;
    void reader.cancel().catch(() => {});
    // The line broke in the middle, as when a phone sleeps. The answer itself goes on.
    onEvent({ type: "error", kind: "lost", message: NOT_REACHED });
  }
}
