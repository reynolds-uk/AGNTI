// Answers the web app's fetch calls from a state's made-up replies.

export interface GalleryReply {
  status: number;
  body: unknown;
}

export type Reply = GalleryReply | { fail: true } | { wait: true };

export interface GalleryState {
  surface: string;
  state: string;
  note?: string;
  replies: Record<string, Reply>;
}

export interface FetchTarget {
  fetch: typeof fetch;
}

interface ParsedKey {
  method: string;
  path: string;
}

type ClassifiedReply =
  | { kind: "fail" }
  | { kind: "wait" }
  | { kind: "reply"; status: number; body: unknown }
  | { kind: "invalid" };

const NOT_FOUND_MESSAGE = "Not found";
const BAD_REPLY_MESSAGE = "The gallery reply could not be read.";

function own(obj: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

function stringOrEmpty(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function parseKey(key: string): ParsedKey | null {
  const match = /^\s*(\S+)\s+(.+?)\s*$/.exec(key);
  if (!match) return null;
  const path = match[2].startsWith("/") ? match[2] : `/${match[2]}`;
  return { method: match[1].toUpperCase(), path };
}

function requestAddress(input: RequestInfo | URL): string {
  try {
    if (typeof input === "string") return input;
    if (typeof URL !== "undefined" && input instanceof URL) return input.href;
    if (typeof input === "object" && input !== null) {
      const withUrl = input as { url?: unknown; href?: unknown };
      if (typeof withUrl.url === "string") return withUrl.url;
      if (typeof withUrl.href === "string") return withUrl.href;
    }
    return String(input);
  } catch {
    return "";
  }
}

function requestMethod(input: RequestInfo | URL, init?: RequestInit): string {
  try {
    const method = init?.method;
    if (typeof method === "string" && method.trim() !== "") {
      return method.trim().toUpperCase();
    }
  } catch {
    // Fall through to the request and then to GET.
  }
  try {
    if (typeof input === "object" && input !== null && !(input instanceof URL)) {
      const method = (input as { method?: unknown }).method;
      if (typeof method === "string" && method.trim() !== "") {
        return method.trim().toUpperCase();
      }
    }
  } catch {
    // Fall through to GET.
  }
  return "GET";
}

function splitAddress(address: string): { path: string; full: string } {
  const text = typeof address === "string" ? address : "";
  try {
    const url = new URL(text, "http://gallery.invalid");
    return { path: url.pathname, full: `${url.pathname}${url.search}` };
  } catch {
    const withoutHash = text.split("#")[0] ?? "";
    const queryAt = withoutHash.indexOf("?");
    const rawPath = queryAt === -1 ? withoutHash : withoutHash.slice(0, queryAt);
    const path = (rawPath.startsWith("/") ? rawPath : `/${rawPath}`) || "/";
    const full = withoutHash.startsWith("/") ? withoutHash : `/${withoutHash}`;
    return { path, full };
  }
}

function matchesPrefix(target: { path: string; full: string }, prefix: string): boolean {
  if (prefix.includes("?")) {
    return target.full === prefix || target.full.startsWith(`${prefix}&`);
  }
  if (target.path === prefix) return true;
  if (prefix.endsWith("/")) return target.path.startsWith(prefix);
  return target.path.startsWith(`${prefix}/`);
}

function classifyReply(raw: unknown): ClassifiedReply {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return { kind: "invalid" };
  }
  try {
    const reply = raw as Record<string, unknown>;
    if (own(reply, "fail") && reply.fail === true) return { kind: "fail" };
    if (own(reply, "wait") && reply.wait === true) return { kind: "wait" };
    if (!own(reply, "status")) return { kind: "invalid" };
    const status = reply.status;
    if (
      typeof status !== "number" ||
      !Number.isInteger(status) ||
      status < 200 ||
      status > 599
    ) {
      return { kind: "invalid" };
    }
    const body = own(reply, "body") ? reply.body : undefined;
    return { kind: "reply", status, body };
  } catch {
    return { kind: "invalid" };
  }
}

function plainReply(status: number, message: string): GalleryReply {
  return { status, body: { error: message } };
}

function errorResponse(status: number, message: string): Response {
  const safeStatus =
    Number.isInteger(status) && status >= 200 && status <= 599 ? status : 500;
  try {
    return new Response(JSON.stringify({ error: message }), {
      status: safeStatus,
      headers: { "Content-Type": "application/json" },
    });
  } catch {
    return new Response(JSON.stringify({ error: BAD_REPLY_MESSAGE }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }
}

function encodeBody(body: unknown): string | null {
  try {
    const encoded = JSON.stringify(body);
    return encoded === undefined ? "null" : encoded;
  } catch {
    return null;
  }
}

function respondReply(status: number, body: unknown): Response {
  const empty = status === 204 || status === 205 || status === 304;
  if (empty) {
    try {
      return new Response(null, {
        status,
        headers: { "Content-Type": "application/json" },
      });
    } catch {
      return errorResponse(500, BAD_REPLY_MESSAGE);
    }
  }
  const encoded = encodeBody(body);
  if (encoded === null) return errorResponse(500, BAD_REPLY_MESSAGE);
  try {
    return new Response(encoded, {
      status,
      headers: { "Content-Type": "application/json" },
    });
  } catch {
    return errorResponse(500, BAD_REPLY_MESSAGE);
  }
}

/** The longest matching reply key wins; no match is a plain 404 JSON reply. */
export function replyFor(
  replies: Record<string, Reply>,
  method: string,
  address: string,
): Reply {
  const wanted = stringOrEmpty(method).trim().toUpperCase();
  const target = splitAddress(stringOrEmpty(address));
  let best: unknown = undefined;
  let found = false;
  let bestLength = -1;

  let entries: Array<[string, unknown]> = [];
  try {
    if (typeof replies === "object" && replies !== null) {
      entries = Object.entries(replies);
    }
  } catch {
    entries = [];
  }

  for (const [key, reply] of entries) {
    const parsed = parseKey(key);
    if (!parsed || parsed.method !== wanted) continue;
    if (!matchesPrefix(target, parsed.path)) continue;
    if (parsed.path.length > bestLength) {
      best = reply;
      found = true;
      bestLength = parsed.path.length;
    }
  }
  if (!found) return plainReply(404, NOT_FOUND_MESSAGE);

  const classified = classifyReply(best);
  if (classified.kind === "invalid") return plainReply(500, BAD_REPLY_MESSAGE);
  return best as Reply;
}

/** The answer a made-up gallery state gives to one fetch call. */
export function fetchFromGallery(
  replies: Record<string, Reply>,
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  try {
    const reply = replyFor(replies, requestMethod(input, init), requestAddress(input));
    const classified = classifyReply(reply);
    if (classified.kind === "fail") return Promise.reject(new TypeError("Failed to fetch"));
    if (classified.kind === "wait") return new Promise<Response>(() => {});
    if (classified.kind === "invalid") {
      return Promise.resolve(errorResponse(500, BAD_REPLY_MESSAGE));
    }
    return Promise.resolve(respondReply(classified.status, classified.body));
  } catch {
    return Promise.resolve(errorResponse(500, BAD_REPLY_MESSAGE));
  }
}

interface InstallLayer {
  fake: typeof fetch;
}

interface InstallState {
  base: typeof fetch;
  layers: InstallLayer[];
}

const installs = new WeakMap<FetchTarget, InstallState>();

/** Replace fetch on the target and return a function that puts the real one back. */
export function installFakeFetch(
  replies: Record<string, Reply>,
  target: FetchTarget = window,
): () => void {
  const existing = installs.get(target);
  const base = existing ? existing.base : target.fetch;
  const fake = ((input: RequestInfo | URL, init?: RequestInit) =>
    fetchFromGallery(replies, input, init)) as typeof fetch;
  const layer: InstallLayer = { fake };
  const state = existing ?? { base, layers: [] };
  state.layers.push(layer);
  installs.set(target, state);
  target.fetch = fake;

  let restored = false;
  return () => {
    if (restored) return;
    restored = true;
    const index = state.layers.indexOf(layer);
    if (index !== -1) state.layers.splice(index, 1);
    if (target.fetch === fake) {
      const top = state.layers[state.layers.length - 1];
      target.fetch = top ? top.fake : state.base;
    }
    if (state.layers.length === 0) installs.delete(target);
  };
}
