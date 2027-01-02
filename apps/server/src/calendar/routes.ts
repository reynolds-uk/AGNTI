// The requests about calendars: which there are, adding one, how each is read, and the events by day. The secret address goes in
// and never comes out again: what is shown of it is the host alone. Nothing here changes an event, because nothing in AGNTI can.
import type { RecordStore } from "../record/record.ts";
import type { AiStore } from "../ais/store.ts";
import { allowedNames } from "../ais/allowed.ts";
import { projectOf } from "../chat/picked-project.ts";
import { projectsNamed } from "../chat/whole-picture.ts";
import { WHERE } from "./adapters/where.ts";
import { MOST_A_DAY, dateOf, daysOf, near, together } from "./days.ts";
import { hostOf, readAddress } from "./fetch.ts";
import { DAYS_ON } from "./reader.ts";
import type { CalendarReader } from "./reader.ts";
import { EVENT_GONE, eventOf } from "./told.ts";
import { MOST_CALENDARS, MOST_NAME } from "./store.ts";
import type { Calendar, CalendarStore } from "./store.ts";

export interface CalendarDeps { store: RecordStore; calendars: CalendarStore; reader: CalendarReader; ais: AiStore; now: () => string }
export interface CalendarReply { status: number; body: unknown }
const no = (error: string, status = 400): CalendarReply => ({ status, body: { error } });
const DAMAGED = "The list of your calendars can't be read, so nothing was changed. The guide says how to mend it.";
const GONE = "That calendar is no longer here.";
const MOST_DAYS = 14;
/** For the page of a project, which looks far ahead and shows a few. */
const FEW_A_DAY = { allDay: 4, timed: 4 };

function view(d: CalendarDeps, c: Calendar): Record<string, unknown> {
  const s = d.calendars.state(c.id);
  return { id: c.id, name: c.name, host: c.host, ...(c.box === undefined ? {} : { box: c.box }), shared: c.shared, reading: d.reader.isReading(c.id), readAt: s.readAt, triedAt: s.triedAt, problem: s.problem, unread: s.unread, cut: s.cut, events: s.events.length };
}

function list(d: CalendarDeps, more: Record<string, unknown> = {}): Record<string, unknown> {
  return { calendars: d.calendars.list().map((c) => view(d, c)), damaged: d.calendars.damaged, most: MOST_CALENDARS, where: WHERE, allowed: allowedNames(d.ais), ...more };
}

function readName(raw: unknown): string | null {
  const name = typeof raw === "string" ? raw.replace(/[\s\p{Cc}\u202a-\u202e\u2066-\u2069]+/gu, " ").trim() : "";
  return [...name].length > MOST_NAME ? null : name;
}
const LONG = `A name is at most ${MOST_NAME} characters.`;

function days(d: CalendarDeps, query: URLSearchParams): CalendarReply {
  const asked = query.get("days") ?? "2", project = query.get("project");
  const most = project === null ? MOST_DAYS : DAYS_ON, count = /^\d{1,2}$/.test(asked) ? Number(asked) : 0;
  if (count < 1 || count > most) return no(`days is a number from 1 to ${most}`);
  const its = project === null ? null : /^[1-9]\d{0,14}$/.test(project) ? d.store.getProject(Number(project)) : undefined;
  if (its === undefined || (project !== null && its === null)) return no("no such project", 404);
  const now = new Date(d.now());
  const all = d.calendars.list();
  let events = together(all.map(({ id }) => ({ id, events: near(d.calendars.state(id).events, now, 0, count) })));
  if (its) events = events.filter((e) => projectsNamed([its], `${e.title}\n${e.place}`).length > 0);
  return { status: 200, body: {
    today: dateOf(now), offset: -now.getTimezoneOffset(), days: daysOf(events, now, 0, count, its ? FEW_A_DAY : MOST_A_DAY),
    calendars: all.map((c) => { const { readAt, problem, unread, cut } = d.calendars.state(c.id); return { id: c.id, name: c.name, readAt, problem, unread, cut }; }),
  } };
}

/** Answers a request about calendars, or null when the address is not one of these. */
export async function calendarRoute(d: CalendarDeps, method: string, path: string, query: URLSearchParams, body: (keys: string[]) => Promise<Record<string, unknown> | string>): Promise<CalendarReply | null> {
  if (path === "/api/calendar") return method === "GET" ? days(d, query) : null;
  const event = /^\/api\/calendar\/([A-Za-z0-9_-]{22})$/.exec(path);
  if (event) {
    if (method !== "GET") return null;
    const e = eventOf(d.calendars, event[1]!);
    return e === undefined ? no(EVENT_GONE, 404) : { status: 200, body: { event: { id: e.id, notes: e.notes ?? "", who: e.who ?? [], cut: e.cut === true, project: projectOf(d.store, `${e.title}\n${e.place}`) } } };
  }
  if (path === "/api/calendars" && method === "GET") return { status: 200, body: list(d) };
  if (path === "/api/calendars" && method === "POST") {
    const b = await body(["address", "name"]);
    if (typeof b === "string") return no(b);
    if (d.calendars.damaged) return no(DAMAGED, 409);
    const read = readAddress(b.address), name = readName(b.name);
    if (!read.ok) return no(read.error);
    if (name === null) return no(LONG);
    const full = (): CalendarReply | null => {
      const there = d.calendars.at(read.address);
      if (there !== null) return no(`That calendar is here already, as ${there.name}.`, 409);
      return d.calendars.list().length >= MOST_CALENDARS ? no(`There can be ${MOST_CALENDARS} calendars. Take one away first.`, 409) : null;
    };
    const before = full();
    if (before !== null) return before;
    // It is read before it is kept, so that a wrong address is found out while it can still be put right.
    const first = await d.reader.first(read.address);
    if (!first.ok) return no(first.problem, 409);
    // Another request may have added one meanwhile.
    const after = full();
    if (after !== null) return after;
    const host = hostOf(read.address), own = readName((first.name ?? "").slice(0, MOST_NAME)) ?? "";
    const made = d.calendars.add({ name: name || own || host.slice(0, MOST_NAME), host, address: read.address, addedAt: d.now() }, first.state);
    return { status: 201, body: list(d, { made: made.id }) };
  }

  const one = /^\/api\/calendars\/(cal-[a-z2-7]{10})(\/read)?$/.exec(path);
  if (!one) return null;
  const id = one[1]!;
  if (one[2] !== undefined ? method !== "POST" : method !== "PUT" && method !== "DELETE") return null;
  const b = await body(method === "PUT" ? ["name", "shared"] : []);
  if (typeof b === "string") return no(b);
  if (d.calendars.damaged) return no(DAMAGED, 409);
  if (d.calendars.get(id) === null) return no(GONE, 404);
  if (method === "POST") {
    await d.reader.read(id);
    return d.calendars.get(id) === null ? no(GONE, 404) : { status: 200, body: list(d) };
  }
  if (method === "DELETE") {
    d.reader.halt(id);
    d.calendars.remove(id);
    return { status: 200, body: list(d) };
  }
  if (b.shared !== undefined && typeof b.shared !== "boolean") return no("shared must be yes or no");
  const name = b.name === undefined ? undefined : readName(b.name);
  if (name === null) return no(LONG);
  if (name === "") return no("Give it a name.");
  d.calendars.change(id, { ...(name === undefined ? {} : { name }), ...(b.shared === undefined ? {} : { shared: b.shared }) });
  return { status: 200, body: list(d) };
}
