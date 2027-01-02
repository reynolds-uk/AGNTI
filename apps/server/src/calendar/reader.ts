// Reads the calendars again and again: every quarter of an hour, and less often one that fails. A calendar that cannot be read
// keeps what was read from it last.
import { FetchError, REAL_NET, fetchCalendar, fetchWords } from "./fetch.ts";
import type { Net } from "./fetch.ts";
import { davCalendars, davRead } from "./dav.ts";
import type { DavLogin, DavPlace } from "./dav.ts";
import { readingCalendar } from "./ical.ts";
import type { CalendarRead, Stretch } from "./ical.ts";
import { EMPTY_STATE, MOST_NAME } from "./store.ts";
import type { CalendarState, CalendarStore } from "./store.ts";

const EVERY_MS = 15 * 60_000;
const MOST_WAIT_MS = 60 * 60_000;
/** After this long the whole of it is read, changed or not: the days that are looked at have moved on. */
const WHOLE_MS = 20 * 60 * 60_000;
const DAYS_BACK = 2;
export const DAYS_ON = 60;
/** How long the reading may hold up everything else before it lets others go first. */
const AT_ONCE_MS = 12;

/** The days that are kept: from two days back to sixty days on. */
export function stretchFor(now: Date): Stretch {
  const day = (n: number): number => new Date(now.getFullYear(), now.getMonth(), now.getDate() + n).getTime();
  return { from: day(-DAYS_BACK), to: day(DAYS_ON + 1) };
}

/** Reads a file with pauses, so that a long one does not keep an answer in Chat waiting. */
async function readSlowly(file: Buffer, stretch: Stretch, signal: AbortSignal): Promise<CalendarRead> {
  const steps = readingCalendar(file, stretch);
  for (let since = performance.now(); ;) {
    const step = steps.next();
    if (step.done) return step.value;
    if (performance.now() - since < AT_ONCE_MS) continue;
    await new Promise((ok) => setImmediate(ok));
    signal.throwIfAborted();
    since = performance.now();
  }
}

export interface ReaderDeps { store: CalendarStore; net?: Net; now: () => Date; /** How the account of a mailbox is signed in to, or null when its password is gone. */ login?: (box: string) => DavLogin | null }

export class CalendarReader {
  private readonly d: ReaderDeps;
  private readonly net: Net;
  private readonly reading = new Map<string, { control: AbortController; done: Promise<void> }>();
  private readonly connecting = new Map<string, Set<AbortController>>();
  private adding = false;
  private readonly ending = new AbortController();
  private round: Promise<void> | null = null;

  constructor(d: ReaderDeps) { this.d = d; this.net = d.net ?? REAL_NET; }

  isReading(id: string): boolean { return this.reading.has(id); }

  /** What is at an address, or the reason why not. One at a time, because each can be large. */
  async first(address: string): Promise<{ ok: true; name: string | null; state: CalendarState } | { ok: false; problem: string }> {
    if (this.adding) return { ok: false, problem: "Another calendar is being added. Try again when it is there." };
    this.adding = true;
    const now = this.d.now();
    try {
      const got = await fetchCalendar(address, null, this.net, this.ending.signal);
      if (!got.changed) throw new FetchError("not-a-calendar");
      const { name, ...read } = await this.parse(got.file, now, this.ending.signal);
      const at = now.toISOString();
      return { ok: true, name, state: { ...EMPTY_STATE, ...read, etag: got.etag, lastModified: got.lastModified, triedAt: at, readAt: at, wholeAt: at } };
    } catch (e) { return { ok: false, problem: fetchWords(e) }; } finally { this.adding = false; }
  }

  /** The calendars of an account whose mailbox was just connected. Each is kept, and read behind it. One that is here already is passed over. */
  async connect(box: string, place: DavPlace, most: number): Promise<{ ok: true; names: string[]; /** There was no room for these. */ left: string[] } | { ok: false; problem: string }> {
    const login = this.d.login?.(box) ?? null, stop = new AbortController(), now = this.connecting.get(box) ?? new Set();
    if (login === null) return { ok: false, problem: fetchWords(new FetchError("login")) };
    this.connecting.set(box, now.add(stop));
    try {
      const found = await davCalendars(this.net, place, login, AbortSignal.any([stop.signal, this.ending.signal])), { store } = this.d, names: string[] = [], left: string[] = [];
      stop.signal.throwIfAborted();
      for (const c of found) {
        if (store.at(c.address) !== null) continue;
        const name = ([...c.name].slice(0, MOST_NAME).join("").trim() || login.user).slice(0, 200);
        if (store.list().length >= most) { left.push(name); continue; }
        const made = store.add({ name, host: new URL(c.address).host, address: c.address, addedAt: this.d.now().toISOString(), box }, { ...structuredClone(EMPTY_STATE) });
        names.push(name);
        void this.read(made.id);
      }
      return { ok: true, names, left };
    } catch (e) { return { ok: false, problem: fetchWords(e) }; } finally { now.delete(stop); if (now.size === 0) this.connecting.delete(box); }
  }
  /** The mailbox is taken away: its password goes nowhere any more, and no calendar of it is kept. */
  leave(box: string): void { for (const stop of this.connecting.get(box) ?? []) stop.abort(); }

  private async parse(file: Buffer, now: Date, signal: AbortSignal): Promise<CalendarRead> {
    try { return await readSlowly(file, stretchFor(now), signal); } catch (e) { throw signal.aborted ? e : new FetchError("not-a-calendar"); }
  }

  /** Reads one now. When it is being read already, that is waited for instead. */
  read(id: string): Promise<void> {
    const at = this.reading.get(id);
    if (at !== undefined) return at.done;
    if (this.ending.signal.aborted || this.d.store.get(id) === null) return Promise.resolve();
    const control = new AbortController();
    const done = this.once(id, AbortSignal.any([control.signal, this.ending.signal])).catch(() => { console.error("what was read from a calendar could not be kept"); }).finally(() => { this.reading.delete(id); });
    this.reading.set(id, { control, done });
    return done;
  }

  private async once(id: string, signal: AbortSignal): Promise<void> {
    const { store } = this.d;
    const was = store.state(id), now = this.d.now(), at = now.toISOString();
    try {
      const address = store.address(id);
      if (address === null) throw new FetchError("no-address");
      const since = was.wholeAt === null ? Infinity : now.getTime() - Date.parse(was.wholeAt), fresh = since >= 0 && since < WHOLE_MS;
      const { box } = store.get(id)!;
      if (box !== undefined) {
        const login = this.d.login?.(box) ?? null;
        if (login === null) throw new FetchError("login");
        const got = await davRead(this.net, address, login, stretchFor(now), fresh ? was.etag : null, signal);
        if (signal.aborted) return;
        if (got === null) { store.keep(id, { ...was, triedAt: at, readAt: at, problem: null, fails: 0 }); return; }
        const { name: _, ...read } = await this.parse(got.file, now, signal);
        store.keep(id, { ...read, triedAt: at, readAt: at, problem: null, fails: 0, wholeAt: at, etag: got.mark, lastModified: null });
        return;
      }
      const got = await fetchCalendar(address, fresh ? was : null, this.net, signal);
      if (signal.aborted) return;
      const good = { triedAt: at, readAt: at, problem: null, fails: 0 };
      if (!got.changed) { store.keep(id, { ...was, ...good }); return; }
      const { name: _, ...read } = await this.parse(got.file, now, signal);
      store.keep(id, { ...read, ...good, wholeAt: at, etag: got.etag, lastModified: got.lastModified });
    } catch (e) {
      if (signal.aborted) return;
      store.keep(id, { ...was, triedAt: at, problem: fetchWords(e), fails: was.fails + 1 });
    }
  }

  private due(id: string): boolean {
    const { triedAt, fails } = this.d.store.state(id);
    if (triedAt === null) return true;
    const gone = this.d.now().getTime() - Date.parse(triedAt);
    // Below nought the clock was put back.
    return !(gone >= 0 && gone < Math.min(MOST_WAIT_MS, EVERY_MS * 2 ** Math.min(fails, 10)));
  }

  /** Called every minute: reads the ones whose time has come, one after another. */
  tick(): void {
    if (this.round !== null || this.ending.signal.aborted) return;
    const due = this.d.store.list().filter((c) => this.due(c.id));
    if (due.length === 0) return;
    this.round = (async () => { for (const { id } of due) await this.read(id); })().finally(() => { this.round = null; });
  }

  /** Stops reading one that is taken away. */
  halt(id: string): void { this.reading.get(id)?.control.abort(); }
  stop(): void { this.ending.abort(); }
  async settled(): Promise<void> { await this.round; await Promise.all([...this.reading.values()].map((r) => r.done)); }
}
