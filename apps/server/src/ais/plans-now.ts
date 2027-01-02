// What is left of each plan, and what happens when one runs out. Without Routes, AGNTI learns of a limit when it meets it.
// With Routes (routes.sh), which comes with the first plan unless the owner leaves it out, it knows beforehand: what is left stands beside each plan, and what
// AGNTI does by itself stops while there is still something left for the owner. Such a fact holds AGNTI back.
// Whether another AI, one that is allowed the same, may then do the work is the owner's own choice, and it takes no Routes.
import { join } from "node:path";
import { readPrivate, writePrivate } from "./store.ts";
import { STANDS, TELLS } from "./adapters/routes-names.ts";
import { atWhen as at } from "./use.ts";
import type { May } from "./use.ts";
import type { DoorClient, RoutesHere } from "./door-client.ts";
import type { PlanNow, RoutesNow } from "../../../../packages/shared/src/routes-now.ts";

/** What the owner may keep of each plan for themselves, in hundredths. */
export const KEEPS = [0, 10, 20, 30, 50] as const;
export const FIRST_KEEP = 20;
/** Asked again after this, and not believed after that. */
const FRESH_MS = 5 * 60_000, /** After no answer: sooner. */ SOON_MS = 60_000, OLD_MS = 2 * 3_600_000;
const HOUR = 3_600_000;
/** A page does not wait longer than this for Routes. It shows what is known, and looks again. */
const PAGE_MS = 2_500;
/** It is looked at again by then, whatever was said: a plan can be made larger, or its window started afresh. */
const LONGEST = 12 * HOUR;

interface Kept { version: 1; routes: boolean; /** The owner said yes or no to Routes. Until then it is on. */ chose: boolean; /** AGNTI got it by itself, or tried to. That is done once. */ fetched: boolean; keep: number; takeOver: boolean }
export interface PlanLeft { left: number; window: string | null; resets: string | null }
export interface PlansView {
  /** Whether it is on, and how it stands here. `waits` is true while it comes with the first plan that is connected. `reached` is false when the program that would run it can't be asked. */
  routes: { on: boolean; reached: boolean; installed: boolean; installing: boolean; waits: boolean; wrong: string | null; at: string | null; /** Why it gave no answer when it was last asked. */ silent: string | null; /** It is being asked now. */ asking: boolean };
  /** The AIs it can tell for today. */
  tells: readonly string[];
  keep: number; keeps: readonly number[]; takeOver: boolean;
  /** By AI: what is left, or that its company says no just now. */
  left: Record<string, PlanLeft | { until: string | null }>;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export class PlansNow {
  private readonly file: string;
  private readonly door: Pick<DoorClient, "routes" | "installRoutes">;
  private readonly now: () => Date;
  private readonly uses: () => boolean;
  private readonly pageMs: number;
  private beginning: Promise<void> | null = null;
  private kept: Kept = { version: 1, routes: true, chose: false, fetched: false, keep: FIRST_KEEP, takeOver: false };
  private here: RoutesHere | null = null;
  /** When it was last asked, whatever came of it. */
  private askedAt = 0;
  private asking: Promise<void> | null = null;

  constructor(dataDir: string, door: Pick<DoorClient, "routes" | "installRoutes">, now: () => Date, /** Whether a plan that Routes knows is connected. */ uses: () => boolean = () => false, pageMs = PAGE_MS) {
    this.file = join(dataDir, "ais", "plans.json");
    this.door = door;
    this.now = now;
    this.uses = uses;
    this.pageMs = pageMs;
    try {
      const v: unknown = JSON.parse(readPrivate(this.file, 4096));
      if (isObj(v) && v.version === 1) this.kept = { version: 1, routes: v.chose === true ? v.routes === true : true, chose: v.chose === true, fetched: v.fetched === true, keep: KEEPS.includes(v.keep as 20) ? v.keep as number : FIRST_KEEP, takeOver: v.takeOver === true };
    } catch (e) {
      // Not there yet is a new AGNTI. There but not readable, the owner may have said no in it, so nothing is fetched until they say so again.
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") this.kept = { ...this.kept, routes: false };
    }
  }

  /** Whether it is on, and was here when it was last looked at. Asks nothing. */
  get brief(): { on: boolean; here: boolean; at: string | null } { return { on: this.kept.routes, here: this.here?.installed === true || this.kept.fetched, at: this.here?.now?.at ?? null }; }
  get takeOver(): boolean { return this.kept.takeOver; }

  set(o: { routes?: boolean; keep?: number; takeOver?: boolean }): void {
    const next = { ...this.kept, ...o, ...(o.routes === undefined ? {} : { chose: true }) };
    writePrivate(this.file, `${JSON.stringify(next)}\n`);
    if (!next.routes) this.here = null;
    if (next.routes !== this.kept.routes) this.askedAt = 0;
    this.kept = next;
  }

  /**
   * Gets Routes when the first plan it knows is connected, unless the owner left it out. The first set-up says so beforehand.
   * It is tried once: if that fails, Your AIs says why, and it takes a press. Never fails itself.
   */
  begin(): Promise<void> {
    if (!this.kept.routes || this.kept.fetched || !this.uses()) return Promise.resolve();
    return this.beginning ??= (async () => {
      const here = await this.door.routes(false).catch(() => null);
      // Not reached: nothing was tried, so it is looked at again. And the owner may have left it out just now.
      if (here === null || here.installing || !this.kept.routes) return;
      if (!here.installed && await this.install() !== null) return;
      this.kept = { ...this.kept, fetched: true };
      writePrivate(this.file, `${JSON.stringify(this.kept)}\n`);
    })().catch(() => { /* It is looked at again. */ }).finally(() => { this.beginning = null; });
  }

  /** Asks Routes, when it is on and was not asked just now. Never fails: without an answer AGNTI goes on as if it were not there. */
  async fresh(): Promise<void> {
    if (!this.kept.routes) return;
    const at = this.now().getTime();
    if (this.asking === null && at - this.askedAt >= 0 && at - this.askedAt < (this.here?.nowWrong == null ? FRESH_MS : SOON_MS)) return;
    this.asking ??= this.door.routes(true).then((h) => { this.here = h === null ? null : { ...h, now: h.now ?? this.here?.now ?? null }; }).catch(() => { this.here = null; }).finally(() => {
      // While it is not there, or still being put in, nothing was asked: then the next look asks it.
      this.askedAt = this.here !== null && !this.here.installed ? 0 : this.now().getTime();
      this.asking = null;
    });
    await this.asking;
  }

  /** Its answer, while it is on and the answer is not old. */
  private said(): RoutesNow | null { const now = this.kept.routes ? this.here?.now ?? null : null; return now === null || Math.abs(this.now().getTime() - Date.parse(now.at)) > OLD_MS ? null : now; }

  private of(id: string): PlanNow | null {
    const now = this.said(), stands = STANDS[id];
    if (now === null || stands === undefined) return null;
    return now.plans.find((p) => p.program === stands[0] && p.plan === stands[1]) ?? null;
  }

  private ahead(iso: string | null): Date | null { const d = iso === null ? null : new Date(iso); return d !== null && d.getTime() > this.now().getTime() ? d : null; }

  /** Whether AGNTI may use it by itself, by what is left of the plan. */
  may(ai: { id: string; name: string }): May {
    const p = this.of(ai.id);
    if (p === null) return { ok: true };
    const now = this.now(), wait = (until: Date | null): number => Math.min(LONGEST, Math.max(60_000, until === null ? HOUR : until.getTime() - now.getTime()));
    const shut = this.ahead(p.until) ?? (p.says === "no" ? this.ahead(p.resets) : null);
    if (shut !== null || p.says === "no") return { ok: false, waitMs: wait(shut), words: `${ai.name}'s limit is reached. ${shut === null ? "AGNTI looks again in an hour." : `This goes on ${at(shut, now)}.`}` };
    // A window that has begun again since says nothing any more.
    if (p.left === null || (p.resets !== null && this.ahead(p.resets) === null) || Math.round(p.left * 100) >= this.kept.keep) return { ok: true };
    const resets = this.ahead(p.resets);
    return { ok: false, waitMs: wait(resets), words: `${ai.name} has ${Math.round(p.left * 100)}% left, and you keep ${this.kept.keep}% for yourself. ${resets === null ? "AGNTI looks again in an hour." : `This goes on ${at(resets, now)}.`}` };
  }

  /** Whether its company, asked by Routes, says that its limit is reached. What the owner keeps of a plan is for the owner, so it does not count here. */
  shut(id: string): boolean { const p = this.of(id); return p !== null && (p.says === "no" || this.ahead(p.until) !== null); }

  /** The AI that the owner's own rules in Routes put first, or null. */
  first(): string | null { const first = this.said()?.first ?? null; return Object.keys(STANDS).find((id) => STANDS[id]![0] === first) ?? null; }

  async view(): Promise<PlansView> {
    await this.begin();
    if (this.kept.routes) {
      let late: ReturnType<typeof setTimeout> | undefined;
      // What it said a while ago is shown while it is asked again.
      await Promise.race([this.fresh(), new Promise<void>((ok) => { late = setTimeout(ok, this.said() === null ? this.pageMs : 0); })]);
      clearTimeout(late);
    }
    // Only whether it is there: that starts nothing.
    const here = this.kept.routes && this.here !== null && !this.here.installing ? this.here : await this.door.routes(false).catch(() => null);
    const left: PlansView["left"] = {};
    for (const id of Object.keys(STANDS)) {
      const p = this.of(id);
      if (p === null) continue;
      if (p.says === "no" || this.ahead(p.until) !== null) left[id] = { until: this.ahead(p.until)?.toISOString() ?? this.ahead(p.resets)?.toISOString() ?? null };
      else if (p.left !== null && (p.resets === null || this.ahead(p.resets) !== null)) left[id] = { left: p.left, window: p.window, resets: p.resets };
    }
    return {
      routes: { on: this.kept.routes, reached: here !== null, installed: here?.installed === true, installing: here?.installing === true, waits: this.kept.routes && !this.kept.fetched && here?.installed !== true, wrong: here?.installWrong ?? null, at: this.kept.routes ? this.here?.now?.at ?? null : null, silent: this.kept.routes ? this.here?.nowWrong ?? null : null, asking: this.kept.routes && this.asking !== null },
      tells: TELLS, keep: this.kept.keep, keeps: KEEPS, takeOver: this.kept.takeOver, left,
    };
  }

  /** The owner pressed to look again: it is asked now, however short ago that was. */
  async again(): Promise<PlansView> { this.askedAt = 0; return this.view(); }

  /** Puts Routes on this computer, with its own installer. Once it is there it is asked. */
  async install(): Promise<string | null> {
    this.askedAt = 0;
    const did = await this.door.installRoutes().catch(() => ({ ok: false as const }));
    return did.ok ? null : "The program that would fetch Routes could not be reached.";
  }
}

export async function plansRoute(plans: PlansNow, method: string, path: string, body: (keys: readonly string[]) => Promise<Record<string, unknown> | string>): Promise<{ status: number; body: unknown } | null> {
  if (path === "/api/plans" && method === "GET") return { status: 200, body: await plans.view() };
  if (path === "/api/plans" && method === "PUT") {
    const b = await body(["routes", "keep", "takeOver"]);
    if (typeof b === "string") return { status: 400, body: { error: b } };
    if ((b.routes !== undefined && typeof b.routes !== "boolean") || (b.takeOver !== undefined && typeof b.takeOver !== "boolean")) return { status: 400, body: { error: "That is a yes or a no." } };
    if (b.keep !== undefined && !KEEPS.includes(b.keep as 20)) return { status: 400, body: { error: `What you keep is one of ${KEEPS.join(", ")} in a hundred.` } };
    plans.set({ ...(b.routes === undefined ? {} : { routes: b.routes as boolean }), ...(b.keep === undefined ? {} : { keep: b.keep as number }), ...(b.takeOver === undefined ? {} : { takeOver: b.takeOver as boolean }) });
    return { status: 200, body: await plans.view() };
  }
  if (path === "/api/plans/again" && method === "POST") return { status: 200, body: await plans.again() };
  if (path === "/api/plans/routes" && method === "POST") {
    const wrong = await plans.install();
    return wrong === null ? { status: 202, body: await plans.view() } : { status: 503, body: { error: wrong } };
  }
  return null;
}
