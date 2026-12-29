// The Workshop's way to the web for a research job: a private search on this machine, and a careful reader.
// It runs as the helper, outside the sandbox. The engine never reaches it and never sees an address it can use:
// it is handed words (packages/engines/src/web-research.ts).
//
// What a page's address may be is decided here, because a page found by a search can point anywhere:
//   - https only, on its usual port, with no user name or password in it
//   - a named host whose every address is on the public internet, so never this machine, the home network,
//     the private network that joins the owner's machines, or a cloud machine's own details page
//   - the address that was checked is the one connected to, so a name cannot change between the two
//   - each redirect is checked the same way, and there are at most three
import { lookup } from "node:dns/promises";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import type { RequestOptions } from "node:https";
import { BlockList, isIP } from "node:net";
import { networkInterfaces } from "node:os";
import { pageText, pageTitle } from "../../../packages/engines/src/web-text.ts";
import type { FoundPage } from "../../../packages/engines/src/web-research.ts";

const NOT_PUBLIC = new BlockList();
// The reserved ranges of the internet itself, as numbers: this repository's own check refuses any address that
// looks like one on somebody's private network, and it is right to.
for (const [bits, ...net] of [
  [8, 0], [8, 10], [10, 100, 64], [8, 127], [16, 169, 254], [12, 172, 16], [24, 192, 0, 0], [24, 192, 0, 2],
  [24, 192, 88, 99], [16, 192, 168], [15, 198, 18], [24, 198, 51, 100], [24, 203, 0, 113], [3, 224],
]) NOT_PUBLIC.addSubnet([...net, 0, 0, 0].slice(0, 4).join("."), bits, "ipv4");
for (const [net, bits] of [["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20]] as const) NOT_PUBLIC.addSubnet(net, bits, "ipv6");
const GLOBAL_V6 = new BlockList();
GLOBAL_V6.addSubnet("2000::", 3, "ipv6");

/** True only for an address on the public internet. Anything not understood is not public. */
export function isPublicAddress(address: string): boolean {
  const kind = isIP(address);
  if (kind === 4) return !NOT_PUBLIC.check(address, "ipv4");
  if (kind === 6 && !address.includes("%")) return GLOBAL_V6.check(address, "ipv6") && !NOT_PUBLIC.check(address, "ipv6");
  return false;
}

/** True for an address on a network this machine is itself on. A home has public addresses too: every machine on it may
 * have one of version 6, and being public it would pass the check above. */
export function isOwnNetwork(address: string, nets: ReturnType<typeof networkInterfaces> = networkInterfaces()): boolean {
  const kind = isIP(address);
  const own = new BlockList();
  for (const n of Object.values(nets).flatMap((list) => list ?? [])) {
    const bits = Number(n.cidr?.split("/")[1]);
    if (n.cidr && bits > 0 && isPublicAddress(n.address)) own.addSubnet(n.address, bits, isIP(n.address) === 4 ? "ipv4" : "ipv6");
  }
  return kind !== 0 && own.check(address, kind === 4 ? "ipv4" : "ipv6");
}

/** The address of a page that may be read, or null. Whether its host is public is checked when it is looked up. */
export function readableUrl(value: unknown, base?: string): URL | null {
  if (typeof value !== "string" || value.length > 2000) return null;
  let url: URL;
  try { url = new URL(value, base); } catch { return null; }
  if (url.protocol !== "https:" || url.port !== "" || url.username !== "" || url.password !== "") return null;
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (host.startsWith("[") || isIP(host) !== 0 || !host.includes(".") || /\.(local|localhost|internal|home|lan|arpa|test|invalid|onion)$/.test(host)) return null;
  url.hash = "";
  // Written out in full an address can be much longer than it was given.
  return url.href.length > 2000 ? null : url;
}

export interface Reply {
  status: number;
  type: string;
  location: string | null;
  body: Buffer;
  /** More was sent than may be read. */
  cut: boolean;
}

export interface WebDeps {
  resolve(host: string): Promise<string[]>;
  /** Asks one host, at the one address already checked. */
  get(url: URL, address: string, limits: { maxBytes: number; timeoutMs: number }, signal: AbortSignal): Promise<Reply>;
}

export const MAX_PAGE_BYTES = 1_000_000;
const PAGE_TIMEOUT_MS = 10_000;
const MAX_REDIRECTS = 3;
const MAX_SEARCH_BYTES = 2_000_000;
const SEARCH_TIMEOUT_MS = 25_000;
/** How long a host's name may take to be looked up: the system's own lookup cannot be ended, only left. */
const LOOKUP_TIMEOUT_MS = 10_000;
/** All the searching and reading for one job. What has been read by then is what the job gets. */
const GATHER_TIMEOUT_MS = 120_000;
/** Pages tried for one job, whether or not they can be read. */
const MAX_TRIED = 16;
/** Pages read at the same time. */
const AT_ONCE = 4;

/** The promise, or a rejection as soon as the signal says so. What the promise does later is nobody's concern. */
function unlessEnded<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const end = () => reject(new Error("there was no answer in time"));
    if (signal.aborted) end();
    signal.addEventListener("abort", end, { once: true });
    work.then(resolve, reject).finally(() => signal.removeEventListener("abort", end));
  });
}

/** One request, read up to a limit. Nothing compressed is asked for, so what arrives is what is counted. */
export function getOnce(
  send: typeof httpRequest, options: RequestOptions, limits: { maxBytes: number; timeoutMs: number }, signal: AbortSignal,
): Promise<Reply> {
  // Ended already: not even a connection is opened.
  if (signal.aborted) return Promise.reject(new Error("there was no answer in time"));
  const both = AbortSignal.any([signal, AbortSignal.timeout(limits.timeoutMs)]);
  // Settled by the signal too, whatever the request says: a reply can end one without any event that tells of it.
  return unlessEnded(new Promise<Reply>((resolve, reject) => {
    const req = send({ ...options, method: "GET", agent: false, signal: both, maxHeaderSize: 32_768 }, (res) => {
      // One buffer, so a reply sent a byte at a time costs no more than any other.
      const body = Buffer.allocUnsafe(limits.maxBytes);
      let size = 0;
      const finish = (cut: boolean) => resolve({
        status: res.statusCode ?? 0,
        type: String(res.headers["content-type"] ?? ""),
        location: typeof res.headers.location === "string" ? res.headers.location : null,
        body: body.subarray(0, size),
        cut,
      });
      if (res.headers["content-encoding"] !== undefined && res.headers["content-encoding"] !== "identity") {
        res.destroy();
        reject(new Error("the page came compressed"));
        return;
      }
      res.on("data", (b: Buffer) => {
        const over = b.length > limits.maxBytes - size;
        size += b.copy(body, size);
        if (over) { finish(true); res.destroy(); }
      });
      res.on("end", () => finish(false));
      res.on("error", reject);
    });
    req.on("error", reject);
    // A server may answer "switching protocols". Nobody asked it to, and with no listener nothing at all is said.
    req.on("upgrade", (_res, socket) => { socket.destroy(); reject(new Error("the page is not a page")); });
    req.end();
  }), both);
}

export const nodeWebDeps: WebDeps = {
  async resolve(host) {
    return (await lookup(host, { all: true, verbatim: true })).map((a) => a.address);
  },
  get(url, address, limits, signal) {
    return getOnce(httpsRequest, {
      // The checked address is connected to; the host's own name is still what its certificate must match.
      host: address, servername: url.hostname, port: 443, path: `${url.pathname}${url.search}`,
      headers: { host: url.hostname, "user-agent": "AGNTI (one person's research)", accept: "text/html, text/plain;q=0.9", "accept-encoding": "identity", "accept-language": "en" },
    }, limits, signal);
  },
};

function decoded(reply: Reply): string {
  const named = /charset\s*=\s*"?([A-Za-z0-9._-]{2,40})/i.exec(reply.type)?.[1]
    ?? /<meta[^>]{0,200}charset\s*=\s*["']?([A-Za-z0-9._-]{2,40})/i.exec(reply.body.subarray(0, 2048).toString("latin1"))?.[1];
  try { return new TextDecoder(named ?? "utf-8").decode(reply.body); } catch { return reply.body.toString("utf8"); }
}

export class Web {
  private readonly searchPort: number;
  private readonly deps: WebDeps;
  private readonly times: { lookupMs: number; gatherMs: number };

  constructor(searchPort: number, deps: WebDeps = nodeWebDeps, times = { lookupMs: LOOKUP_TIMEOUT_MS, gatherMs: GATHER_TIMEOUT_MS }) {
    this.searchPort = searchPort;
    this.deps = deps;
    this.times = times;
  }

  /** The addresses the private search on this machine gives for a phrase. Throws when it does not answer. */
  async search(phrase: string, signal: AbortSignal): Promise<{ url: string; title: string }[]> {
    const reply = await getOnce(httpRequest, {
      host: "127.0.0.1", port: this.searchPort, path: `/search?${new URLSearchParams({ q: phrase, format: "json", safesearch: "1" })}`,
      headers: { accept: "application/json", "accept-encoding": "identity" },
    }, { maxBytes: MAX_SEARCH_BYTES, timeoutMs: SEARCH_TIMEOUT_MS }, signal);
    if (reply.status !== 200 || reply.cut) throw new Error(`the private search answered ${reply.status}`);
    let results: unknown;
    try { results = (JSON.parse(reply.body.toString("utf8")) as { results?: unknown } | null)?.results; } catch { throw new Error("the private search's answer could not be read"); }
    if (!Array.isArray(results)) throw new Error("the private search's answer could not be read");
    const found: { url: string; title: string }[] = [];
    for (const r of results.slice(0, 50)) {
      const url = readableUrl((r as { url?: unknown } | null)?.url);
      if (url === null) continue;
      const title = (r as { title?: unknown }).title;
      found.push({ url: url.href, title: typeof title === "string" ? title.slice(0, 300) : "" });
    }
    return found;
  }

  /** One page as words, or why it could not be read. */
  async read(address: string, signal: AbortSignal): Promise<{ ok: true; page: FoundPage } | { ok: false; why: string }> {
    let url = readableUrl(address);
    for (let hop = 0; url !== null && hop <= MAX_REDIRECTS; hop++) {
      let reply: Reply;
      try {
        const addresses = await unlessEnded(this.deps.resolve(url.hostname), AbortSignal.any([signal, AbortSignal.timeout(this.times.lookupMs)]));
        if (addresses.length === 0 || !addresses.every((a) => isPublicAddress(a) && !isOwnNetwork(a))) return { ok: false, why: "its address is not on the public web" };
        reply = await this.deps.get(url, addresses[0], { maxBytes: MAX_PAGE_BYTES, timeoutMs: PAGE_TIMEOUT_MS }, signal);
      } catch {
        return { ok: false, why: "it did not answer" };
      }
      if ([301, 302, 303, 307, 308].includes(reply.status)) {
        url = reply.location === null ? null : readableUrl(reply.location, url.href);
        continue;
      }
      if (reply.status !== 200) return { ok: false, why: `it answered ${reply.status}` };
      const type = reply.type.split(";")[0].trim().toLowerCase();
      if (type !== "text/html" && type !== "text/plain" && type !== "application/xhtml+xml") return { ok: false, why: "it is not a page of text" };
      const raw = decoded(reply);
      const text = pageText(type === "text/plain" ? raw.replace(/</g, "&lt;").replace(/\n/g, "<br>") : raw);
      if (text.length < 200) return { ok: false, why: "it holds almost no text" };
      return { ok: true, page: { url: url.href, title: (type === "text/plain" ? null : pageTitle(raw)) ?? "", text } };
    }
    return { ok: false, why: "it sends the reader somewhere that may not be read" };
  }

  /** Searches each phrase, then reads the best results in turn until there are enough. */
  async gather(phrases: readonly string[], want: number, ended: AbortSignal): Promise<{ pages: FoundPage[]; tried: number }> {
    const signal = AbortSignal.any([ended, AbortSignal.timeout(this.times.gatherMs)]);
    const lists: { url: string; title: string }[][] = [];
    let failure: unknown = null;
    for (const phrase of phrases) {
      try { lists.push(await this.search(phrase, signal)); } catch (e) { failure = e; }
    }
    if (lists.length === 0) throw failure instanceof Error ? failure : new Error("the private search did not answer");
    // The first result of each phrase, then the second of each, so one phrase cannot fill the list; one page to a host.
    const queue: { url: string; title: string }[] = [];
    const hosts = new Set<string>();
    for (let i = 0; i < 50; i++) {
      for (const list of lists) {
        const hit = list[i];
        if (hit === undefined) continue;
        const host = new URL(hit.url).hostname.replace(/^www\./, "");
        if (hosts.has(host)) continue;
        hosts.add(host);
        queue.push(hit);
      }
    }
    const pages: FoundPage[] = [];
    let tried = 0;
    while (tried < queue.length && pages.length < want && tried < MAX_TRIED && !signal.aborted) {
      // Never more at once than are still wanted, so no page is read for nothing; kept in the order they were found.
      const batch = queue.slice(tried, tried + Math.min(AT_ONCE, want - pages.length, MAX_TRIED - tried));
      tried += batch.length;
      const read = await Promise.all(batch.map((hit) => this.read(hit.url, signal)));
      read.forEach((r, i) => { if (r.ok) pages.push({ ...r.page, title: r.page.title || batch[i].title }); });
    }
    return { pages, tried };
  }
}
