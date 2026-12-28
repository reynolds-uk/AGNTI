// T39-03: turns the words the phone's share sheet puts on /share into a plain state for keeping a note.
// T66-35: sharing keeps the same kind and project as Add a note and can be left without keeping anything.
import { KIND_LABEL } from "./kinds.ts";
import type { Kind } from "./api.ts";
import { checkCapture, captureRequestBody, emptyCaptureDraft } from "./capture-model.ts";
import type { CaptureBody, CaptureDraft, CaptureDraftErrors, CaptureProject } from "./capture-model.ts";

/** The most characters a note may hold, matching the record server and Chat. */
export const SHARE_LIMIT = 20000;

export const SHARE_TITLE = "Share to AGNTI";
export const SHARE_TEXT_LABEL = "Note";
export const SHARE_KEEP_LABEL = "Keep";
export const SHARE_DONT_KEEP_LABEL = "Don't keep";
export const SHARE_NOTHING_KEPT_LINE = "Nothing was kept";
export const SHARE_OPEN_ITEM_LABEL = "Open item";
export const SHARE_UNDO_LABEL = "Undo";
export const SHARE_KEPT_ERROR_FALLBACK = "The note could not be taken back.";
export const SHARE_LEAVE_PATH = "/today";

export const SHARE_EMPTY_TITLE = "Nothing to keep";
export const SHARE_EMPTY_BODY = "Share a page or some text to AGNTI from another app.";
export const SHARE_TOO_LONG_TITLE = "Too much to keep";
export const SHARE_TOO_LONG_REASON = "Shared text must be 20,000 characters or fewer.";

export interface ShareWords {
  title: string;
  text: string;
  url: string;
}

export type ShareCheck =
  | { kind: "empty"; title: string; body: string }
  | { kind: "too-long"; title: string; reason: string; limit: number }
  | { kind: "ready"; text: string };

export type ShareState =
  | { kind: "empty"; title: string; body: string }
  | { kind: "too-long"; title: string; reason: string; limit: number; source: string | null }
  | { kind: "ready"; text: string; source: string | null };

function isObjectLike(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function readField(value: unknown, key: string): unknown {
  if (!isObjectLike(value)) return undefined;
  try {
    if (!Object.hasOwn(value, key)) return undefined;
    return value[key];
  } catch {
    return undefined;
  }
}

const CONTROL_EXCEPT_WHITESPACE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g;

function textOf(value: unknown): string {
  return typeof value === "string" ? value.replace(CONTROL_EXCEPT_WHITESPACE, "").trim() : "";
}

function readWords(value: unknown): ShareWords {
  try {
    if (typeof URLSearchParams !== "undefined" && value instanceof URLSearchParams) {
      return {
        title: textOf(value.get("title")),
        text: textOf(value.get("text")),
        url: textOf(value.get("url")),
      };
    }
  } catch {
    // An odd value is read as a plain object below.
  }
  return {
    title: textOf(readField(value, "title")),
    text: textOf(readField(value, "text")),
    url: textOf(readField(value, "url")),
  };
}

/** Reads the title, text and url query words on /share without throwing on any input. */
export function shareWordsFromSearch(search: unknown): ShareWords {
  const blank: ShareWords = { title: "", text: "", url: "" };
  if (typeof search !== "string") return blank;
  const query = search.startsWith("?") ? search.slice(1) : search;
  try {
    const params = new URLSearchParams(query);
    const title = params.get("title");
    const text = params.get("text");
    const url = params.get("url");
    return {
      title: typeof title === "string" ? title : "",
      text: typeof text === "string" ? text : "",
      url: typeof url === "string" ? url : "",
    };
  } catch {
    return blank;
  }
}

const INVISIBLE_OR_CONTROL = /[\u0000-\u001F\u007F-\u009F\u00AD\u061C\u180E\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/;

function isWebAddress(value: string): boolean {
  if (value === "" || /\s/.test(value) || INVISIBLE_OR_CONTROL.test(value)) return false;
  try {
    const parsed = new URL(value);
    if (parsed.username !== "" || parsed.password !== "") return false;
    return (parsed.protocol === "http:" || parsed.protocol === "https:") && parsed.hostname !== "";
  } catch {
    return false;
  }
}

function webAddress(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return isWebAddress(trimmed) ? trimmed : null;
}

function countChar(text: string, char: string): number {
  let n = 0;
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === char) n += 1;
  }
  return n;
}

function trimAddressTail(candidate: string): string {
  let out = candidate;
  for (;;) {
    const last = out[out.length - 1];
    if (!last) return out;
    if (".,;:!?".includes(last) || INVISIBLE_OR_CONTROL.test(last)) {
      out = out.slice(0, -1);
      continue;
    }
    if (last === ")" && countChar(out, "(") < countChar(out, ")")) {
      out = out.slice(0, -1);
      continue;
    }
    if (last === "]" && countChar(out, "[") < countChar(out, "]")) {
      out = out.slice(0, -1);
      continue;
    }
    if (last === "}" && countChar(out, "{") < countChar(out, "}")) {
      out = out.slice(0, -1);
      continue;
    }
    return out;
  }
}

interface FoundAddress {
  url: string;
  start: number;
  end: number;
}

const ADDRESS_IN_TEXT = /https?:\/\/[^\s<>'"`\u201C\u201D\u2018\u2019]+/gi;

function wrapperCloser(opener: string): string {
  if (opener === "(") return ")";
  if (opener === "[") return "]";
  if (opener === "{") return "}";
  if (opener === "<") return ">";
  if (opener === "\"") return "\"";
  if (opener === "'") return "'";
  if (opener === "\u201C") return "\u201D";
  if (opener === "\u2018") return "\u2019";
  return "";
}

const TOKEN_OPENERS = new Set(["(", "[", "{", "<", "\"", "'", "\u201C", "\u2018"]);

function startsAddress(text: string, index: number): boolean {
  let start = index;
  while (start > 0 && !/\s/.test(text[start - 1])) start -= 1;
  for (let i = start; i < index; i += 1) {
    if (!TOKEN_OPENERS.has(text[i])) return false;
  }
  return true;
}

function findAddressInText(text: string): FoundAddress | null {
  ADDRESS_IN_TEXT.lastIndex = 0;
  for (const match of text.matchAll(ADDRESS_IN_TEXT)) {
    const raw = match[0];
    const index = match.index ?? 0;
    if (!startsAddress(text, index)) continue;
    const url = trimAddressTail(raw);
    if (!isWebAddress(url)) continue;
    let start = index;
    let end = start + raw.length;
    const opener = start > 0 ? text[start - 1] : "";
    const closer = wrapperCloser(opener);
    if (closer !== "") {
      const closedInMatch = raw.slice(url.length).includes(closer);
      const closedAfterMatch = text[end] === closer;
      if (closedInMatch || closedAfterMatch) {
        start -= 1;
        if (closedAfterMatch) end += 1;
      }
    }
    return { url, start, end };
  }
  return null;
}

function withoutAddress(text: string, found: FoundAddress): string {
  const left = text.slice(0, found.start).replace(/[ \t]+$/, "");
  const right = text.slice(found.end).replace(/^[ \t]+/, "");
  if (left === "") return right.trim();
  if (right === "") return left.trim();
  const gap = left.endsWith("\n") || right.startsWith("\n") ? "" : " ";
  return `${left}${gap}${right}`.trim();
}

/** The plain state for an editable draft note: nothing, too long with the limit, or ready. */
export function shareCheck(value: unknown): ShareCheck {
  const text = typeof value === "string" ? value.trim() : "";
  if (text === "") {
    return { kind: "empty", title: SHARE_EMPTY_TITLE, body: SHARE_EMPTY_BODY };
  }
  if ([...text].length > SHARE_LIMIT) {
    return {
      kind: "too-long",
      title: SHARE_TOO_LONG_TITLE,
      reason: SHARE_TOO_LONG_REASON,
      limit: SHARE_LIMIT,
    };
  }
  return { kind: "ready", text };
}

/** Turns what was shared into the note to keep and the address it came from, or a plain state. */
export function shareState(input: unknown): ShareState {
  const words = readWords(input);
  const inText = findAddressInText(words.text);
  const source = webAddress(words.url) ?? inText?.url ?? null;
  const selected = inText ? withoutAddress(words.text, inText) : words.text;

  let keep = selected;
  if (keep === "") keep = words.title;
  if (keep === "") keep = source ?? words.text;

  const checked = shareCheck(keep);
  if (checked.kind === "ready") return { kind: "ready", text: checked.text, source };
  if (checked.kind === "too-long") {
    return { ...checked, source };
  }
  return checked;
}

export interface ShareKeepReady {
  ok: true;
  body: CaptureBody;
  request: ReturnType<typeof captureRequestBody>;
}

export interface ShareKeepRefused {
  ok: false;
  errors: CaptureDraftErrors;
}

/** The draft the share screen starts on: the shared words, a note first, and the last project used on this device. */
export function shareStartDraft(
  state: ShareState,
  lastProject: CaptureProject | null = null,
): CaptureDraft {
  const draft = emptyCaptureDraft(lastProject);
  return state.kind === "ready" ? { ...draft, text: state.text } : draft;
}

/** Checks the shared draft the same way Add a note does and builds its request: the same text, kind, project and confidential switch. */
export function shareRequestBody(
  draft: CaptureDraft,
  now: Date = new Date(),
  confidential: boolean = false,
): ShareKeepReady | ShareKeepRefused {
  const checked = checkCapture(draft, now, confidential);
  if (!checked.ok) return checked;
  return { ok: true, body: checked.body, request: captureRequestBody(checked.body) };
}

/** The quiet words after Keep: "Kept as a note in your record", or "Kept as a promise in Kitchen refit". */
export function shareKeptLine(kind: Kind, projectName: unknown = ""): string {
  const key = typeof kind === "string" ? kind : "";
  const label = (Object.hasOwn(KIND_LABEL, key) ? KIND_LABEL[key as Kind] : "Note").toLowerCase();
  const name = typeof projectName === "string" ? projectName.trim() : "";
  return name === "" ? `Kept as a ${label} in your record` : `Kept as a ${label} in ${name}`;
}

export interface ShareDontKeep {
  kept: false;
  line: string;
  path: string;
}

/** Don't keep leaves the share screen without saving and says plainly that nothing was kept. */
export function shareDontKeep(): ShareDontKeep {
  return { kept: false, line: SHARE_NOTHING_KEPT_LINE, path: SHARE_LEAVE_PATH };
}
