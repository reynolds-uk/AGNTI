// Reads a calendar as every big one hands it over (iCalendar, RFC 5545), and gives the events of a stretch of days. Nothing in a
// calendar is trusted: it is read once from top to bottom, only what falls in those days is kept, and there is an end to the
// work. What cannot be read is left out and counted, never guessed at. The order things stand in does not matter.
import { createHash } from "node:crypto";
import { MEETING_FIELDS } from "./adapters/meetings.ts";
import { titleMark } from "./days.ts";
import { linkOf, placeWords } from "./link.ts";
import type { EventLink } from "./link.ts";
import { readRule, readTime, timesOf } from "./repeat.ts";
import type { Rule, Work } from "./repeat.ts";
import { DAY, HERE, UTC, momentOf, namedZone, writtenZone } from "./zones.ts";
import type { Change, Zone } from "./zones.ts";
import { htmlText } from "../mail/html.ts";
import { cutAt, seen, tidy } from "../mail/words.ts";

/** The first and the last day of an event that takes whole days, or the moments it starts and ends. */
export type EventTime = { allDay: true; first: string; last: string } | { allDay: false; start: number; end: number };
export type CalendarEvent = EventTime & {
  /** The same in every calendar that holds this event. */
  id: string;
  /** The same for every time of a series, in every calendar that holds it. */
  series: string;
  title: string; place: string; link: EventLink | null;
  /** The owner's time is not taken up by it. */
  free: boolean;
  /** Marked private in the calendar it comes from. */
  private: boolean;
  /** What is written in it, as plain words, and who is asked to it. Left out where there is nothing. */
  notes?: string; who?: string[];
  /** More is written in it than is kept. */
  cut?: true;
};
/**
 * What is private in a calendar beside the events that are kept: the series, whether or not one of them falls in these days, and
 * the titles of what could not be read or was too much. `full` when there is more than is written down.
 */
export interface Secret { series: string[]; titles: string[]; full: boolean }
export interface CalendarRead {
  name: string | null; events: CalendarEvent[];
  /** What was left out because it could not be read. */
  unread: { repeating: number; single: number };
  /** There was more than is kept. */
  cut: boolean;
  secret: Secret;
}

export const MOST_EVENTS = 5_000;
const MOST_ZONES = 200;
const MOST_WORK = 2_000_000;
const MOST_WORK_EACH = 200_000;
/** For all the zones a file writes itself. An honest one takes a few dozen. */
const MOST_WORK_ZONES = 200_000;
/** The most series, and the most titles, that are written down as private. */
export const MOST_SECRET = 20_000;
/** What is kept of one line, in bytes. A longer one holds a picture or a file, or is not honest. */
const MOST_LINE = 100_000;
/** Events that can fall in the days that are looked at, before their times are worked out. */
const MOST_KEPT = 20_000;
/** Events that go by one name and differ, with nothing that says which is the later. */
const MOST_ALIKE = 5;
/** Times written out one by one, in one event and in all of the file. Only those near the days in question count. */
const MOST_DATES = 5_000;
const MOST_DATES_IN_ALL = 20_000;
const MOST_RULES = 10;
const MOST_RULE = 2_000;
const MOST_MEETING_FIELDS = 5;
/** The most letters that are kept of what is written in one event, and in all of them with the names. */
const MOST_ABOUT = 40_000;
const MOST_NOTES = 4_000;
const MOST_NOTES_IN_ALL = 2_000_000;
const MOST_WHO = 30;
const MOST_ZONE_PARTS = 200;
const MOST_ZONE_DATES = 1_000;
/** How far a wall clock can be from UTC, and some to spare. */
const MARGIN = 2 * DAY;
/** A changed meeting is looked at when the one it stands for began this long before the days in question, because that one may go on into them. */
const LONG_AGO = 100 * DAY;
/** What is done before others get a turn: bytes read, or times worked out. */
const BYTES_AT_ONCE = 64 * 1024;
const TIMES_AT_ONCE = 250;

interface Field { value: string; zone: string | null; day: boolean; range: boolean }
interface Raw {
  uid: string | null; title: string; place: string; link: EventLink | null;
  start: Field | null; end: Field | null; length: string | null; rules: string[]; more: Field[]; not: Field[]; instead: Field | null;
  cancelled: boolean; free: boolean; private: boolean; version: number; stamp: string; notes: string; cut: boolean; who: string[];
  /** There is something in how it repeats that cannot be read. */
  unknownRule: boolean;
  /** Times long before the days in question were let go of. */
  letGo: boolean;
}
/** What is needed of an event only until its link is found. */
interface Written { place: string; url: string; about: string; meeting: string[]; who: Map<string, string> }
const newWritten = (): Written => ({ place: "", url: "", about: "", meeting: [], who: new Map() });
const newRaw = (): Raw => ({ uid: null, title: "", place: "", link: null, start: null, end: null, length: null, rules: [], more: [], not: [], instead: null, cancelled: false, free: false, private: false, version: 0, stamp: "", notes: "", cut: false, who: [], unknownRule: false, letGo: false });
interface RawZone { id: string; /** There is more of it than is read, so none of it counts. */ over: boolean; parts: { start: string | null; before: number | null; after: number | null; rules: string[]; more: string[] }[] }

/** Marks that nobody sees and that turn, hide or join what is written. */
const UNSEEN = /[\p{Cc}\u00ad\u061c\u200b\u200e\u200f\u2028-\u202e\u2060-\u206f\ufeff\u{e0000}-\u{e007f}]+/gu;
const unescaped = (value: string): string => value.replace(/\\([\\;,nN])/g, (_, c: string) => (c === "n" || c === "N" ? "\n" : c));
const words = (value: string, most: number): string => [...unescaped(value.slice(0, most * 8)).replace(UNSEEN, " ").replace(/\s+/g, " ").trim()].slice(0, most).join("");
const short = (value: string, most: number): string => (value.length > most ? value.slice(0, most) : value).trim();
/** The line some calendars put before and after what they add themselves about the way in, which has a button of its own. */
const FENCE = /^[-:~]{20,}$/;
function noteWords(about: string): { notes: string; cut: boolean } {
  const plain = /<\/?(?:br|p|div|span|a|b|i|u|ul|ol|li|strong|em|html)[\s/>]/i.test(about) ? htmlText(about, about.length, true).text : about;
  const lines = seen(plain).split("\n"), first = lines.findIndex((l) => FENCE.test(l.trim())), last = lines.findLastIndex((l) => FENCE.test(l.trim()));
  if (first !== last) lines.splice(first, last - first + 1);
  const text = tidy(lines.join("\n")).replace(/^\n+/, "");
  return { notes: cutAt(text, MOST_NOTES), cut: text.length > MOST_NOTES || about.length >= MOST_ABOUT };
}
/** Who somebody is by the name they go by, or else by the address. A room is nobody. */
function person(about: ReadonlyMap<string, string>, value: string): { address: string; name: string } | null {
  const address = words(value.replace(/^\s*mailto:/i, ""), 120).toLowerCase(), name = words(about.get("CN") ?? "", 80);
  if (/^(?:room|resource)$/i.test(about.get("CUTYPE") ?? "") || (address === "" && name === "")) return null;
  const shown = /[\p{L}\p{N}]/u.test(name) && !name.includes("@") ? name : address || name;
  return { address: address || name, name: `${shown}${about.get("PARTSTAT")?.toUpperCase() === "DECLINED" ? " (said no)" : ""}` };
}
const hashOf = (text: string): string => createHash("sha256").update(text).digest("base64url").slice(0, 22);
const wallDay = (wall: number): string => new Date(wall).toISOString().slice(0, 10);

/** A line taken apart: its name, what is said about it, and its value. Colons and semicolons between quotes are part of the words. */
function takeApart(line: string): { name: string; about: Map<string, string>; value: string } | null {
  const about = new Map<string, string>();
  let name = "", from = 0, quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line.charCodeAt(i);
    if (c === 34) { quoted = !quoted; continue; }
    if (quoted || (c !== 58 && c !== 59)) continue;
    const piece = line.slice(from, i);
    if (name === "") { name = piece.trim().toUpperCase(); if (name === "") return null; }
    else if (about.size < 20) { const cut = piece.indexOf("="); if (cut > 0) about.set(piece.slice(0, cut).toUpperCase(), piece.slice(cut + 1, cut + 300).replace(/"/g, "")); }
    from = i + 1;
    if (c === 58) return { name, about, value: line.slice(from) };
  }
  return null;
}

/** "+0100", as milliseconds. */
function readOffset(value: string): number | null {
  const m = /^([+-])(\d{2})(\d{2})(\d{2})?$/.exec(value.trim());
  return m === null ? null : (m[1] === "-" ? -1 : 1) * ((Number(m[2]) * 60 + Number(m[3])) * 60 + Number(m[4] ?? 0)) * 1000;
}

/** "PT1H30M" or "P2D", as milliseconds. */
function readLength(value: string): number | null {
  const m = /^\+?P(?:(\d{1,6})W)?(?:(\d{1,6})D)?(?:T(?:(\d{1,6})H)?(?:(\d{1,6})M)?(?:(\d{1,8})S)?)?$/i.exec(value.trim());
  if (m === null) return null;
  const [w, d, h, mi, s] = m.slice(1).map((n) => Number(n ?? 0)) as [number, number, number, number, number];
  return (w * 7 + d) * DAY + ((h * 60 + mi) * 60 + s) * 1000;
}

/** The later version of one event. Null when neither says that it is. */
const later = (a: Raw, b: Raw): Raw | null => (a.version !== b.version ? (a.version > b.version ? a : b) : a.stamp !== b.stamp ? (a.stamp > b.stamp ? a : b) : null);

/** The stretch of days that is looked at: moments, from the start of one day to the end of another. */
export interface Stretch { from: number; to: number }

const NEW_LINE = 10, RETURN = 13, SPACE = 32, TAB = 9;

/**
 * The lines of a file, whole again. A line that is too long goes on in the next one, which starts with a space. It can be cut in
 * the middle of a letter, so the pieces are put together before the bytes are read as letters. Gives null now and then, when
 * others should get a turn.
 */
function* linesOf(file: Buffer): Generator<string | null> {
  const ends = file.includes(NEW_LINE) ? NEW_LINE : RETURN;
  for (let at = 0, turn = 0; at < file.length;) {
    const pieces: Buffer[] = [];
    let kept = 0;
    for (let first = true; first || (at < file.length && (file[at] === SPACE || file[at] === TAB)); first = false) {
      const from = first ? at : at + 1;
      let stop = from;
      while (stop < file.length && file[stop] !== ends) stop++;
      const to = Math.min(stop > from && file[stop - 1] === RETURN ? stop - 1 : stop, from + MOST_LINE - kept);
      if (to > from) { pieces.push(file.subarray(from, to)); kept += to - from; }
      turn += stop - at + 1;
      at = stop + 1;
      if (turn > BYTES_AT_ONCE) { turn = 0; yield null; }
    }
    if (kept > 0) yield (pieces.length === 1 ? pieces[0]! : Buffer.concat(pieces)).toString("utf8");
  }
}

/**
 * Reads a calendar, a little at a time: whoever calls it can do something else between two steps. `file` is the calendar as it came.
 * Throws when it is not a calendar at all.
 */
export function* readingCalendar(file: Buffer, stretch: Stretch): Generator<void, CalendarRead> {
  const zonesWritten = new Map<string, RawZone>();
  const series = new Map<string, Raw[]>();
  const changed = new Map<string, Map<string, Raw>>();
  const unread = { repeating: 0, single: 0 };
  let name: string | null = null;
  let nameless = 0, kept = 0, dates = 0;
  let cut = false;
  /** Every series with something private in it, written down before anything else is done with it. */
  const secret = new Set<string>();
  /** What was let go of though it could fall in these days: its series, and its title. */
  const lost = new Map<string, string>();
  let full = false;
  const note = (raw: Raw, uid: string): void => { if (raw.private) { if (secret.size < MOST_SECRET) secret.add(hashOf(uid)); else full = true; } };
  const lose = (raw: Raw, uid: string): void => {
    const title = titleMark(raw.title);
    if (title !== null) { if (lost.size < MOST_SECRET) lost.set(`${hashOf(uid)} ${title}`, title); else full = true; }
  };
  /** The zones that are named by an event that is kept. */
  const used = new Set<string>();

  /** Whether an event can fall in the days that are looked at. Most of a long calendar is over, and is let go of here. */
  const keep = (raw: Raw, written: Written): void => {
    const uid = raw.uid ?? `\u0000${nameless++} ${raw.title}`;
    note(raw, uid);
    const start = raw.start === null ? null : readTime(raw.start.value);
    if (start === null) { if (!raw.cancelled) unread.single++; return lose(raw, uid); }
    const repeats = raw.rules.length > 0 || raw.more.length > 0 || raw.unknownRule;
    if (raw.instead === null) {
      if (start.wall > stretch.to + MARGIN && raw.more.length === 0) return;
      const last = raw.end === null ? null : readTime(raw.end.value);
      const until = Math.max(start.wall, last?.wall ?? start.wall + (raw.length === null ? 0 : readLength(raw.length) ?? 0));
      if (!repeats && until < stretch.from - MARGIN) return;
      const ends = raw.rules.map(untilOf);
      if (repeats && raw.more.length === 0 && ends.length > 0 && ends.every((e) => e !== null && e + until - start.wall < stretch.from - MARGIN)) return;
    } else {
      const was = readTime(raw.instead.value)?.wall;
      const near = (wall: number): boolean => wall <= stretch.to + MARGIN && wall >= stretch.from - LONG_AGO;
      if (was !== undefined && !raw.instead.range && !near(was) && !near(start.wall)) return;
    }
    if (kept >= MOST_KEPT) { cut = true; return lose(raw, uid); }
    kept++;
    for (const f of [raw.start, raw.end, raw.instead, ...raw.more, ...raw.not]) if (f != null && f.zone !== null && used.size < MOST_ZONES) used.add(f.zone);
    raw.link = linkOf(written);
    raw.place = words(placeWords(written.place), 200);
    ({ notes: raw.notes, cut: raw.cut } = noteWords(written.about));
    raw.who = [...written.who.values()].slice(0, MOST_WHO);
    if (written.who.size > MOST_WHO) raw.who.push(`and ${written.who.size - MOST_WHO} more`);
    if (raw.instead !== null) {
      const mine = changed.get(uid) ?? new Map<string, Raw>();
      const which = `${raw.instead.zone ?? ""} ${raw.instead.value}`;
      const old = mine.get(which);
      mine.set(which, old === undefined ? raw : later(old, raw) ?? raw);
      changed.set(uid, mine);
      return;
    }
    const same = series.get(uid);
    if (same === undefined) { series.set(uid, [raw]); return; }
    // The same event twice in one file is one event, unless the two differ and neither says that it is the later one.
    const at = same.findIndex((o) => later(o, raw) !== null || o.start!.value === raw.start!.value);
    if (at !== -1) same[at] = later(same[at]!, raw) ?? raw;
    else if (same.length < MOST_ALIKE) same.push(raw);
    else { unread[repeats ? "repeating" : "single"]++; lose(raw, uid); }
  };

  /** One that has no end in the file is not shown, and is still private when it says so. */
  const unended = (raw: Raw): void => { const uid = raw.uid ?? ""; note(raw, uid); lose(raw, uid); };
  const inside: string[] = [];
  let event: Raw | null = null, zone: RawZone | null = null;
  let written = newWritten();
  let begun = false;
  for (const line of linesOf(file)) {
    if (line === null) { yield; continue; }
    if (!begun) {
      const first = line.replace("\ufeff", "").trim();
      if (first === "") continue;
      if (first.toUpperCase() !== "BEGIN:VCALENDAR") break;
      begun = true;
    }
    const p = takeApart(line);
    if (p === null) continue;
    const { about, value } = p;
    if (p.name === "BEGIN") {
      const what = value.trim().toUpperCase();
      if (inside.length > 20) continue;
      inside.push(what);
      if (what === "VEVENT") { if (event !== null) unended(event); event = newRaw(); written = newWritten(); }
      else if (what === "VTIMEZONE") zone = { id: "", over: false, parts: [] };
      else if (zone !== null && (what === "STANDARD" || what === "DAYLIGHT")) { if (zone.parts.length >= MOST_ZONE_PARTS) zone.over = true; else zone.parts.push({ start: null, before: null, after: null, rules: [], more: [] }); }
      continue;
    }
    if (p.name === "END") {
      const what = value.trim().toUpperCase();
      const open = inside.lastIndexOf(what);
      if (open === -1) continue;
      inside.length = open;
      if (what === "VEVENT" && event !== null) { keep(event, written); event = null; }
      if (what === "VTIMEZONE" && zone !== null) { if (zone.id !== "" && !zone.over && zonesWritten.size < MOST_ZONES) zonesWritten.set(zone.id, zone); zone = null; }
      continue;
    }
    const here = inside.at(-1);
    if (here === "VCALENDAR") {
      if ((p.name === "X-WR-CALNAME" || (p.name === "NAME" && name === null)) && words(value, 80) !== "") name = words(value, 80);
    } else if (here === "VTIMEZONE" && zone !== null) {
      if (p.name === "TZID") zone.id = short(value, 300);
    } else if ((here === "STANDARD" || here === "DAYLIGHT") && zone !== null) {
      const part = zone.parts.at(-1);
      if (part === undefined || zone.over) continue;
      if (p.name === "DTSTART") part.start = value;
      else if (p.name === "TZOFFSETFROM") part.before = readOffset(value);
      else if (p.name === "TZOFFSETTO") part.after = readOffset(value);
      else if (p.name === "RRULE") { if (part.rules.length >= MOST_RULES || value.length > MOST_RULE) zone.over = true; else part.rules.push(value); }
      else if (p.name === "RDATE") { part.more.push(...value.split(",", MOST_ZONE_DATES + 1)); if (zone.parts.reduce((n, x) => n + x.more.length, 0) > MOST_ZONE_DATES) zone.over = true; }
    } else if (here === "VEVENT" && event !== null) {
      const field = (v: string): Field => ({ value: short(v, 100), zone: about.get("TZID") ?? null, day: about.get("VALUE")?.toUpperCase() === "DATE", range: about.has("RANGE") });
      switch (p.name) {
        case "UID": event.uid = value.trim().slice(0, 1_000) || null; break;
        case "SUMMARY": event.title = words(value, 200); break;
        case "LOCATION": written.place = unescaped(value.slice(0, 4_000)); break;
        case "DESCRIPTION": written.about = unescaped(value.slice(0, MOST_ABOUT)); break;
        // Who called it is among those who are asked to it as a rule, and then says so there.
        case "ATTENDEE": case "ORGANIZER": {
          const who = person(about, value);
          if (who !== null && written.who.size < 1_000 && !(p.name === "ORGANIZER" && written.who.has(who.address))) written.who.set(who.address, who.name);
          break;
        }
        case "URL": written.url = short(value, 4_000); break;
        case "DTSTART": event.start = field(value); break;
        case "DTEND": event.end = field(value); break;
        case "DURATION": event.length = short(value, 100); break;
        case "RRULE": if (value.length > MOST_RULE || event.rules.length >= MOST_RULES) event.unknownRule = true; else event.rules.push(value); break;
        case "EXRULE": event.unknownRule = true; break;
        case "RDATE": case "EXDATE": {
          if (event.unknownRule) break;
          const list = p.name === "RDATE" ? event.more : event.not;
          for (const v of value.split(",")) {
            if (v.trim() === "") continue;
            const wall = readTime(v.split("/", 1)[0]!)?.wall;
            // One that is far from the days in question changes nothing in them.
            if (wall !== undefined && wall > stretch.to + MARGIN) continue;
            if (wall !== undefined && wall < stretch.from - LONG_AGO) { event.letGo = true; continue; }
            if (list.length >= MOST_DATES || ++dates > MOST_DATES_IN_ALL) { event.more = []; event.not = []; event.unknownRule = true; break; }
            list.push(field(v));
          }
          if (value.length >= MOST_LINE - 1_000) event.unknownRule = true;
          break;
        }
        case "RECURRENCE-ID": event.instead = field(value); break;
        case "STATUS": event.cancelled = value.trim().toUpperCase() === "CANCELLED"; break;
        case "TRANSP": event.free = value.trim().toUpperCase() === "TRANSPARENT"; break;
        case "CLASS": event.private ||= value.trim().toUpperCase() !== "PUBLIC"; break;
        case "SEQUENCE": event.version = Number.parseInt(value, 10) || 0; break;
        case "DTSTAMP": if (event.stamp === "") event.stamp = short(value, 40); break;
        case "LAST-MODIFIED": event.stamp = short(value, 40); break;
        default: if (MEETING_FIELDS.includes(p.name) && written.meeting.length < MOST_MEETING_FIELDS) written.meeting.push(short(value, 4_000));
      }
    }
  }
  if (!begun) throw new Error("not a calendar");
  if (event !== null) unended(event);
  yield;

  const work: Work = { left: MOST_WORK };
  // Each zone that is used, by its name: out of the world's list, and else as the file itself writes it.
  const zones = new Map<string, Zone | null>();
  const zoneWork: Work = { left: MOST_WORK_ZONES };
  for (const id of used) {
    const own = zonesWritten.get(id);
    zones.set(id, namedZone(id) ?? (own === undefined ? null : yield* zoneFrom(own, stretch, zoneWork)));
    yield;
  }
  const read = (f: Field, zone?: Zone | null): { wall: number; day: boolean; zone: Zone; moment: number } | null => {
    const t = readTime(f.value);
    if (t === null) return null;
    if (t.day || f.day) { const wall = Math.floor(t.wall / DAY) * DAY; return { wall, day: true, zone: HERE, moment: momentOf(HERE, wall) }; }
    const z = t.utc ? UTC : f.zone !== null ? zones.get(f.zone) ?? null : zone ?? HERE;
    return z === null ? null : { wall: t.wall, day: false, zone: z, moment: momentOf(z, t.wall) };
  };

  const events: CalendarEvent[] = [];
  let room = MOST_NOTES_IN_ALL;
  const put = (uid: string, raw: Raw, start: { wall: number; day: boolean; zone: Zone }, length: number): void => {
    let time: EventTime;
    if (start.day) time = { allDay: true, first: wallDay(start.wall), last: wallDay(start.wall + Math.max(1, Math.ceil(length / DAY)) * DAY - DAY) };
    else { const moment = momentOf(start.zone, start.wall); time = { allDay: false, start: moment, end: moment + length }; }
    const [from, to] = time.allDay ? [momentOf(HERE, start.wall), momentOf(HERE, Date.parse(time.last) + DAY)] : [time.start, time.end];
    if (from >= stretch.to || to < stretch.from || (to === stretch.from && to !== from)) return;
    if (events.length >= MOST_EVENTS) { cut = true; lose(raw, uid); return; }
    // A long series says the same in each of its events, and there is an end to that too.
    const size = raw.notes.length + raw.who.join("").length, fits = size <= room;
    if (fits) room -= size;
    const more = !fits ? { cut: true as const } : { ...(raw.notes === "" ? {} : { notes: raw.notes }), ...(raw.who.length === 0 ? {} : { who: raw.who }), ...(raw.cut ? { cut: true as const } : {}) };
    events.push({ ...time, id: hashOf(`${uid}\n${time.allDay ? time.first : time.start}`), series: hashOf(uid), title: raw.title, place: raw.place, link: raw.link, free: raw.free, private: raw.private, ...more });
  };
  /** How long it lasts. A day that has no end is one day; a time that has none is a moment. Null when the end cannot be read. */
  const lengthOf = (raw: Raw, start: { wall: number; day: boolean; zone: Zone; moment: number }): number | null => {
    if (raw.end !== null) {
      const end = read(raw.end, start.zone);
      if (end === null) return null;
      return Math.max(0, start.day || end.day ? end.wall - start.wall : end.moment - start.moment);
    }
    return raw.length === null ? (start.day ? DAY : 0) : readLength(raw.length);
  };

  /** One changed meeting, at its own time. */
  const putChanged = (uid: string, raw: Raw): void => {
    if (raw.cancelled) return;
    const start = read(raw.start!);
    const length = start === null ? null : lengthOf(raw, start);
    if (start === null || length === null) { unread.single++; lose(raw, uid); } else put(uid, raw, start, length);
  };

  let turn = 0;
  /** Whether others should get a turn now. */
  const enough = (): boolean => ++turn % TIMES_AT_ONCE === 0;
  for (const [uid, all] of series) {
    const changes = [...(changed.get(uid)?.values() ?? [])];
    changed.delete(uid);
    for (const raw of all) {
      yield;
      if (raw.cancelled) continue;
      const repeats = raw.rules.length > 0 || raw.more.length > 0 || raw.unknownRule;
      const start = read(raw.start!);
      const length = start === null ? null : lengthOf(raw, start);
      if (start === null || length === null) { unread[repeats ? "repeating" : "single"]++; lose(raw, uid); continue; }
      // The times that a changed meeting stands instead of. Where one cannot be read, or means all that follow too, the rest is not to be trusted.
      const instead: ReturnType<typeof read>[] = [];
      for (const c of changes) { instead.push(c.instead!.range ? null : read(c.instead!, start.zone)); if (enough()) yield; }
      const times = instead.includes(null) || raw.unknownRule || (raw.letGo && length > LONG_AGO - 2 * MARGIN) ? null : repeats ? yield* timesFrom(raw, start, length, read, stretch, work, enough) : [start.wall];
      if (times === null) {
        // One that ended long ago is missed by nobody.
        const ends = raw.rules.map(untilOf);
        if (raw.more.length > 0 || ends.length === 0 || ends.some((e) => e === null || e + length >= stretch.from - MARGIN)) { unread.repeating++; lose(raw, uid); }
        continue;
      }
      const moments = new Set(instead.flatMap((t) => (t!.day ? [] : [t!.moment]))), days = new Set(instead.flatMap((t) => (t!.day ? [wallDay(t!.wall)] : [])));
      for (const wall of times) {
        if (!moments.has(momentOf(start.zone, wall)) && !days.has(wallDay(wall))) put(uid, raw, { ...start, wall }, length);
        if (cut) break;
        if (enough()) yield;
      }
    }
    // It says nothing of its own about being private, or says less than its series does.
    const hidden = secret.has(hashOf(uid));
    if (all.some((raw) => !raw.cancelled)) for (const raw of changes) { raw.private ||= hidden; putChanged(uid, raw); if (enough()) yield; }
  }
  // A meeting out of a series the file does not hold, such as one the owner was asked to alone.
  for (const [uid, all] of changed) for (const raw of all.values()) { raw.private ||= secret.has(hashOf(uid)); putChanged(uid, raw); if (enough()) yield; }

  const titles = new Set<string>();
  for (const [key, title] of lost) if (secret.has(key.slice(0, key.indexOf(" ")))) titles.add(title);
  // When nothing at all is private, it does not matter how much was let go of.
  return { name, events, unread, cut, secret: { series: [...secret], titles: [...titles], full: full && secret.size > 0 } };
}

/** The day a rule ends at the latest, by any clock, or null when it says none. */
const untilOf = (rule: string): number | null => { const day = readTime(/UNTIL=(\d{8})/i.exec(rule)?.[1] ?? ""); return day === null ? null : day.wall + 2 * DAY; };

/** The wall times a series has in these days, or null when it cannot be read or asks for too much. */
function* timesFrom(raw: Raw, start: { wall: number; day: boolean; zone: Zone }, length: number, read: (f: Field, zone?: Zone) => { wall: number; day: boolean; moment: number } | null, stretch: Stretch, all: Work, enough: () => boolean): Generator<void, number[] | null> {
  if (all.left <= 0) return null;
  const from = stretch.from - MARGIN - length, to = stretch.to + MARGIN;
  const work: Work = { left: Math.min(all.left, MOST_WORK_EACH) };
  const before = work.left;
  const times = new Set<number>(raw.rules.length === 0 && start.wall >= from && start.wall <= to ? [start.wall] : []);
  for (const text of raw.rules) {
    const rule = readRule(text);
    const given = rule === null ? null : timesOf(rule, start.wall, from, to, work);
    if (given === null) { all.left -= before - work.left; return null; }
    for (const wall of given) if (stillOn(rule!, start, wall)) times.add(wall);
  }
  all.left -= before - work.left;
  for (const f of raw.more) {
    // A stretch of time may be given instead of a start. Its start is what counts here.
    const t = read({ ...f, value: f.value.split("/")[0]! }, start.zone);
    if (t === null) return null;
    const wall = start.day || t.day ? t.wall : t.moment + start.zone.offset(t.moment);
    if (wall >= from && wall <= to) times.add(wall);
    if (enough()) yield;
  }
  const days = new Set<string>(), moments = new Set<number>();
  for (const f of raw.not) {
    const t = read(f, start.zone);
    if (t === null) return null;
    if (t.day) days.add(wallDay(t.wall)); else moments.add(t.moment);
    if (enough()) yield;
  }
  return [...times].filter((wall) => !days.has(wallDay(wall)) && !moments.has(momentOf(start.zone, wall))).sort((a, b) => a - b);
}

/** Whether a time is not after the end of its rule. */
function stillOn(rule: Rule, start: { day: boolean; zone: Zone }, wall: number): boolean {
  if (rule.until === null) return true;
  const { kind, at } = rule.until;
  if (kind === "day") return wall < at + DAY;
  if (kind === "wall") return wall <= at;
  // The end of a series of whole days should be a day. Where it is a moment, midnight in UTC is meant as the day itself.
  if (start.day && at % DAY === 0) return wall <= at;
  return momentOf(start.zone, wall) <= at;
}

/** A zone as the file writes it: when its clocks went forward and back last, and do in these days. */
function* zoneFrom(raw: RawZone, stretch: Stretch, work: Work): Generator<void, Zone | null> {
  const changes: Change[] = [];
  for (const part of raw.parts) {
    const start = part.start === null ? null : readTime(part.start);
    if (start === null || part.before === null || part.after === null) return null;
    const walls = [start.wall];
    for (const text of part.rules) {
      const rule = readRule(text);
      yield;
      if (rule === null) return null;
      // Many begin in 1601. The last time each rule gave before these days is enough, or the last before it ended.
      const from = Math.max(start.wall, Math.min(stretch.from, rule.until?.at ?? Infinity) - 9 * 366 * DAY * rule.interval);
      const times = timesOf(rule, start.wall, rule.count === null ? from : start.wall, stretch.to + MARGIN, work);
      if (times === null) return null;
      walls.push(...times.filter((wall) => stillOn(rule, { day: false, zone: { offset: () => part.before! } }, wall)));
    }
    if ((work.left -= 1 + part.more.length) < 0) return null;
    for (const more of part.more) { const t = readTime(more); if (t === null) return null; walls.push(t.wall); }
    for (const wall of walls) changes.push({ wall, before: part.before, after: part.after });
  }
  return writtenZone(changes);
}

/** Reads a calendar in one go. */
export function readCalendar(file: Buffer | string, stretch: Stretch): CalendarRead {
  const steps = readingCalendar(typeof file === "string" ? Buffer.from(file, "utf8") : file, stretch);
  for (;;) { const step = steps.next(); if (step.done) return step.value; }
}
