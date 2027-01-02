// The requests about mail: the mailboxes, who is waiting for an answer, and the words of one mail. An app password goes in and never
// comes out again. Nothing here sends, answers, moves or deletes a mail, because nothing in AGNTI can.
import type { AiStore } from "../ais/store.ts";
import { allowedAis } from "../ais/allowed.ts";
import type { DavPlace } from "../calendar/dav.ts";
import { NOT_POSSIBLE, WHERE, calendarOf } from "./adapters/providers.ts";
import { REFUSED_NOW } from "./errors.ts";
import { PORT, findProvider, readMailAddress, readServer } from "./net.ts";
import type { MailReader } from "./reader.ts";
import { MOST_MAILBOXES } from "./store.ts";
import type { MailStore, Mailbox } from "./store.ts";
import { projectOf } from "../chat/picked-project.ts";
import type { RecordStore } from "../record/record.ts";
import { MAIL_GONE } from "./told.ts";
import { firstOf, together, waitingIn } from "./waiting.ts";
import type { Box } from "./waiting.ts";

export interface MailDeps {
  store: RecordStore; mail: MailStore; reader: MailReader; ais: AiStore; now: () => string;
  /** The calendars of the same accounts: how many of a mailbox are here, bringing them in, and letting them go with it. */
  calendars?: { of: (box: string) => number; connect: (box: string, place: DavPlace) => Promise<{ ok: true; names: string[]; left: string[] } | { ok: false; problem: string }>; /** Reads them once more, with a new password. */ again: (box: string) => void; share: (box: string, shared: boolean) => void; gone: (box: string) => void };
}
export interface MailReply { status: number; body: unknown }
const no = (error: string, status = 400): MailReply => ({ status, body: { error } });
const DAMAGED = "The list of your mailboxes can't be read, so nothing was changed. The guide says how to mend it.";
const GONE = "That mailbox is no longer here.";
const NOT_AN_ADDRESS = "That is not a whole mail address. It looks like name@example.com.";
/** How long a request waits for a reading. It goes on after that by itself. */
const WAIT_MS = 20_000;

function view(d: MailDeps, b: Mailbox): Record<string, unknown> {
  const h = d.mail.how(b.id), r = d.mail.read(b.id);
  return { id: b.id, address: b.address, host: b.host, shared: b.shared, reading: d.reader.isReading(b.id), readAt: h.readAt, problem: h.problem, wantsPassword: h.refused || d.mail.password(b.id) === null, more: h.more, noSent: r.noSent && h.readAt !== null, mails: r.mails.length, ...(d.calendars === undefined || calendarOf(b.host, b.address) === null ? {} : { calendars: d.calendars.of(b.id) }) };
}
function list(d: MailDeps, more: Record<string, unknown> = {}): Record<string, unknown> {
  const ais = allowedAis(d.ais);
  return { mailboxes: d.mail.list().map((b) => view(d, b)), damaged: d.mail.damaged, most: MOST_MAILBOXES, where: WHERE, notPossible: NOT_POSSIBLE, allowed: ais.filter((a) => !a.loose).map((a) => a.name), notTold: ais.filter((a) => a.loose).map((a) => a.name), ...more };
}
export const boxesOf = (mail: MailStore): Box[] => mail.list().map((box) => ({ box, read: mail.read(box.id) }));

function readPassword(raw: unknown): string | null {
  const text = typeof raw === "string" ? raw.trim() : "";
  // Some companies show an app password in four groups of four. The spaces are not a part of it.
  const plain = /^[A-Za-z0-9]{4}(?:[ \u00a0][A-Za-z0-9]{4}){3}$/.test(text) ? text.replace(/[ \u00a0]/g, "") : text;
  return plain === "" || plain.length > 500 || /\p{Cc}/u.test(plain) ? null : plain;
}

function waiting(d: MailDeps, query: URLSearchParams): MailReply {
  const asked = query.get("most") ?? "500";
  if (!/^\d{1,3}$/.test(asked) || asked === "0") return no("most is a number from 1 to 999");
  const all = waitingIn(boxesOf(d.mail), new Date(d.now()), (key) => d.mail.isAway(key));
  return { status: 200, body: {
    waiting: firstOf(all, Number(asked)).map(({ boxes: _, ...w }) => ({ ...w, since: new Date(w.since).toISOString(), at: new Date(w.at).toISOString() })), all: all.length,
    mailboxes: d.mail.list().map((b) => { const h = d.mail.how(b.id); return { id: b.id, address: b.address, readAt: h.readAt, problem: h.problem }; }),
    cut: d.mail.list().some((b) => d.mail.read(b.id).left.people.length > 0),
  } };
}

/** Brings in the calendars of the same account. That it did not work never undoes the mailbox. */
async function bringCalendars(d: MailDeps, box: Mailbox): Promise<Record<string, unknown>> {
  const place = calendarOf(box.host, box.address);
  if (place === null || d.calendars === undefined) return {};
  const got = await d.calendars.connect(box.id, place);
  return { brought: got.ok ? { names: got.names, left: got.left, problem: null } : { names: [], left: [], problem: got.problem } };
}

/** Answers a request about mail, or null when the address is not one of these. */
export async function mailRoute(d: MailDeps, method: string, path: string, query: URLSearchParams, body: (keys: string[]) => Promise<Record<string, unknown> | string>): Promise<MailReply | null> {
  if (path === "/api/mail") return method === "GET" ? waiting(d, query) : null;
  const mail = /^\/api\/mail\/([A-Za-z0-9_-]{22})(?:\/(away|back))?$/.exec(path);
  if (mail) {
    const [, key, what] = mail;
    if (method !== (what === undefined ? "GET" : "POST")) return null;
    if (what !== undefined) { const b = await body([]); if (typeof b === "string") return no(b); }
    const m = together(boxesOf(d.mail)).find((x) => x.key === key);
    if (m === undefined) return no(MAIL_GONE, 404);
    if (what !== undefined) { if (d.mail.damaged) return no(DAMAGED, 409); d.mail.putAway(m.key, what === "away", new Date(d.now())); return { status: 200, body: { away: what === "away" } }; }
    return { status: 200, body: { mail: { key: m.key, name: m.from.name, address: m.from.address, about: m.about, at: new Date(m.at).toISOString(), text: m.text, quoted: m.quoted, cut: m.cut, files: m.files, forged: m.forged, away: d.mail.isAway(m.key), project: projectOf(d.store, `${m.about}\n${m.text ?? ""}`) } } };
  }

  if (path === "/api/mailboxes" && method === "GET") return { status: 200, body: list(d) };
  if (path === "/api/mailboxes/find" && method === "POST") {
    const b = await body(["address"]);
    if (typeof b === "string") return no(b);
    const address = readMailAddress(b.address);
    if (address === null) return no(NOT_AN_ADDRESS);
    const found = await findProvider(d.reader.net, address);
    return { status: 200, body: found === null ? { found: null, refused: null } : "refused" in found ? { found: null, refused: found.refused } : { found: { name: found.provider.name, line: found.provider.line, page: found.provider.page, steps: found.provider.steps, ...(found.provider.first === undefined ? {} : { first: found.provider.first }), ...(found.provider.looks === undefined ? {} : { looks: found.provider.looks }), calendar: found.provider.calendar !== undefined && d.calendars !== undefined }, refused: null } };
  }
  if (path === "/api/mailboxes" && method === "POST") {
    const b = await body(["address", "password", "host", "port", "user", "keeper"]);
    if (typeof b === "string") return no(b);
    if (d.mail.damaged) return no(DAMAGED, 409);
    const address = readMailAddress(b.address), password = readPassword(b.password);
    if (address === null) return no(NOT_AN_ADDRESS);
    if (password === null) return no("Type the app password.");
    const full = (): MailReply | null => d.mail.list().some((x) => x.address === address) ? no("That mailbox is here already.", 409) : d.mail.list().length >= MOST_MAILBOXES ? no(`There can be ${MOST_MAILBOXES} mailboxes. Take one away first.`, 409) : null;
    const before = full();
    if (before !== null) return before;
    let door: { host: string; port: number }, user = address, whole: string | null = null;
    if (b.host === undefined || b.host === "") {
      const found = await findProvider(d.reader.net, address);
      if (found === null) return no("AGNTI doesn't know the mail server of this address. Type its name: your provider's help calls it the IMAP server.", 409);
      if ("refused" in found) return no(found.refused, 409);
      // The password goes only to the one the owner was shown. It was asked for a second time just now, and answers can change.
      if (b.keeper !== found.provider.name) return no(`${found.provider.name} keeps the mail of this address, as it seems now, and that is not what was shown. Nothing was sent. Look at it, and try again.`, 409);
      door = { host: found.provider.host, port: PORT };
      if (found.provider.user === "name") { whole = address; user = address.slice(0, address.lastIndexOf("@")); }
    } else {
      const read = readServer(b.host, b.port);
      if (!read.ok) return no(read.error);
      door = { host: read.host, port: read.port };
      if (b.user !== undefined && b.user !== "") {
        if (typeof b.user !== "string" || b.user.length > 254 || /\p{Cc}/u.test(b.user)) return no("That is not a name to sign in with.");
        user = b.user.trim() || address;
      }
    }
    // It is tried before it is kept, so that a wrong password is found out while it can still be put right.
    let problem = await d.reader.knock({ ...door, user }, password);
    // This one wants the name before the @, and for some people the whole address. One more try, and no more.
    if (problem === REFUSED_NOW && whole !== null) { user = whole; problem = await d.reader.knock({ ...door, user }, password); }
    if (problem !== null) return no(problem, 409);
    // Another request may have added one meanwhile.
    const after = full();
    if (after !== null) return after;
    const made = d.mail.add({ address, user, ...door, addedAt: d.now() }, password);
    void d.reader.read(made.id);
    return { status: 201, body: list(d, { made: made.id, ...(await bringCalendars(d, made)) }) };
  }

  const one = /^\/api\/mailboxes\/(mbx-[a-z2-7]{10})(\/read|\/calendars)?$/.exec(path);
  if (!one) return null;
  const id = one[1]!;
  if (one[2] !== undefined ? method !== "POST" : method !== "PUT" && method !== "DELETE") return null;
  const b = await body(method === "PUT" ? ["password", "shared"] : []);
  if (typeof b === "string") return no(b);
  if (d.mail.damaged) return no(DAMAGED, 409);
  const box = d.mail.get(id);
  if (box === null) return no(GONE, 404);
  if (one[2] === "/calendars") { const got = await bringCalendars(d, box); return d.mail.get(id) === null ? no(GONE, 404) : { status: 200, body: list(d, got) }; }
  if (method === "POST") {
    // The first reading of a full mailbox can take minutes, and nobody waits for that with a page open.
    await Promise.race([d.reader.read(id), new Promise((ok) => { setTimeout(ok, WAIT_MS).unref(); })]);
    return d.mail.get(id) === null ? no(GONE, 404) : { status: 200, body: list(d) };
  }
  if (method === "DELETE") {
    d.reader.halt(id);
    d.calendars?.gone(id);
    d.mail.remove(id);
    return { status: 200, body: list(d) };
  }
  if (b.shared !== undefined && typeof b.shared !== "boolean") return no("shared must be yes or no");
  if (b.password !== undefined) {
    const password = readPassword(b.password);
    if (password === null) return no("Type the app password.");
    const problem = await d.reader.knockAgain(id, box, password);
    if (problem !== null) return no(problem, 409);
    d.mail.changePassword(id, password);
    void d.reader.read(id);
    d.calendars?.again(id);
  }
  if (b.shared !== undefined) {
    d.mail.share(id, b.shared);
    // One choice for the account. Each calendar still has its own, for whoever wants them apart.
    d.calendars?.share(id, b.shared);
  }
  return d.mail.get(id) === null ? no(GONE, 404) : { status: 200, body: list(d) };
}
