// What waits its turn, in the order the owner gave it; whether everything is paused; and which finished things were put away.
// Kept in one small file beside the record, so that a restart forgets none of it.
import { join } from "node:path";
import { readPrivate, writePrivate } from "../ais/store.ts";

export type WorkKind = "change" | "standing" | "compare" | "job" | "schedule" | "chat" | "notes" | "recording";
export type WorkKey = `${WorkKind}:${string}`;
const KEY = /^(?:change|standing|compare|job|schedule|chat|notes|recording):[A-Za-z0-9_-]{1,80}$/;
export const isKey = (v: unknown): v is WorkKey => typeof v === "string" && KEY.test(v);
const MOST_AWAY = 300;
const MOST_WAITING = 100;

export class WorkLine {
  /** Null keeps it in memory only. */
  private readonly file: string | null;
  private order: WorkKey[] = [];
  private gone: WorkKey[] = [];
  private since: string | null = null;

  constructor(dataDir: string | null) {
    this.file = dataDir === null ? null : join(dataDir, "work", "line.json");
    if (this.file === null) return;
    try {
      const v = JSON.parse(readPrivate(this.file, 256 * 1024)) as { order?: unknown; away?: unknown; held?: unknown };
      const keys = (x: unknown): WorkKey[] => (Array.isArray(x) ? [...new Set(x.filter(isKey))] : []);
      this.order = keys(v.order).slice(0, MOST_WAITING);
      this.gone = keys(v.away).slice(-MOST_AWAY);
      this.since = typeof v.held === "string" && !Number.isNaN(Date.parse(v.held)) ? v.held : null;
    } catch { /* nothing waits yet, or it cannot be read: then what waits is asked for again */ }
  }

  /** Since when everything is paused, or null. */
  get held(): string | null { return this.since; }
  hold(since: string | null): void { if (since !== this.since) this.keep({ since }); }

  get waiting(): readonly WorkKey[] { return this.order; }
  has(key: WorkKey): boolean { return this.order.includes(key); }
  /** Puts it at the end, or first. One that waits already keeps its place. False when no more fit. */
  add(key: WorkKey, first = false): boolean {
    if (this.has(key)) return true;
    if (this.order.length >= MOST_WAITING) return false;
    this.keep({ order: first ? [key, ...this.order] : [...this.order, key] });
    return true;
  }
  drop(key: WorkKey): void { if (this.has(key)) this.keep({ order: this.order.filter((k) => k !== key) }); }
  first(kind: WorkKind): WorkKey | null { return this.order.find((k) => k.startsWith(`${kind}:`)) ?? null; }
  /** Stands it right before another one, or at the end. */
  move(key: WorkKey, before: WorkKey | null): boolean {
    if (!this.has(key) || (before !== null && !this.has(before))) return false;
    if (before === key) return true;
    const rest = this.order.filter((k) => k !== key);
    rest.splice(before === null ? rest.length : rest.indexOf(before), 0, key);
    this.keep({ order: rest });
    return true;
  }

  isAway(key: WorkKey): boolean { return this.gone.includes(key); }
  away(key: WorkKey): void { if (!this.isAway(key)) this.keep({ gone: [...this.gone, key].slice(-MOST_AWAY) }); }

  /** Written down first, and only then so: what the disk did not take has not happened. */
  private keep(more: { order?: WorkKey[]; gone?: WorkKey[]; since?: string | null }): void {
    const { order = this.order, gone = this.gone } = more, since = more.since === undefined ? this.since : more.since;
    if (this.file !== null) writePrivate(this.file, `${JSON.stringify({ held: since, order, away: gone })}\n`);
    Object.assign(this, { order, gone, since });
  }
}
