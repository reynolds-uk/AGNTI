// What the AIs were used for, and when AGNTI leaves one alone. A plan the owner pays for has no price for each question, so
// the monthly limit does not see it. AGNTI could still use one up: by asking too much by itself, or by asking again and again
// when its company has said that it is used up. So everything is counted here, in questions, and three rules rest on it:
// what AGNTI does by itself has a share for each day; an AI that has reached its limit is left alone until it is likely to
// answer; and a job whose answers nobody reads waits. The owner's own questions are never held back.
import { join } from "node:path";
import type { Answerer } from "./answerer.ts";
import { DoorError } from "./door-client.ts";
import { readPrivate, writePrivate } from "./store.ts";
import { opensAt } from "./opens.ts";
import { usedUp } from "./words.ts";
import { ModelError } from "../model/client.ts";
import { QUESTION, worth } from "../../../../packages/shared/src/ai-use.ts";
import type { Took } from "../../../../packages/shared/src/ai-use.ts";

/** Who wanted it: the owner; a job that runs by itself; a summary that AGNTI writes again by itself; a change to a project. */
export type Purpose = "you" | "jobs" | "summaries" | "building";
export const BY_ITSELF: readonly Purpose[] = ["jobs", "summaries"];

export const FIRST_SHARE = 50;
export const SHARES = [10, 25, 50, 100, 200] as const;
/** A job waits when this many of its answers were not read. */
export const UNREAD_MOST = 3;
const KEEP_DAYS = 35;
const HOUR = 3_600_000;
const LONGEST_REST = 12 * HOUR;

interface Tally { asked: number; failed: number; worth: number }
/** By AI, then by what it was for. */
type Day = Record<string, Partial<Record<Purpose, Tally>>>;
interface Rest { since: string; until: string; hours: number }
interface Kept { version: 1; share: number; days: Record<string, Day>; rests: Record<string, Rest>; /** By day, then by job. */ jobs: Record<string, Record<string, number>> }

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const whole = (v: unknown): number => (typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? v : 0);
const PURPOSES: readonly Purpose[] = ["you", "jobs", "summaries", "building"];

function read(v: unknown): Kept | null {
  if (!isObj(v) || v.version !== 1 || !isObj(v.days) || !isObj(v.rests) || !isObj(v.jobs)) return null;
  const share = whole(v.share);
  const days: Kept["days"] = {}, rests: Kept["rests"] = {}, jobs: Kept["jobs"] = {};
  for (const [day, ais] of Object.entries(v.days)) if (isObj(ais)) for (const [ai, by] of Object.entries(ais)) if (isObj(by)) for (const p of PURPOSES) {
    const t = by[p];
    if (isObj(t)) ((days[day] ??= {})[ai] ??= {})[p] = { asked: whole(t.asked), failed: whole(t.failed), worth: whole(t.worth) };
  }
  for (const [ai, r] of Object.entries(v.rests)) if (isObj(r) && Number.isFinite(Date.parse(String(r.until))) && Number.isFinite(Date.parse(String(r.since)))) rests[ai] = { since: String(r.since), until: String(r.until), hours: whole(r.hours) };
  for (const [day, by] of Object.entries(v.jobs)) if (isObj(by)) jobs[day] = Object.fromEntries(Object.entries(by).map(([id, n]) => [id, whole(n)]));
  return { version: 1, share: SHARES.includes(share as 50) ? share : FIRST_SHARE, days, rests, jobs };
}

/** How long its own words say to wait, in milliseconds, or null. */
export function waitIn(words: string): number | null {
  const m = /\b(?:in|after|wait)\s+(?:about\s+)?((?:\d+(?:\.\d+)?\s*(?:d|days?|h|hrs?|hours?|m|mins?|minutes?|s|secs?|seconds?)\b[\s,and]*)+)/i.exec(words);
  if (m === null) return null;
  let ms = 0;
  for (const [, n, unit] of m[1]!.matchAll(/(\d+(?:\.\d+)?)\s*([a-z])/gi)) ms += Number(n) * ({ d: 24 * HOUR, h: HOUR, m: 60_000, s: 1_000 }[unit!.toLowerCase()] ?? 0);
  return ms > 0 ? Math.min(ms, 7 * 24 * HOUR) : null;
}

export const atLimit = (e: unknown): string | null => (e instanceof DoorError && e.why === "limit" ? e.said ?? "" : usedUp(e) ? e.detail : null);
/** Stopped by the owner, or never reached. That says nothing about how good it is. */
const noFault = (e: unknown): boolean => (e instanceof DoorError && ["busy", "stopped", "closed", "not-set-up"].includes(e.why)) || (e instanceof ModelError && e.notSent) || (e instanceof Error && e.name === "AbortError");

export const questions = (n: number): number => (n <= 0 ? 0 : Math.max(1, Math.round(n / QUESTION)));
const clock = (d: Date): string => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
const sameDay = (a: Date, b: Date): boolean => a.toDateString() === b.toDateString();
export const when = (d: Date, now: Date): string => `${sameDay(d, now) ? "" : new Date(now.getTime() + 24 * HOUR).toDateString() === d.toDateString() ? "tomorrow at " : `${new Intl.DateTimeFormat("en-GB", { weekday: "long" }).format(d)} at `}${clock(d)}`;
/** "at 19:11", "tomorrow at 09:00", "on Monday at 09:00" */
export const atWhen = (d: Date, now: Date): string => { const w = when(d, now); return /^\d/.test(w) ? `at ${w}` : /^tomorrow/.test(w) ? w : `on ${w}`; };

export type May = { ok: true } | { ok: false; words: string; waitMs: number };

export class UseBook {
  private readonly file: string;
  private readonly now: () => Date;
  private kept: Kept;
  /** What is known of the plan itself, where something here knows it: it can hold an AI back, and never lets it do more. */
  plan: (ai: Pick<Answerer, "id" | "name">) => May = () => ({ ok: true });

  constructor(dataDir: string, now: () => Date) {
    this.file = join(dataDir, "ais", "use.json");
    this.now = now;
    let kept: Kept | null = null;
    // It only counts. One that cannot be read is begun again, and nothing of the owner's is lost with it.
    try { kept = read(JSON.parse(readPrivate(this.file, 1024 * 1024))); } catch { /* not there yet, or not readable */ }
    this.kept = kept ?? { version: 1, share: FIRST_SHARE, days: {}, rests: {}, jobs: {} };
  }

  private write(): void {
    // A disk that is full stops the counting and never an answer.
    try { writePrivate(this.file, `${JSON.stringify(this.kept)}\n`); } catch { /* counted here until the next one can be written */ }
  }

  private day(back = 0): string { const d = new Date(this.now()); d.setDate(d.getDate() - back); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; }

  get share(): number { return this.kept.share; }
  setShare(n: number): void { this.kept.share = n; this.write(); }

  add(ai: string, purpose: Purpose, took: number, failed: boolean, job: number | null = null): void {
    const today = this.day(), oldest = this.day(KEEP_DAYS);
    for (const all of [this.kept.days, this.kept.jobs]) for (const d of Object.keys(all)) if (d < oldest) delete all[d];
    const t = ((this.kept.days[today] ??= {})[ai] ??= {})[purpose] ??= { asked: 0, failed: 0, worth: 0 };
    t.asked += 1; t.worth += took; if (failed) t.failed += 1;
    if (job !== null) { const by = this.kept.jobs[today] ??= {}; by[job] = (by[job] ?? 0) + took; }
    this.write();
  }

  /** Its company says that it is used up for now. Without a time it is left alone for an hour, and each time after that for twice as long. */
  limit(ai: string, words: string): void {
    const now = this.now(), old = this.kept.rests[ai];
    const opens = opensAt(words, now);
    // Said again while it rests, it changes nothing, unless its company now names the time.
    if (old !== undefined && Date.parse(old.until) > now.getTime() && opens === null) return;
    // A limit of a week or a month is not over in an hour.
    const told = waitIn(words) ?? (opens === null ? null : Math.min(opens.getTime() - now.getTime(), 7 * 24 * HOUR)), hours = /\b(week|month)ly?\b/i.test(words) ? LONGEST_REST / HOUR : old === undefined ? 1 : Math.min(old.hours * 2 || 1, LONGEST_REST / HOUR);
    this.kept.rests[ai] = { since: now.toISOString(), until: new Date(now.getTime() + (told ?? hours * HOUR)).toISOString(), hours };
    this.write();
  }
  answered(ai: string): void { if (this.kept.rests[ai] !== undefined) { delete this.kept.rests[ai]; this.write(); } }

  /** Its company's last word was that its limit is reached, also when AGNTI may try it again by now. */
  limited(ai: string): { since: string; until: string } | null { const r = this.kept.rests[ai]; return r === undefined ? null : { since: r.since, until: r.until }; }

  /** Until when it is left alone. */
  rest(ai: string): { since: string; until: string } | null {
    const r = this.kept.rests[ai];
    return r !== undefined && Date.parse(r.until) > this.now().getTime() ? { since: r.since, until: r.until } : null;
  }

  private sum(ai: string, days: number, purposes: readonly Purpose[], what: keyof Tally = "worth"): number {
    let n = 0;
    for (let i = 0; i < days; i++) for (const p of purposes) n += this.kept.days[this.day(i)]?.[ai]?.[p]?.[what] ?? 0;
    return n;
  }

  /** Whether AGNTI may ask it something that the owner did not just ask for. */
  may(ai: Pick<Answerer, "id" | "name" | "outside">): May {
    if (!ai.outside) return { ok: true };
    const now = this.now(), rest = this.rest(ai.id);
    if (rest !== null) {
      const until = new Date(rest.until);
      return { ok: false, waitMs: until.getTime() - now.getTime(), words: `${ai.name} said at ${clock(new Date(rest.since))} that its limit was reached. AGNTI leaves it alone until ${when(until, now)} and then goes on.` };
    }
    if (this.sum(ai.id, 1, BY_ITSELF) >= this.kept.share * QUESTION) {
      const next = new Date(now); next.setDate(next.getDate() + 1); next.setHours(0, 5, 0, 0);
      return { ok: false, waitMs: next.getTime() - now.getTime(), words: `AGNTI has used today's share of ${ai.name} for what it does by itself, about ${this.kept.share} questions. It goes on tomorrow. You can change the share under Your AIs.` };
    }
    return this.plan(ai);
  }

  /** The same AI, with what it takes written down. The local one costs nothing and is not counted. */
  counted(by: Answerer, purpose: Purpose, job: number | null = null): Answerer {
    if (!by.outside) return by;
    const book = this;
    return { ...by, async *stream(messages, signal, web, _took, code) {
      let told = 0, written = 0, failed = false, met = true;
      try {
        for await (const piece of by.stream(messages, signal, web, (t) => { told += worth(t); }, code)) { written += piece.length; yield piece; }
        book.answered(by.id);
      } catch (e) {
        const words = atLimit(e);
        if (words !== null) book.limit(by.id, words);
        failed = !signal.aborted && !noFault(e);
        met = !noFault(e) || told > 0 || written > 0;
        throw e;
      } finally {
        // One that does not say what it took: about four letters to a token.
        const sent = messages.reduce((n, m) => n + m.content.length, 0);
        if (met) book.add(by.id, purpose, told > 0 ? told : failed && written === 0 ? 0 : worth({ in: sent / 4, cached: 0, out: written / 4 }), failed, job);
      }
    } };
  }

  /** For the page: the last seven days of each AI, in questions, and what a job took in thirty days. */
  week(ai: string): { today: number; asked: number; failed: number; by: Record<Purpose, number> } {
    return {
      today: questions(this.sum(ai, 1, BY_ITSELF)), asked: this.sum(ai, 7, PURPOSES, "asked"), failed: this.sum(ai, 7, PURPOSES, "failed"),
      by: Object.fromEntries(PURPOSES.map((p) => [p, questions(this.sum(ai, 7, [p]))])) as Record<Purpose, number>,
    };
  }
  ofJob(id: number): number { let n = 0; for (let i = 0; i < 30; i++) n += this.kept.jobs[this.day(i)]?.[id] ?? 0; return questions(n); }
}
