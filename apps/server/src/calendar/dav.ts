// Reads the calendars of an account the owner connected for its mail, with the same app password (CalDAV, RFC 4791). It only ever
// asks: nothing here makes, changes or answers an event. The password goes to the account's own company and to nobody else: every
// address is looked at before it is sent there, also one that the other side sends AGNTI on to.
import { FetchError, MOST_BYTES, isOutside } from "./fetch.ts";
import type { Net } from "./fetch.ts";

/** How a company's calendars are reached. */
export interface DavPlace { /** Where the account is looked for. */ start: string; /** The password goes to no host that does not end like this. */ ends: string; /** The one calendar that stands at `start`, where the company tells of no others this way. */ only?: true }
export interface DavLogin extends Pick<DavPlace, "ends"> { user: string; password: string }
export interface DavCalendar { address: string; name: string }

const MOST_CALENDARS = 20;
const MOST_HOPS = 4;
const TIME_MS = 60_000;
const MOST_PARTS = 400_000;

/** One element of an answer. Names are kept without what stands before the colon, which each server chooses for itself. */
interface Part { name: string; text: string; parts: Part[] }

const ENTITY: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: "\"", apos: "'" };
const plain = (s: string): string => s.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z]{2,4}));/gi, (all, dec?: string, hex?: string, name?: string) => {
  if (name !== undefined) return ENTITY[name] ?? all;
  const n = dec !== undefined ? Number(dec) : Number.parseInt(hex!, 16);
  return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : "";
});

/** Reads an answer in XML. One that brings rules of its own is refused: no calendar needs them, and they are a way to make a reader choke. */
export function readXml(text: string): Part {
  if (/<!(?:DOCTYPE|ENTITY)/i.test(text)) throw new FetchError("not-a-calendar");
  const top: Part = { name: "", text: "", parts: [] }, open: Part[] = [top];
  let at = 0, count = 0;
  while (at < text.length) {
    const next = text.indexOf("<", at);
    const now = open.at(-1)!;
    if (next === -1) { now.text += plain(text.slice(at)); break; }
    if (next > at) now.text += plain(text.slice(at, next));
    if (text.startsWith("<![CDATA[", next)) { const end = text.indexOf("]]>", next); if (end === -1) throw new FetchError("not-a-calendar"); now.text += text.slice(next + 9, end); at = end + 3; continue; }
    if (text.startsWith("<!--", next)) { const end = text.indexOf("-->", next); if (end === -1) break; at = end + 3; continue; }
    const end = text.indexOf(">", next);
    if (end === -1) throw new FetchError("not-a-calendar");
    const tag = text.slice(next + 1, end);
    at = end + 1;
    if (tag.startsWith("?")) continue;
    if (tag.startsWith("/")) { if (open.length > 1) open.pop(); continue; }
    if (++count > MOST_PARTS || open.length > 50) throw new FetchError("too-large");
    const part: Part = { name: /^(?:[^\s/:>]+:)?([^\s/>]+)/.exec(tag)?.[1]?.toLowerCase() ?? "", text: "", parts: [] };
    // Which kinds of thing a calendar holds stands in a name beside the element, and not inside it.
    const named = /\sname\s*=\s*["']([^"']{1,40})["']/.exec(tag)?.[1];
    if (named !== undefined) part.text = named;
    now.parts.push(part);
    if (!tag.endsWith("/")) open.push(part);
  }
  return top;
}
const all = (p: Part, name: string): Part[] => p.parts.flatMap((x) => [...(x.name === name ? [x] : []), ...all(x, name)]);
const first = (p: Part, name: string): Part | null => all(p, name)[0] ?? null;

const PROPS = (inside: string): string => `<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav" xmlns:s="http://calendarserver.org/ns/"><d:prop>${inside}</d:prop></d:propfind>`;

/** One request. It follows the other side only within its own company, and gives what came with the address it came from. */
async function ask(net: Net, method: "PROPFIND" | "REPORT", address: string, depth: "0" | "1", body: string, login: DavLogin, halt: AbortSignal): Promise<{ answer: Part; at: string }> {
  const slow = AbortSignal.timeout(TIME_MS), signal = AbortSignal.any([halt, slow]);
  try {
    let url = new URL(address);
    for (let hop = 0; ; hop++) {
      if (url.protocol !== "https:" || url.port !== "") throw new FetchError("not-https");
      if (url.hostname !== login.ends && !url.hostname.endsWith(`.${login.ends}`)) throw new FetchError("elsewhere");
      const ips = await Promise.race([net.look(url.hostname), new Promise<never>((_, no) => { signal.addEventListener("abort", () => no(new FetchError("slow")), { once: true }); })]);
      if (ips.length === 0) throw new FetchError("away");
      if (!ips.every(isOutside)) throw new FetchError("inside");
      signal.throwIfAborted();
      const res = await net.fetchFn(url, {
        method, body, redirect: "manual", signal, credentials: "omit",
        headers: { Authorization: `Basic ${Buffer.from(`${login.user}:${login.password}`, "utf8").toString("base64")}`, Depth: depth, "Content-Type": "application/xml; charset=utf-8", "User-Agent": "AGNTI" },
      });
      if (res.status !== 207) void res.body?.cancel().catch(() => {});
      if ([301, 302, 303, 307, 308].includes(res.status)) {
        const to = res.headers.get("location");
        if (to === null) throw new FetchError("gone");
        if (hop >= MOST_HOPS) throw new FetchError("round");
        try { url = new URL(to, url); } catch { throw new FetchError("gone"); }
        continue;
      }
      if (res.status === 401 || res.status === 403) throw new FetchError("shut");
      if (res.status === 404 || res.status === 405 || res.status === 410) throw new FetchError("gone");
      if (res.status === 408 || res.status === 429 || res.status >= 500) throw new FetchError("busy");
      if (res.status !== 207 || res.body === null) throw new FetchError("not-a-calendar");
      const parts: Uint8Array[] = [];
      let size = 0;
      for await (const part of res.body as unknown as AsyncIterable<Uint8Array>) { size += part.length; if (size > MOST_BYTES) throw new FetchError("too-large"); parts.push(part); }
      return { answer: readXml(Buffer.concat(parts).toString("utf8")), at: url.href };
    }
  } catch (e) {
    if (e instanceof FetchError) throw e;
    throw new FetchError(slow.aborted ? "slow" : "away");
  }
}

const hrefIn = (answer: Part, name: string): string | null => { const held = first(answer, name); const href = held === null ? null : first(held, "href")?.text.trim() ?? null; return href === "" ? null : href; };
const nameOf = (raw: string | undefined): string => (raw ?? "").replace(/[\s\p{Cc}\u202a-\u202e\u2066-\u2069]+/gu, " ").trim();

/** The calendars of an account that hold events. */
export async function davCalendars(net: Net, place: DavPlace, login: DavLogin, halt: AbortSignal): Promise<DavCalendar[]> {
  if (place.only === true) {
    const { answer, at } = await ask(net, "PROPFIND", place.start, "0", PROPS("<d:displayname/>"), login, halt);
    return [{ address: at, name: nameOf(first(answer, "displayname")?.text) }];
  }
  const who = PROPS("<d:current-user-principal/>");
  let found = await ask(net, "PROPFIND", place.start, "0", who, login, halt).catch((e: unknown) => { if (e instanceof FetchError && e.why === "gone") return null; throw e; });
  let principal = found === null ? null : hrefIn(found.answer, "current-user-principal");
  if (found === null || principal === null) { found = await ask(net, "PROPFIND", new URL("/.well-known/caldav", place.start).href, "0", who, login, halt); principal = hrefIn(found.answer, "current-user-principal"); }
  if (principal === null) throw new FetchError("not-a-calendar");
  const me = await ask(net, "PROPFIND", new URL(principal, found.at).href, "0", PROPS("<c:calendar-home-set/>"), login, halt), home = hrefIn(me.answer, "calendar-home-set");
  if (home === null) throw new FetchError("not-a-calendar");
  const list = await ask(net, "PROPFIND", new URL(home, me.at).href, "1", PROPS("<d:resourcetype/><d:displayname/><c:supported-calendar-component-set/>"), login, halt);
  return all(list.answer, "response").flatMap((r): DavCalendar[] => {
    const href = r.parts.find((p) => p.name === "href")?.text.trim(), kind = first(r, "resourcetype");
    if (href === undefined || href === "" || kind === null || !kind.parts.some((p) => p.name === "calendar")) return [];
    const holds = all(r, "comp").map((c) => c.text.toUpperCase());
    // One for tasks alone is none for the day.
    return holds.length > 0 && !holds.includes("VEVENT") ? [] : [{ address: new URL(href, list.at).href, name: nameOf(first(r, "displayname")?.text) }];
  }).slice(0, MOST_CALENDARS);
}

const stamp = (ms: number): string => new Date(ms).toISOString().replace(/[-:]|\.\d{3}/g, "");

/** Every event as the server holds it, each in a small calendar of its own, made into the one file that AGNTI reads. */
export function oneCalendar(files: readonly string[]): Buffer {
  const zones = new Map<string, string>(), events: string[] = [];
  // Line by line and once over: a file that begins an event again and again and ends none must not hold AGNTI up.
  for (const file of files) for (let lines: string[] = [], kind: string | null = null, rest = file.split(/\r?\n/), i = 0; i < rest.length; i++) {
    const line = rest[i]!, edge = /^(BEGIN|END):(VTIMEZONE|VEVENT)$/i.exec(line);
    if (edge?.[1]!.toUpperCase() === "BEGIN") { kind = edge[2]!.toUpperCase(); lines = [line]; continue; }
    if (kind === null) continue;
    lines.push(line);
    if (edge === null || edge[1]!.toUpperCase() !== "END" || edge[2]!.toUpperCase() !== kind) continue;
    const whole = lines.join("\r\n");
    if (kind === "VEVENT") events.push(whole);
    else { const id = lines.map((l) => /^TZID[^:]*:(.+)$/i.exec(l)?.[1]).find((x) => x !== undefined) ?? whole; if (!zones.has(id)) zones.set(id, whole); }
    kind = null;
  }
  return Buffer.from(["BEGIN:VCALENDAR", "VERSION:2.0", ...zones.values(), ...events, "END:VCALENDAR", ""].join("\r\n"), "utf8");
}

/** What is on in these days. Null when nothing has changed since `mark`, which is the server's own. */
export async function davRead(net: Net, address: string, login: DavLogin, days: { from: number; to: number }, mark: string | null, halt: AbortSignal): Promise<{ file: Buffer; mark: string | null } | null> {
  const { answer: now } = await ask(net, "PROPFIND", address, "0", PROPS("<s:getctag/>"), login, halt);
  const tag = first(now, "getctag")?.text.trim().slice(0, 300) || null;
  if (tag !== null && tag === mark) return null;
  const { answer } = await ask(net, "REPORT", address, "1", `<?xml version="1.0" encoding="utf-8"?><c:calendar-query xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop><c:calendar-data/></d:prop><c:filter><c:comp-filter name="VCALENDAR"><c:comp-filter name="VEVENT"><c:time-range start="${stamp(days.from)}" end="${stamp(days.to)}"/></c:comp-filter></c:comp-filter></c:filter></c:calendar-query>`, login, halt);
  return { file: oneCalendar(all(answer, "calendar-data").map((d) => d.text)), mark: tag };
}
