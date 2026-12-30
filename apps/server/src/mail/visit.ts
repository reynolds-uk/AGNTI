// One visit to a mailbox: what came in and what was sent since the last one, for the last fourteen days. It only reads, and the mail
// server is asked to hold its folders open for reading only.
import type { Mailbox, Mail, Mark, Read, Sent } from "./store.ts";
import { DAYS_KEPT, MOST_MAILS, keyOf } from "./store.ts";
import { MailError } from "./errors.ts";
import { FIELDS, readBody, readHead } from "./message.ts";
import type { Body } from "./message.ts";
import { choose, knownBy, roomFor } from "./keep.ts";
import { MOST_MARKS, markOf, readOn } from "./book.ts";
import type { MailNet } from "./net.ts";
import { reach } from "./net.ts";
import { quoted } from "./wire.ts";
import type { Answer, Wire, Word } from "./wire.ts";

/** So many of the newest are looked at. Of these the ones from people are kept first. */
const MOST_LOOKED = 3_000;
const HEADS_AT_ONCE = 100;
const HEAD_BYTES = 16 * 1024;
const TEXTS_AT_ONCE = 10;
const TEXT_BYTES = 128 * 1024;
/** What one visit fetches of words. The rest comes with the next, a minute later. */
const VISIT_BYTES = 24 * 1024 * 1024;
const VISIT_MS = 90_000;
const MOST_FOLDERS = 5_000;
/** How long the reading may hold up everything else before it lets others go first. */
const AT_ONCE_MS = 12;
const DAY = 86_400_000;

export interface VisitOptions { box: Mailbox; password: string; was: Read; now: Date; signal: AbortSignal }
/** `failed` is why the words of some mails could not be fetched. What was read before that is good. */
export interface Visited { read: Read; more: boolean; failed: unknown }

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const searchDay = (ms: number): string => { const d = new Date(ms); return `${d.getUTCDate()}-${MONTHS[d.getUTCMonth()]}-${d.getUTCFullYear()}`; };
/** " 3-Jan-2027 09:15:00 +0100" */
function arrived(word: Word | undefined): number | null {
  const m = typeof word === "string" ? /^\s?(\d{1,2})-([A-Za-z]{3})-(\d{4}) (\d\d:\d\d:\d\d) ([+-]\d{4})$/.exec(word) : null;
  const ms = m === null ? Number.NaN : Date.parse(`${m[1]} ${m[2]} ${m[3]} ${m[4]} ${m[5]}`);
  return Number.isFinite(ms) ? ms : null;
}
const number = (w: Word | undefined): number => (typeof w === "string" && /^[1-9]\d{0,9}$/.test(w) ? Number(w) : 0);
const bytesOf = (w: Word | undefined): Buffer => (Buffer.isBuffer(w) ? w : typeof w === "string" ? Buffer.from(w, "latin1") : Buffer.alloc(0));
/** 3, 4, 5 and 9 as "3:5,9" */
export function setOf(uids: readonly number[]): string {
  const out: string[] = [], all = [...uids].sort((a, b) => a - b);
  for (let i = 0; i < all.length;) { let j = i; while (all[j + 1] === all[j]! + 1) j++; out.push(i === j ? `${all[i]}` : `${all[i]}:${all[j]}`); i = j + 1; }
  return out.join(",");
}
const batches = <T>(all: readonly T[], size: number): T[][] => Array.from({ length: Math.ceil(all.length / size) }, (_, i) => all.slice(i * size, (i + 1) * size));

function pacer(signal: AbortSignal): () => Promise<void> {
  let since = performance.now();
  return async () => {
    if (performance.now() - since < AT_ONCE_MS) return;
    await new Promise((ok) => setImmediate(ok));
    if (signal.aborted) throw new MailError("away");
    since = performance.now();
  };
}

/** One mail that breaks the reading of it must not keep the owner from all the others. */
function safely<T>(read: () => T, otherwise: T): T { try { return read(); } catch { return otherwise; } }
const NO_BODY: Body = { text: "", quoted: false, cut: false, files: false, calendar: false };

interface Got { uid: number; flags: string[]; at: number | null; bytes: Buffer }
/** Asks for these mails. What the server says of others, or without a number, is passed over. */
export async function fetched(wire: Wire, uids: readonly number[], items: string): Promise<Map<number, Got>> {
  const r = await wire.ask("UID FETCH", `${setOf(uids)} (UID ${items})`);
  const asked = new Set(uids), out = new Map<number, Got>();
  for (const [, what, list] of r.data) {
    if (typeof what !== "string" || what.toUpperCase() !== "FETCH" || !Array.isArray(list)) continue;
    const got: Got = { uid: 0, flags: [], at: null, bytes: Buffer.alloc(0) };
    for (let i = 0; i + 1 < list.length; i += 2) {
      const key = typeof list[i] === "string" ? (list[i] as string).toUpperCase() : "", value = list[i + 1];
      if (key === "UID") got.uid = number(value);
      else if (key === "FLAGS") got.flags = Array.isArray(value) ? value.filter((f) => typeof f === "string").map((f) => f.toLowerCase()) : [];
      else if (key === "INTERNALDATE") got.at = arrived(value);
      else if (key.startsWith("BODY[")) got.bytes = bytesOf(value);
    }
    if (asked.has(got.uid)) out.set(got.uid, got);
  }
  // It can say no because of one of them, after it gave the others.
  if (r.ok === "BAD" || (r.ok === "NO" && out.size === 0)) throw new MailError("strange");
  return out;
}

/** The numbers a search gave, each once, the oldest first. */
export const found = (r: Answer): number[] => [...new Set(r.data.flatMap((d) => d.slice(1).map(number)).filter((n) => n > 0))].sort((a, b) => a - b);

/** Opens a folder for reading only. The number stands for its mails as they are counted now; null when the folder is not there. */
async function enter(wire: Wire, name: string): Promise<number | null> {
  const opened = await wire.ask("EXAMINE", quoted(name) ?? '""');
  if (opened.ok !== "OK") return null;
  const said = opened.data.map((d) => d[1]).find((c) => typeof c === "string" && c.startsWith("UIDVALIDITY "));
  const validity = number(typeof said === "string" ? said.slice(12) : undefined);
  // Without it the numbers of the mails mean nothing the next time.
  if (validity === 0) throw new MailError("strange");
  return validity;
}

/** Which of a folder's mails are from these days, and which of them are new. Null when it is not there. */
async function folder(wire: Wire, name: string, mark: Mark | null, since: number): Promise<{ mark: Mark; there: number[]; fresh: number[]; same: boolean } | null> {
  const validity = await enter(wire, name);
  if (validity === null) return null;
  // A day more on either side: the server counts days by a clock of its own.
  const r = await wire.ask("UID SEARCH", `SINCE ${searchDay(since - DAY)}`);
  if (r.ok !== "OK") throw new MailError("strange");
  const there = found(r).slice(-MOST_LOOKED);
  const same = mark !== null && mark.validity === validity && mark.name === name, high = same ? mark.high : 0;
  return { mark: { name, validity, high: Math.max(high, there.at(-1) ?? 0) }, there, fresh: there.filter((u) => u > high), same };
}

/** What folders with sent mail are called when the server does not say which one it is. */
const SENT_NAMES = ["sent", "sent mail", "sent items", "sent messages", "gesendet", "gesendete elemente", "gesendete objekte", "envoy&aok-s", "messages envoy&aok-s", "&aok-l&aoky-ments envoy&aok-s", "enviados", "elementos enviados", "posta inviata", "inviata", "verzonden", "verzonden items", "skickat", "sendt"];
async function sentFolder(wire: Wire): Promise<string | null> {
  let r = wire.can.has("LIST-EXTENDED") && wire.can.has("SPECIAL-USE") ? await wire.ask("LIST", '"" "*" RETURN (SPECIAL-USE)') : null;
  if (r === null || r.ok !== "OK") r = await wire.ask("LIST", '"" "*"');
  const all = r.data.slice(0, MOST_FOLDERS).flatMap(([what, flags, apart, name]) => {
    const path = Buffer.isBuffer(name) ? name.toString("latin1") : name;
    if (typeof what !== "string" || what.toUpperCase() !== "LIST" || !Array.isArray(flags) || typeof path !== "string" || quoted(path) === null) return [];
    const said = flags.filter((f) => typeof f === "string").map((f) => f.toLowerCase());
    const last = typeof apart === "string" && apart !== "" ? path.slice(path.lastIndexOf(apart) + apart.length) : path;
    return said.includes("\\noselect") || said.includes("\\nonexistent") ? [] : [{ path, own: said.includes("\\sent"), rank: SENT_NAMES.indexOf(last.toLowerCase()) }];
  });
  return (all.find((f) => f.own) ?? all.filter((f) => f.rank !== -1).sort((a, b) => a.rank - b.rank)[0])?.path ?? null;
}

const HEAD = `BODY.PEEK[HEADER.FIELDS (${FIELDS})]<0.${HEAD_BYTES}>`;
/** When a mail came, as the mail server says. What its sender wrote on it can be anything, and counts only when the server says nothing. */
const timeOf = (came: number | null, date: number | null, now: number): number => Math.min(came ?? date ?? now, now);

export async function visit(net: MailNet, o: VisitOptions): Promise<Visited> {
  const { box, was, signal } = o, now = o.now.getTime(), since = now - DAYS_KEPT * DAY, pace = pacer(signal);
  const wire = await reach(net, box.host, box.port, signal);
  try {
    await wire.signIn(box.user, o.password);

    const inbox = await folder(wire, "INBOX", was.inbox, since);
    if (inbox === null) throw new MailError("no-inbox");
    const there = new Set(inbox.there);
    const kept = new Map((inbox.same ? was.mails : []).filter((m) => there.has(m.uid) && m.at >= since).map((m) => [m.uid, { ...m }]));
    // The mailbox keeps a mark on what was answered, also when that was done with another program.
    for (const some of batches([...kept.values()].filter((m) => m.person).map((m) => m.uid), 500)) {
      for (const [uid, got] of await fetched(wire, some, "FLAGS")) {
        if (got.flags.includes("\\deleted")) kept.delete(uid); else kept.get(uid)!.answered = got.flags.includes("\\answered");
      }
    }
    const before = inbox.same ? { people: was.left.people.filter(([u]) => there.has(u)), others: was.left.others.filter((u) => there.has(u)) } : { people: [], others: [] };
    const again = roomFor([...kept.values()], before, knownBy(was.wrote), new Set(was.book.marks));
    for (const some of batches([...new Set([...[...inbox.fresh].reverse(), ...again])], HEADS_AT_ONCE)) {
      for (const [uid, got] of await fetched(wire, some, `FLAGS INTERNALDATE ${HEAD}`)) {
        await pace();
        const head = got.flags.includes("\\deleted") || got.flags.includes("\\draft") ? null : safely(() => readHead(got.bytes), null), at = head === null ? 0 : timeOf(got.at, head.date, now);
        if (head === null || at < since) continue;
        const { date: _, ...rest } = head;
        kept.set(uid, { uid, key: keyOf(head.id === "" ? `${box.id} ${inbox.mark.validity} ${uid}` : head.id, head.from.address, head.about), ...rest, at, answered: got.flags.includes("\\answered"), text: null, quoted: false, cut: false, files: false });
      }
    }

    const { sent, sents, wrote, book } = await sentMail(wire, was, [...kept.values()], since, now, pace);
    const { mails, left } = choose([...kept.values()], knownBy(wrote));
    const tried = new Set(again), senders = new Set(mails.map((m) => m.from.address));
    left.people.push(...before.people.filter(([u]) => !tried.has(u)));
    left.others.push(...before.others.filter((u) => !tried.has(u)));
    const read: Read = { inbox: inbox.mark, sent, noSent: sent === null, mails, sents, wrote: Object.fromEntries(Object.entries(wrote).filter(([a]) => senders.has(a))), left, book };
    let failed: unknown = null;
    try { await texts(wire, inbox.mark, mails, pace); } catch (e) { failed = e; }
    // Not waited for: all that was asked is here.
    if (failed === null) await wire.leave();
    // Somebody who was left out can turn out to be known now that more of the sent mail was read.
    const marks = new Set(book.marks), missed = left.people.some(([, sender]) => marks.has(sender)) && mails.filter((m) => wrote[m.from.address] === true).length < MOST_MAILS;
    return { read, more: mails.some((m) => m.text === null) || (sent !== null && !book.done && book.low !== was.book.low) || missed, failed };
  } finally { wire.drop(); }
}

async function sentMail(wire: Wire, was: Read, mails: readonly Mail[], since: number, now: number, pace: () => Promise<void>): Promise<Pick<Read, "sent" | "sents" | "wrote" | "book">> {
  let box = was.sent === null ? null : await folder(wire, was.sent.name, was.sent, since);
  if (box === null) { const name = await sentFolder(wire); if (name !== null) box = await folder(wire, name, was.sent, since); }
  if (box === null) return { sent: null, sents: [], wrote: {}, book: was.book };
  const there = new Set(box.there), sents: Sent[] = (box.same ? was.sents : []).filter((s) => there.has(s.uid) && s.at >= since);
  for (const some of batches([...box.fresh].reverse(), HEADS_AT_ONCE)) {
    for (const [uid, got] of await fetched(wire, some, `FLAGS INTERNALDATE ${HEAD}`)) {
      await pace();
      const head = got.flags.includes("\\draft") ? null : safely(() => readHead(got.bytes), null);
      if (head !== null) sents.push({ uid, id: head.id, refs: head.refs, at: timeOf(got.at, head.date, now), from: head.from.address, to: [...new Set([...head.to, ...head.cc])], about: head.about });
    }
  }
  sents.sort((a, b) => b.at - a.at);
  sents.length = Math.min(sents.length, MOST_MAILS);
  // In another folder, or one that was counted anew, it is read from the top again. Who is known stays known.
  const book = await readOn(wire, box.same ? was.book : { ...was.book, low: 0, done: false }, now, pace);
  const marks = new Set([...sents.flatMap((s) => s.to).map(markOf), ...book.marks].slice(0, MOST_MARKS)), wrote: Record<string, boolean> = {};
  for (const address of new Set(mails.filter((m) => m.person).map((m) => m.from.address))) { const known = marks.has(markOf(address)); if (known || book.done) wrote[address] = known; }
  return { sent: box.mark, sents, wrote, book: { ...book, marks: marks.size === book.marks.length ? book.marks : [...marks] } };
}

/** Fetches the words of the mails that have none yet, as many as one visit takes. */
async function texts(wire: Wire, mark: Mark, mails: Mail[], pace: () => Promise<void>): Promise<void> {
  const todo = mails.filter((m) => m.text === null);
  if (todo.length === 0) return;
  // The sent mail was open meanwhile.
  if (await enter(wire, mark.name) !== mark.validity) throw new MailError("strange");
  const until = Date.now() + VISIT_MS;
  let bytes = 0;
  for (const some of batches(todo, TEXTS_AT_ONCE)) {
    if (bytes > VISIT_BYTES || Date.now() > until) return;
    const got = await fetched(wire, some.map((m) => m.uid), `BODY.PEEK[]<0.${TEXT_BYTES}>`);
    for (const m of some) {
      await pace();
      const part = got.get(m.uid)?.bytes ?? Buffer.alloc(0), body = safely(() => readBody(part, m.about, part.length >= TEXT_BYTES), NO_BODY);
      bytes += part.length;
      m.text = body.text; m.quoted = body.quoted; m.cut = body.cut; m.files = body.files;
      // "Accepted", from the calendar of somebody who was invited.
      if (body.calendar) m.person = false;
    }
  }
}

/** Whether the mailbox lets these in. Nothing in it is read. */
export async function tryDoor(net: MailNet, door: Pick<Mailbox, "user" | "host" | "port">, password: string, signal: AbortSignal): Promise<void> {
  const wire = await reach(net, door.host, door.port, signal);
  try {
    await wire.signIn(door.user, password);
    if ((await wire.ask("EXAMINE", '"INBOX"')).ok !== "OK") throw new MailError("no-inbox");
    await wire.leave();
  } finally { wire.drop(); }
}
