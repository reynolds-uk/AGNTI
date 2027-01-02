// The owner's calendars, kept in files of their own beside the record and never in it: `calendars.json` says which there are, and
// each has a file with its secret address and one with what was read from it last. All of them can be read by the owner only.
import { randomBytes } from "node:crypto";
import { readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { readPrivate, writePrivate } from "../ais/store.ts";
import { MOST_SECRET } from "./ical.ts";
import type { CalendarEvent, Secret } from "./ical.ts";
import type { Marks } from "./fetch.ts";

export const MOST_CALENDARS = 10;
export const MOST_NAME = 40;
const ID = /^cal-[a-z2-7]{10}$/;
const MAX_LIST = 64 * 1024;
const MAX_READ = 32 * 1024 * 1024;

export interface Calendar { id: string; name: string; host: string; /** The AIs of companies that may read notes are told of it too. */ shared: boolean; addedAt: string; /** The mailbox whose account it belongs to. It is read with that one's app password, and goes when that one goes. */ box?: string }
/** How the last tries went, and what the last good one gave. */
export interface CalendarState extends Marks {
  triedAt: string | null; readAt: string | null; /** When the whole of it was read, and not only found to be as it was. */ wholeAt: string | null;
  problem: string | null; fails: number; unread: { repeating: number; single: number }; cut: boolean; events: CalendarEvent[]; secret: Secret;
}
/** Nobody knows what is private in a calendar whose events are not here, so that counts as everything. */
const UNKNOWN: Secret = { series: [], titles: [], full: true };
export const EMPTY_STATE: CalendarState = { triedAt: null, readAt: null, wholeAt: null, etag: null, lastModified: null, problem: null, fails: 0, unread: { repeating: 0, single: 0 }, cut: false, events: [], secret: UNKNOWN };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown, max: number): string | null => (typeof v === "string" && v !== "" && v.length <= max ? v : null);
const whole = (v: unknown): number => (typeof v === "number" && Number.isSafeInteger(v) && v > 0 ? v : 0);

function readCalendar(v: unknown): Calendar | null {
  if (!isObj(v)) return null;
  const id = text(v.id, 20), name = text(v.name, 200), host = text(v.host, 300);
  // Anything but a plain yes is a no: a damaged file never shows a calendar to a company.
  return id === null || !ID.test(id) || name === null || host === null ? null : { id, name, host, shared: v.shared === true, addedAt: text(v.addedAt, 40) ?? "", ...(typeof v.box === "string" && /^mbx-[a-z2-7]{10}$/.test(v.box) ? { box: v.box } : {}) };
}

/** How the events are kept. In a file of an earlier form something is missing, so the calendar is read again. */
const FORM = 2;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
function readEvent(v: unknown): CalendarEvent | null {
  if (!isObj(v) || typeof v.id !== "string" || typeof v.series !== "string" || typeof v.title !== "string" || typeof v.place !== "string") return null;
  const link = isObj(v.link) && typeof v.link.url === "string" ? { url: v.link.url, join: v.link.join === true } : null;
  const rest = { id: v.id, series: v.series, title: v.title, place: v.place, link, free: v.free === true, private: v.private !== false,
    ...(text(v.notes, 10_000) === null ? {} : { notes: String(v.notes) }), ...(Array.isArray(v.who) && v.who.length > 0 && v.who.every((w) => typeof w === "string") ? { who: v.who as string[] } : {}), ...(v.cut === true ? { cut: true as const } : {}) };
  if (v.allDay === true) return typeof v.first === "string" && typeof v.last === "string" && DAY.test(v.first) && DAY.test(v.last) ? { allDay: true, first: v.first, last: v.last, ...rest } : null;
  return typeof v.start === "number" && typeof v.end === "number" ? { allDay: false, start: v.start, end: v.end, ...rest } : null;
}

function readSecret(v: unknown): Secret | null {
  const marks = (list: unknown): list is string[] => Array.isArray(list) && list.length <= MOST_SECRET && list.every((m) => typeof m === "string" && m.length <= 30);
  return isObj(v) && marks(v.series) && marks(v.titles) && typeof v.full === "boolean" ? { series: v.series, titles: v.titles, full: v.full } : null;
}

function readState(raw: unknown): CalendarState {
  if (!isObj(raw) || !Array.isArray(raw.events)) return structuredClone(EMPTY_STATE);
  const unread = isObj(raw.unread) ? raw.unread : {};
  const events = raw.events.map(readEvent).filter((e) => e !== null), secret = readSecret(raw.secret);
  const same = events.length === raw.events.length && secret !== null;
  return {
    // When some were kept in another way, or are damaged, the whole of the calendar is read again.
    triedAt: text(raw.triedAt, 40), readAt: text(raw.readAt, 40), wholeAt: same && raw.form === FORM ? text(raw.wholeAt, 40) : null, etag: text(raw.etag, 300), lastModified: text(raw.lastModified, 300), problem: text(raw.problem, 500),
    fails: whole(raw.fails), unread: { repeating: whole(unread.repeating), single: whole(unread.single) }, cut: raw.cut === true, events, secret: same ? secret : structuredClone(UNKNOWN),
  };
}

export class CalendarStore {
  private readonly dir: string;
  private readonly file: string;
  private calendars: Calendar[] = [];
  private readonly states = new Map<string, CalendarState>();
  /** True when the list is there and cannot be read. Nothing is written over it until it is mended. */
  readonly damaged: boolean;

  constructor(dataDir: string) {
    this.dir = join(dataDir, "calendars");
    this.file = join(this.dir, "calendars.json");
    let damaged = false;
    try {
      const raw: unknown = JSON.parse(readPrivate(this.file, MAX_LIST));
      const read = isObj(raw) && raw.version === 1 && Array.isArray(raw.calendars) ? raw.calendars.map(readCalendar) : null;
      if (read === null || read.includes(null) || read.length > MOST_CALENDARS || new Set(read.map((c) => c!.id)).size !== read.length) damaged = true;
      else this.calendars = read as Calendar[];
    } catch (e) { damaged = (e as { code?: string }).code !== "ENOENT"; }
    this.damaged = damaged;
    if (damaged) return;
    this.sweep();
    for (const { id } of this.calendars) {
      let state = structuredClone(EMPTY_STATE);
      // What was read before can always be read again.
      try { state = readState(JSON.parse(readPrivate(this.eventsFile(id), MAX_READ))); } catch { /* not read yet */ }
      this.states.set(id, state);
    }
  }

  /** Files of a calendar that is no longer there, left by a stop at the wrong moment, are not kept. */
  private sweep(): void {
    let names: string[];
    try { names = readdirSync(this.dir); } catch { return; }
    for (const name of names) {
      const id = /^(cal-[a-z2-7]{10})\.(?:address|json)$/.exec(name)?.[1];
      if (name.endsWith(".part") || (id !== undefined && this.get(id) === null)) rmSync(join(this.dir, name), { force: true });
    }
  }

  private addressFile(id: string): string { return join(this.dir, `${id}.address`); }
  private eventsFile(id: string): string { return join(this.dir, `${id}.json`); }

  list(): Calendar[] { return structuredClone(this.calendars); }
  get(id: string): Calendar | null { const c = this.calendars.find((x) => x.id === id); return c === undefined ? null : { ...c }; }
  /** How it was read last. Not a copy: nothing outside this file changes it. */
  state(id: string): Readonly<CalendarState> { return this.states.get(id) ?? EMPTY_STATE; }

  /** The secret address, or null when it is gone or its file could be read by others. */
  address(id: string): string | null { try { return readPrivate(this.addressFile(id), 8 * 1024).trim() || null; } catch { return null; } }
  /** The calendar that is read from this address already. */
  at(address: string): Calendar | null { return this.list().find((c) => this.address(c.id) === address) ?? null; }

  private write(next: Calendar[]): void {
    if (this.damaged) throw new Error("the list of calendars cannot be read, so nothing was changed");
    writePrivate(this.file, `${JSON.stringify({ version: 1, calendars: next }, null, 1)}\n`);
    this.calendars = next;
  }

  add(c: { name: string; host: string; address: string; addedAt: string; box?: string }, state: CalendarState): Calendar {
    const letters = "abcdefghijklmnopqrstuvwxyz234567";
    const made: Calendar = { id: `cal-${[...randomBytes(10)].map((b) => letters[b % 32]).join("")}`, name: c.name, host: c.host, shared: false, addedAt: c.addedAt, ...(c.box === undefined ? {} : { box: c.box }) };
    writePrivate(this.addressFile(made.id), `${c.address}\n`);
    try { this.write([...this.calendars, made]); } catch (e) { rmSync(this.addressFile(made.id), { force: true }); throw e; }
    this.keep(made.id, state);
    return made;
  }

  change(id: string, more: Partial<Pick<Calendar, "name" | "shared">>): void { this.write(this.calendars.map((c) => (c.id === id ? { ...c, ...more } : c))); }

  /** Keeps how it was read. One that was taken away meanwhile stays away. */
  keep(id: string, state: CalendarState): void {
    if (this.get(id) === null) return;
    // Read back from what is written, so that what is held is the events alone and not the whole file they were cut from.
    const words = JSON.stringify({ form: FORM, ...state });
    this.states.set(id, readState(JSON.parse(words)));
    writePrivate(this.eventsFile(id), words);
  }

  /** Its address, and all that was read from it. */
  remove(id: string): void {
    this.write(this.calendars.filter((c) => c.id !== id));
    this.states.delete(id);
    rmSync(this.addressFile(id), { force: true });
    rmSync(this.eventsFile(id), { force: true });
  }
}
