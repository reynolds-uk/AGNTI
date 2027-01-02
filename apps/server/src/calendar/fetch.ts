// Fetches a calendar from the private address the owner gave. AGNTI's own computer and the network round it are closed to such
// an address, also when it sends on to another one: whoever holds the calendar must not be able to use AGNTI to knock on doors
// inside the house. The address is a secret, so no error here ever holds it.
import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";
import { networkInterfaces } from "node:os";

export const MOST_BYTES = 15 * 1024 * 1024;
export const MOST_ADDRESS = 2_000;
const MOST_REDIRECTS = 3;
const TIME_MS = 60_000;

export type FetchWhy = "away" | "slow" | "gone" | "busy" | "refused" | "too-large" | "inside" | "not-https" | "round" | "page" | "not-a-calendar" | "no-address" | "login" | "shut" | "elsewhere";
export class FetchError extends Error {
  readonly why: FetchWhy;
  constructor(why: FetchWhy) { super(`the calendar could not be fetched: ${why}`); this.why = why; }
}

export function fetchWords(e: unknown): string {
  switch (e instanceof FetchError ? e.why : "failed") {
    case "away": return "The address could not be reached. Check the network and that the address is whole.";
    case "slow": return "It took too long to answer.";
    case "gone": return "There is no calendar at this address now. It may have been reset. Copy it again from your calendar.";
    case "busy": return "The other side is busy or has a problem of its own.";
    case "refused": return "The other side does not let AGNTI read it. Copy the private address, the one that needs no sign-in.";
    case "too-large": return "It is larger than 15 MB, which is more than AGNTI reads.";
    case "inside": return "That address is on this computer or on your own network. AGNTI reads calendars from the internet only.";
    case "not-https": return "It sends AGNTI on to an address that is not https, so nothing was read.";
    case "round": return "It sends AGNTI from one address to another without end.";
    case "page": return "That is a web page and not a calendar. Look for the address that ends in .ics.";
    case "not-a-calendar": return "What is at that address is not a calendar that AGNTI can read.";
    case "no-address": return "The address of this calendar is no longer on this computer, or others could read its file. Take the calendar away and add it again.";
    case "login": return "The app password of its account is no longer good. Open that mailbox under Your mail, and put in a new one.";
    case "shut": return "This account doesn't let AGNTI read its calendars with an app password. Its private address still works: add the calendar with that.";
    case "elsewhere": return "The account sends AGNTI on to another company, so nothing was sent there.";
    default: return "It could not be read, and AGNTI does not know why.";
  }
}

/** Reads what the owner pasted. webcal:// is how some calendars write https://. */
export function readAddress(raw: unknown): { ok: true; address: string } | { ok: false; error: string } {
  const no = (error: string): { ok: false; error: string } => ({ ok: false, error });
  if (typeof raw !== "string" || raw.trim() === "") return no("Paste the address of your calendar.");
  const text = raw.trim();
  if (text.length > MOST_ADDRESS) return no("That address is too long.");
  if (/\s/.test(text)) return no("That is not one web address. Paste the address alone.");
  const plain = text.replace(/^webcals?:\/\//i, "https://");
  let url: URL;
  try { url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(plain) ? plain : `https://${plain}`); } catch { return no("That is not a web address."); }
  if (url.protocol !== "https:") return no("The address must start with https:// or webcal://, so that nobody on the way can read your calendar.");
  if (url.username !== "" || url.password !== "") return no("AGNTI can't use an address with a name and a password in it. Copy the private address, the one that needs no sign-in.");
  if (!url.hostname.includes(".") && !url.hostname.startsWith("[")) return no("That is not a web address.");
  url.hash = "";
  return { ok: true, address: url.href };
}
export const hostOf = (address: string): string => { try { return new URL(address).host; } catch { return ""; } };

const CLOSED = new BlockList();
// Written as numbers and bits: this computer, private networks, shared and link addresses, tests, and those for many at once.
for (const [a, b, c, bits] of [[0, 0, 0, 8], [10, 0, 0, 8], [100, 64, 0, 10], [127, 0, 0, 8], [169, 254, 0, 16], [172, 16, 0, 12], [192, 0, 0, 24], [192, 0, 2, 24], [192, 88, 99, 24], [192, 168, 0, 16], [198, 18, 0, 15], [198, 51, 100, 24], [203, 0, 113, 24], [224, 0, 0, 3]] as const) {
  CLOSED.addSubnet([a, b, c, 0].join("."), bits, "ipv4");
}
for (const [net, bits] of [["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20]] as const) CLOSED.addSubnet(net, bits, "ipv6");
const OPEN = new BlockList();
// Everything in use on the open internet is in here.
OPEN.addSubnet("2000::", 3, "ipv6");
/** An address of the old kind written inside one of the new kind, by a network that has only the new. */
const INSIDE_NEW = /^(?:::ffff:|64:ff9b::)(?:(\d+\.\d+\.\d+\.\d+)|([0-9a-f]{1,4}):([0-9a-f]{1,4}))$/i;

/** Whether an address of the new kind is in a network this computer stands in: at home these are on the open internet too. */
export function isNear(ip: string, mine = networkInterfaces()): boolean {
  const near = new BlockList();
  for (const a of Object.values(mine).flatMap((all) => all ?? [])) if (isIP(a.address) === 6 && OPEN.check(a.address, "ipv6")) near.addSubnet(a.address, 64, "ipv6");
  return near.check(ip, "ipv6");
}

/** Whether a number address is on the open internet, and not one of the house. */
export function isOutside(ip: string): boolean {
  if (isIP(ip) === 4) return !CLOSED.check(ip, "ipv4");
  if (isIP(ip) !== 6) return false;
  const old = INSIDE_NEW.exec(ip);
  if (old !== null) {
    if (old[1] !== undefined) return isOutside(old[1]);
    const [high, low] = [Number.parseInt(old[2]!, 16), Number.parseInt(old[3]!, 16)];
    return isOutside([high >> 8, high & 255, low >> 8, low & 255].join("."));
  }
  return OPEN.check(ip, "ipv6") && !CLOSED.check(ip, "ipv6") && !isNear(ip);
}

export interface Net { fetchFn: typeof fetch; /** Every number address a name stands for. */ look: (host: string) => Promise<string[]> }
export const REAL_NET: Net = {
  fetchFn: (...a) => fetch(...a),
  look: async (host) => (await lookup(host, { all: true, verbatim: true })).map((a) => a.address),
};

/** What the other side said last time, by which it can tell that nothing has changed. */
export interface Marks { etag: string | null; lastModified: string | null }
export type Fetched = { changed: false } | ({ changed: true; file: Buffer } & Marks);

const mark = (v: string | null): string | null => (v !== null && v.length <= 300 && /^[\x20-\x7e]+$/.test(v) ? v : null);

async function checked<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  signal.throwIfAborted();
  return await Promise.race([work, new Promise<never>((_, no) => { signal.addEventListener("abort", () => no(signal.reason as Error), { once: true }); })]);
}

/** Fetches the calendar, or says that it is as it was. Throws a FetchError. */
export async function fetchCalendar(address: string, marks: Marks | null, net: Net, halt: AbortSignal): Promise<Fetched> {
  const slow = AbortSignal.timeout(TIME_MS);
  const signal = AbortSignal.any([halt, slow]);
  try {
    let url = new URL(address);
    for (let hop = 0; ; hop++) {
      if (url.protocol !== "https:") throw new FetchError("not-https");
      if (url.username !== "" || url.password !== "") throw new FetchError("refused");
      // Looked at before each request. Node looks the name up once more when it connects, and could be given another answer
      // then. A door inside the house would still have to show the certificate of this name before it is sent a word.
      const ips = await checked(net.look(url.hostname.replace(/^\[|\]$/g, "")), signal);
      if (ips.length === 0) throw new FetchError("away");
      if (!ips.every(isOutside)) throw new FetchError("inside");
      const res = await net.fetchFn(url, {
        redirect: "manual", signal, credentials: "omit",
        headers: { Accept: "text/calendar, */*;q=0.1", "User-Agent": "AGNTI", ...(marks?.etag ? { "If-None-Match": marks.etag } : {}), ...(marks?.lastModified ? { "If-Modified-Since": marks.lastModified } : {}) },
      });
      if (res.status !== 200) void res.body?.cancel().catch(() => {});
      if ([301, 302, 303, 307, 308].includes(res.status)) {
        const to = res.headers.get("location");
        if (to === null) throw new FetchError("gone");
        if (hop >= MOST_REDIRECTS) throw new FetchError("round");
        try { url = new URL(to, url); } catch { throw new FetchError("gone"); }
        continue;
      }
      if (res.status === 304 && marks !== null) return { changed: false };
      if (res.status === 404 || res.status === 410) throw new FetchError("gone");
      if (res.status === 408 || res.status === 429 || res.status >= 500) throw new FetchError("busy");
      if (res.status !== 200 || res.body === null) throw new FetchError("refused");
      const parts: Uint8Array[] = [];
      let size = 0;
      for await (const part of res.body as unknown as AsyncIterable<Uint8Array>) {
        // Counted as it comes in, and after it was unpacked, whatever the other side said its size would be.
        size += part.length;
        if (size > MOST_BYTES) throw new FetchError("too-large");
        parts.push(part);
      }
      const file = Buffer.concat(parts);
      const start = file.subarray(0, 1_000).toString("utf8").replace(/^\ufeff/, "").trimStart();
      if (!/^BEGIN:VCALENDAR/i.test(start)) throw new FetchError(/^<(?:!doctype|html|\?xml|head)/i.test(start) ? "page" : "not-a-calendar");
      return { changed: true, file, etag: mark(res.headers.get("etag")), lastModified: mark(res.headers.get("last-modified")) };
    }
  } catch (e) {
    if (e instanceof FetchError) throw e;
    throw new FetchError(slow.aborted ? "slow" : "away");
  }
}
