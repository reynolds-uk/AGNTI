// T39-03: turns the words the phone's share sheet puts on /share into a plain state for keeping a note.

/** The most characters a note may hold, matching the record server and Chat. */
export const SHARE_LIMIT = 20000;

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
    return value[key];
  } catch {
    return undefined;
  }
}

function textOf(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function readWords(value: unknown): ShareWords {
  try {
    if (typeof URLSearchParams !== "undefined" && value instanceof URLSearchParams) {
      return {
        title: value.get("title") ?? "",
        text: value.get("text") ?? "",
        url: value.get("url") ?? "",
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
    return {
      title: params.get("title") ?? "",
      text: params.get("text") ?? "",
      url: params.get("url") ?? "",
    };
  } catch {
    return blank;
  }
}

function isWebAddress(value: string): boolean {
  if (value === "" || /\s/.test(value)) return false;
  try {
    const parsed = new URL(value);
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
    if (".,;:!?".includes(last)) {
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

const ADDRESS_IN_TEXT = /https?:\/\/[^\s<>"'`]+/gi;

function findAddressInText(text: string): FoundAddress | null {
  ADDRESS_IN_TEXT.lastIndex = 0;
  for (const match of text.matchAll(ADDRESS_IN_TEXT)) {
    const raw = match[0];
    const url = trimAddressTail(raw);
    if (!isWebAddress(url)) continue;
    const start = match.index ?? 0;
    return { url, start, end: start + raw.length };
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
