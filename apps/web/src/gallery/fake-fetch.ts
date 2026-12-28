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

function parseKey(key: string): ParsedKey | null {
  const match = /^\s*(\S+)\s+(.+?)\s*$/.exec(key);
  if (!match) return null;
  const path = match[2].startsWith("/") ? match[2] : `/${match[2]}`;
  return { method: match[1].toUpperCase(), path };
}

function requestAddress(input: RequestInfo | URL): string {
  if (typeof input === "string") return input;
  if (typeof URL !== "undefined" && input instanceof URL) return input.href;
  if (typeof input === "object" && input !== null) {
    const withUrl = input as { url?: unknown; href?: unknown };
    if (typeof withUrl.url === "string") return withUrl.url;
    if (typeof withUrl.href === "string") return withUrl.href;
  }
  return String(input);
}

function requestMethod(input: RequestInfo | URL, init?: RequestInit): string {
  if (typeof init?.method === "string" && init.method.trim() !== "") {
    return init.method.trim().toUpperCase();
  }
  if (typeof input === "object" && input !== null && !(input instanceof URL)) {
    const method = (input as { method?: unknown }).method;
    if (typeof method === "string" && method.trim() !== "") return method.trim().toUpperCase();
  }
  return "GET";
}

function splitAddress(address: string): { path: string; full: string } {
  try {
    const url = new URL(address, "http://gallery.invalid");
    return { path: url.pathname, full: `${url.pathname}${url.search}` };
  } catch {
    const withoutHash = address.split("#")[0] ?? "";
    const queryAt = withoutHash.indexOf("?");
    const rawPath = queryAt === -1 ? withoutHash : withoutHash.slice(0, queryAt);
    const path = (rawPath.startsWith("/") ? rawPath : `/${rawPath}`) || "/";
    const full = withoutHash.startsWith("/") ? withoutHash : `/${withoutHash}`;
    return { path, full };
  }
}

function matchesPrefix(target: { path: string; full: string }, prefix: string): boolean {
  if (prefix.includes("?")) return target.full.startsWith(prefix);
  if (target.path === prefix) return true;
  if (prefix.endsWith("/")) return target.path.startsWith(prefix);
  return target.path.startsWith(`${prefix}/`);
}

/** The longest matching reply key wins; no match is a plain 404 JSON reply. */
export function replyFor(
  replies: Record<string, Reply>,
  method: string,
  address: string,
): Reply {
  const wanted = method.trim().toUpperCase();
  const target = splitAddress(address);
  let best: Reply | null = null;
  let bestLength = -1;
  for (const [key, reply] of Object.entries(replies)) {
    const parsed = parseKey(key);
    if (!parsed || parsed.method !== wanted) continue;
    if (!matchesPrefix(target, parsed.path)) continue;
    if (parsed.path.length > bestLength) {
      best = reply;
      bestLength = parsed.path.length;
    }
  }
  return best ?? { status: 404, body: { error: "Not found" } };
}

function respond(reply: GalleryReply): Response {
  const status = reply.status;
  const empty = status === 204 || status === 205 || status === 304;
  const encoded = JSON.stringify(reply.body);
  const body = empty ? null : encoded === undefined ? "null" : encoded;
  return new Response(body, {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

/** The answer a made-up gallery state gives to one fetch call. */
export function fetchFromGallery(
  replies: Record<string, Reply>,
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  const reply = replyFor(replies, requestMethod(input, init), requestAddress(input));
  if ("fail" in reply) return Promise.reject(new TypeError("Failed to fetch"));
  if ("wait" in reply) return new Promise<Response>(() => {});
  return Promise.resolve(respond(reply));
}

/** Replace fetch on the target and return a function that puts the real one back. */
export function installFakeFetch(
  replies: Record<string, Reply>,
  target: FetchTarget = window,
): () => void {
  const original = target.fetch;
  const fake = ((input: RequestInfo | URL, init?: RequestInit) =>
    fetchFromGallery(replies, input, init)) as typeof fetch;
  target.fetch = fake;
  return () => {
    target.fetch = original;
  };
}
