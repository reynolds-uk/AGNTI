// The chat reply's lines: one JSON object per line, read by the app as it streams.

import type { Told } from "./second.ts";

export type ChatEvent =
  /** The number the question is kept under. `unseen`: the AI that answers was not shown the question before it. */
  | { type: "turn"; id: number; unseen: boolean; /** What it was told of the owner's days and mail. */ told?: Told[]; /** For a second opinion: what the first AI was told of and this one was not. */ less?: Told[] }
  /** Who is answering, sent only when it is not the local AI. */
  | { type: "by"; id?: string; name: string; outside: boolean; notes: boolean; /** It looks on the web. */ web?: true; /** It looks around in the project's code. */ code?: true }
  /** The AI that was asked is at its limit, and another one, which the owner allowed, answers in its place. A new turn follows. */
  | { type: "over"; from: string; to: string }
  | { type: "sources"; sources: unknown[] }
  | { type: "delta"; text: string }
  | { type: "done"; used: number[] }
  | { type: "error"; kind: "off" | "unreachable" | "timeout" | "refused" | "bad-reply" | "busy"; message: string; /** The conversation whose answer is in the way. */ other?: string };

type ErrorKind = Extract<ChatEvent, { type: "error" }>["kind"];

const WORDS: Record<ErrorKind, string> = {
  off: "No AI answers yet. Choose one under Your AIs.",
  unreachable: "The model is not running.",
  timeout: "The model took too long to answer.",
  refused: "The model refused the request.",
  "bad-reply": "The model's answer could not be read.",
  busy: "Another answer is still being written. Try again in a moment.",
};

// Plain words for the screen, one per error kind. No prototype names are words.
export const ERROR_WORDS: Record<ErrorKind, string> = Object.freeze(
  Object.assign(Object.create(null) as Record<ErrorKind, string>, WORDS),
);

function field(obj: Record<string, unknown>, key: string): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: obj[key] };
  } catch {
    return { ok: false };
  }
}

const TOLD = new Set<unknown>(["notes", "calendar", "mail"]);
function toldIn(obj: Record<string, unknown>, key: "told" | "less"): Partial<Record<typeof key, Told[]>> {
  const v = field(obj, key);
  const kinds = v.ok && Array.isArray(v.value) ? v.value.filter((k): k is Told => TOLD.has(k)) : [];
  return kinds.length === 0 ? {} : { [key]: kinds };
}

function cleanEvent(input: unknown): ChatEvent | null {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return null;
  const obj = input as Record<string, unknown>;
  const type = field(obj, "type");
  if (!type.ok || typeof type.value !== "string") return null;
  switch (type.value) {
    case "turn": {
      const id = field(obj, "id");
      const unseen = field(obj, "unseen");
      if (!id.ok || typeof id.value !== "number" || !Number.isSafeInteger(id.value)) return null;
      return { type: "turn", id: id.value, unseen: unseen.ok && unseen.value === true, ...toldIn(obj, "told"), ...toldIn(obj, "less") };
    }
    case "by": {
      const id = field(obj, "id");
      const name = field(obj, "name");
      const outside = field(obj, "outside");
      const notes = field(obj, "notes");
      const web = field(obj, "web");
      const code = field(obj, "code");
      if (!name.ok || typeof name.value !== "string") return null;
      return { type: "by", ...(id.ok && typeof id.value === "string" ? { id: id.value } : {}), name: name.value, outside: outside.ok && outside.value === true, notes: notes.ok && notes.value === true, ...(web.ok && web.value === true ? { web: true } : {}), ...(code.ok && code.value === true ? { code: true } : {}) };
    }
    case "over": {
      const from = field(obj, "from"), to = field(obj, "to");
      return from.ok && typeof from.value === "string" && to.ok && typeof to.value === "string" ? { type: "over", from: from.value, to: to.value } : null;
    }
    case "sources": {
      const sources = field(obj, "sources");
      if (!sources.ok || !Array.isArray(sources.value)) return null;
      const copy: unknown[] = [];
      for (let i = 0; i < sources.value.length; i++) copy.push(sources.value[i]);
      return { type: "sources", sources: copy };
    }
    case "delta": {
      const text = field(obj, "text");
      if (!text.ok || typeof text.value !== "string") return null;
      return { type: "delta", text: text.value };
    }
    case "done": {
      const used = field(obj, "used");
      if (!used.ok || !Array.isArray(used.value)) return null;
      const copy: number[] = [];
      for (let i = 0; i < used.value.length; i++) {
        const n = used.value[i];
        if (typeof n !== "number" || !Number.isFinite(n)) return null;
        copy.push(n);
      }
      return { type: "done", used: copy };
    }
    case "error": {
      const kind = field(obj, "kind");
      const message = field(obj, "message");
      if (!kind.ok || !message.ok) return null;
      if (typeof kind.value !== "string" || !Object.hasOwn(ERROR_WORDS, kind.value)) return null;
      if (typeof message.value !== "string") return null;
      const other = field(obj, "other");
      return { type: "error", kind: kind.value as ErrorKind, message: message.value, ...(other.ok && typeof other.value === "string" ? { other: other.value } : {}) };
    }
    default:
      return null;
  }
}

const FALLBACK_LINE = JSON.stringify({
  type: "error",
  kind: "bad-reply",
  message: ERROR_WORDS["bad-reply"],
}) + "\n";

// One line: the event as JSON, then a newline. JSON.stringify escapes newlines
// and quotes inside strings, so a line never holds a raw newline of its own.
// Bad input or data JSON cannot hold becomes the plain bad-reply error event.
export function encodeEvent(e: ChatEvent): string {
  try {
    const clean = cleanEvent(e);
    if (clean !== null) {
      const line = JSON.stringify(clean);
      if (typeof line === "string") return line + "\n";
    }
  } catch {
    // Hostile getters, revoked proxies, cycles or big integers fall through.
  }
  return FALLBACK_LINE;
}
