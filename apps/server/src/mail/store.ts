// The owner's mailboxes, kept in files of their own beside the record and never in it. `mailboxes.json` says which there are. Each
// has a file with its app password, one that says how it was read, and one with what was read. All of them can be read by the
// owner only, and none goes into a backup.
import { createHash, randomBytes } from "node:crypto";
import { readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { readPrivate, writePrivate } from "../ais/store.ts";
import type { Person } from "./headers.ts";

export const MOST_MAILBOXES = 5;
/** The most mails that are kept of one mailbox, and the most facts about mails that were sent. */
export const MOST_MAILS = 500;
export const DAYS_KEPT = 14;
const MOST_AWAY = 5_000;
const ID = /^mbx-[a-z2-7]{10}$/;
export const KEY = /^[A-Za-z0-9_-]{22}$/;
const MAX_LIST = 64 * 1024;
const MAX_READ = 96 * 1024 * 1024;

export interface Mailbox { id: string; address: string; user: string; host: string; port: number; /** The AIs of companies that may read notes are told of it too. */ shared: boolean; addedAt: string }

/** A mail that came in. `text` is null while only its head was read. */
export interface Mail {
  uid: number; key: string; id: string; refs: string[]; at: number; from: Person; to: string[]; cc: string[]; about: string;
  person: boolean; /** The mailbox itself says that it was answered. */ answered: boolean; text: string | null; quoted: boolean; cut: boolean; files: boolean;
  /** Marked as private by who sent it. No company is told of it. */ private: boolean;
  /** The mail server says that it does not come from the address it names. */ forged: boolean;
}
/** What is kept of a mail the owner sent: never its words. */
export interface Sent { uid: number; id: string; refs: string[]; at: number; from: string; to: string[]; about: string }
/** How far a folder was read. A new `validity` means that its numbers stand for other mails now. */
export interface Mark { name: string; validity: number; high: number }

/** How the last tries went. It is written after each, so it is small and has a file of its own. */
export interface How { triedAt: string | null; readAt: string | null; problem: string | null; fails: number; /** The password was refused, and is not said again. */ refused: boolean; /** Words of mails still to be fetched. */ more: boolean }
/** A mail that was left out: its number, and the mark of who sent it. */
export type Left = [uid: number, sender: string];
/** Marks of the addresses the owner wrote to, down to which number the sent mail was read for them, and whether that is all. */
export interface Book { marks: string[]; low: number; done: boolean }
/** What was read. */
export interface Read { inbox: Mark | null; sent: Mark | null; /** No folder with sent mail was found. */ noSent: boolean; mails: Mail[]; sents: Sent[]; /** Whether the owner ever wrote to an address, as the mailbox said. */ wrote: Record<string, boolean>;
  /** Mails there was no room for, by their numbers: those of people, and the others. They are fetched when there is. */ left: { people: Left[]; others: number[] };
  /** Whom the owner wrote to. */ book: Book }
export const NEW_HOW: How = { triedAt: null, readAt: null, problem: null, fails: 0, refused: false, more: false };
export const NEW_READ: Read = { inbox: null, sent: null, noSent: false, mails: [], sents: [], wrote: {}, left: { people: [], others: [] }, book: { marks: [], low: 0, done: false } };

/** A short name for one mail that is the same in two mailboxes, and that a stranger can't give to somebody else's mail. */
export const keyOf = (...parts: string[]): string => createHash("sha256").update(JSON.stringify(parts)).digest("base64url").slice(0, 22);

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown, max: number): string | null => (typeof v === "string" && v !== "" && v.length <= max ? v : null);
const whole = (v: unknown): number => (typeof v === "number" && Number.isSafeInteger(v) && v > 0 ? v : 0);
const texts = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x) => typeof x === "string") : []);

function readMailbox(v: unknown): Mailbox | null {
  if (!isObj(v)) return null;
  const id = text(v.id, 20), address = text(v.address, 254), user = text(v.user, 254), host = text(v.host, 253), port = whole(v.port);
  // Anything but a plain yes is a no: a damaged file never shows a mailbox to a company.
  return id === null || !ID.test(id) || address === null || user === null || host === null || port < 1 || port > 65_535 ? null : { id, address, user, host, port, shared: v.shared === true, addedAt: text(v.addedAt, 40) ?? "" };
}
function readMail(v: unknown): Mail | null {
  if (!isObj(v) || !isObj(v.from) || typeof v.from.name !== "string" || typeof v.from.address !== "string" || typeof v.key !== "string" || !KEY.test(v.key) || typeof v.at !== "number" || typeof v.about !== "string" || whole(v.uid) === 0) return null;
  return {
    uid: whole(v.uid), key: v.key, id: typeof v.id === "string" ? v.id : "", refs: texts(v.refs), at: v.at, from: { name: v.from.name, address: v.from.address }, to: texts(v.to), cc: texts(v.cc), about: v.about,
    person: v.person === true, answered: v.answered === true, text: typeof v.text === "string" ? v.text : null, quoted: v.quoted === true, cut: v.cut === true, files: v.files === true, private: v.private !== false, forged: v.forged === true,
  };
}
const readSent = (v: unknown): Sent | null => (isObj(v) && typeof v.at === "number" && typeof v.about === "string" && typeof v.from === "string" && whole(v.uid) > 0 ? { uid: whole(v.uid), id: typeof v.id === "string" ? v.id : "", refs: texts(v.refs), at: v.at, from: v.from, to: texts(v.to), about: v.about } : null);
const readMark = (v: unknown): Mark | null => (isObj(v) && typeof v.name === "string" && whole(v.validity) > 0 ? { name: v.name, validity: whole(v.validity), high: whole(v.high) } : null);

function readHow(v: unknown): How {
  if (!isObj(v)) return { ...NEW_HOW };
  return { triedAt: text(v.triedAt, 40), readAt: text(v.readAt, 40), problem: text(v.problem, 500), fails: whole(v.fails), refused: v.refused === true, more: v.more === true };
}
function readRead(v: unknown): Read {
  if (!isObj(v) || !Array.isArray(v.mails) || !Array.isArray(v.sents)) return structuredClone(NEW_READ);
  const mails = v.mails.map(readMail), sents = v.sents.map(readSent);
  // With one that can't be read, all is read again: else it would be missed for good.
  if (mails.includes(null) || sents.includes(null)) return structuredClone(NEW_READ);
  const wrote = Object.fromEntries(Object.entries(isObj(v.wrote) ? v.wrote : {}).filter((e): e is [string, boolean] => typeof e[1] === "boolean"));
  const left = isObj(v.left) ? v.left : {}, numbers = (x: unknown): number[] => (Array.isArray(x) ? x.map(whole).filter((n) => n > 0) : []);
  const people = (Array.isArray(left.people) ? left.people : []).flatMap((x: unknown): Left[] => (Array.isArray(x) && whole(x[0]) > 0 && typeof x[1] === "string" ? [[x[0] as number, x[1]]] : whole(x) > 0 ? [[whole(x), ""]] : []));
  const book = isObj(v.book) ? v.book : {};
  return { inbox: readMark(v.inbox), sent: readMark(v.sent), noSent: v.noSent === true, mails: mails as Mail[], sents: sents as Sent[], wrote, left: { people, others: numbers(left.others) }, book: { marks: texts(book.marks), low: whole(book.low), done: book.done === true } };
}

export class MailStore {
  private readonly dir: string;
  private readonly file: string;
  private boxes: Mailbox[] = [];
  private readonly hows = new Map<string, How>();
  private readonly reads = new Map<string, Read>();
  /** Lines the owner put away, by the mail each stood for, and when. */
  private away = new Map<string, number>();
  /** True when the list is there and cannot be read. Nothing is written over it until it is mended. */
  readonly damaged: boolean;

  constructor(dataDir: string) {
    this.dir = join(dataDir, "mail");
    this.file = join(this.dir, "mailboxes.json");
    let damaged = false;
    try {
      const raw: unknown = JSON.parse(readPrivate(this.file, MAX_LIST));
      const read = isObj(raw) && raw.version === 1 && Array.isArray(raw.mailboxes) ? raw.mailboxes.map(readMailbox) : null;
      if (read === null || read.includes(null) || read.length > MOST_MAILBOXES || new Set(read.map((b) => b!.id)).size !== read.length) damaged = true;
      else this.boxes = read as Mailbox[];
    } catch (e) { damaged = (e as { code?: string }).code !== "ENOENT"; }
    this.damaged = damaged;
    if (damaged) return;
    this.sweep();
    const open = (name: string): unknown => { try { return JSON.parse(readPrivate(join(this.dir, name), MAX_READ)); } catch { return null; } };
    for (const { id } of this.boxes) {
      this.hows.set(id, readHow(open(`${id}.json`)));
      // What was read before can always be read again.
      this.reads.set(id, readRead(open(`${id}.mails`)));
    }
    const away = open("away.json");
    if (isObj(away) && isObj(away.away)) this.away = new Map(Object.entries(away.away).filter((e): e is [string, number] => KEY.test(e[0]) && typeof e[1] === "number").slice(-MOST_AWAY));
  }

  /** Files of a mailbox that is no longer there, left by a stop at the wrong moment, are not kept. */
  private sweep(): void {
    let names: string[];
    try { names = readdirSync(this.dir); } catch { return; }
    for (const name of names) {
      const id = /^(mbx-[a-z2-7]{10})\.(?:password|json|mails)$/.exec(name)?.[1];
      if (name.endsWith(".part") || (id !== undefined && this.get(id) === null)) rmSync(join(this.dir, name), { force: true });
    }
  }

  private path(id: string, end: "password" | "json" | "mails"): string { return join(this.dir, `${id}.${end}`); }

  list(): Mailbox[] { return structuredClone(this.boxes); }
  get(id: string): Mailbox | null { const b = this.boxes.find((x) => x.id === id); return b === undefined ? null : { ...b }; }
  /** How it was read last, and what was read. Not copies: nothing outside this file changes them. */
  how(id: string): Readonly<How> { return this.hows.get(id) ?? NEW_HOW; }
  read(id: string): Readonly<Read> { return this.reads.get(id) ?? NEW_READ; }

  /** The app password, or null when it is gone or its file could be read by others. */
  password(id: string): string | null { try { return readPrivate(this.path(id, "password"), 8 * 1024).replace(/\n$/, "") || null; } catch { return null; } }

  private write(next: Mailbox[]): void {
    if (this.damaged) throw new Error("the list of mailboxes cannot be read, so nothing was changed");
    writePrivate(this.file, `${JSON.stringify({ version: 1, mailboxes: next }, null, 1)}\n`);
    this.boxes = next;
  }

  add(b: Omit<Mailbox, "id" | "shared">, password: string): Mailbox {
    const letters = "abcdefghijklmnopqrstuvwxyz234567";
    const made: Mailbox = { ...b, id: `mbx-${[...randomBytes(10)].map((x) => letters[x % 32]).join("")}`, shared: false };
    writePrivate(this.path(made.id, "password"), `${password}\n`);
    try { this.write([...this.boxes, made]); } catch (e) { rmSync(this.path(made.id, "password"), { force: true }); throw e; }
    this.hows.set(made.id, { ...NEW_HOW });
    this.reads.set(made.id, structuredClone(NEW_READ));
    return made;
  }

  share(id: string, shared: boolean): void { this.write(this.boxes.map((b) => (b.id === id ? { ...b, shared } : b))); }

  /** A new app password, that was let in just now. */
  changePassword(id: string, password: string): void {
    if (this.get(id) === null) return;
    writePrivate(this.path(id, "password"), `${password}\n`);
    this.keepHow(id, { ...this.how(id), problem: null, fails: 0, refused: false, triedAt: null });
  }

  /** Keeps how it went. One that was taken away meanwhile stays away. */
  keepHow(id: string, how: How): void {
    if (this.get(id) === null) return;
    this.hows.set(id, { ...how });
    writePrivate(this.path(id, "json"), JSON.stringify(how));
  }
  keepRead(id: string, read: Read): void {
    if (this.get(id) === null) return;
    // Read back from what is written, so that what is held is the words alone and not the bytes they were cut from.
    const words = JSON.stringify(read);
    // Most visits find nothing new, and then nothing is written.
    if (words === JSON.stringify(this.reads.get(id))) return;
    this.reads.set(id, readRead(JSON.parse(words)));
    writePrivate(this.path(id, "mails"), words);
  }

  isAway(key: string): boolean { return this.away.has(key); }
  /** Puts a line away, or brings it back. */
  putAway(key: string, away: boolean, now: Date): void {
    if (this.damaged) return;
    const next = new Map([...this.away].filter(([k, at]) => k !== key && now.getTime() - at < (DAYS_KEPT + 2) * 86_400_000));
    if (away) next.set(key, now.getTime());
    writePrivate(join(this.dir, "away.json"), JSON.stringify({ version: 1, away: Object.fromEntries([...next].slice(-MOST_AWAY)) }));
    this.away = next;
  }

  /** Its password, and all that was read with it. */
  remove(id: string): void {
    this.write(this.boxes.filter((b) => b.id !== id));
    this.hows.delete(id);
    this.reads.delete(id);
    for (const end of ["password", "mails", "json"] as const) rmSync(this.path(id, end), { force: true });
    if (this.boxes.length === 0) { this.away = new Map(); rmSync(join(this.dir, "away.json"), { force: true }); }
  }
}
