// The one figure for the month. An AI that is paid by use is asked only when the dearest its answer could be still fits under
// it, and that much is set aside before anything is sent. What was really used takes its place afterwards. If AGNTI stops
// halfway, what was set aside stays counted, so a mistake can only make it stop early.
// Companies give their prices in dollars, and a dollar is counted as a pound: also early, and there is no rate to keep right.
import { join } from "node:path";
import { monthKey } from "../jobs/money.ts";
import { readPrivate, writePrivate } from "./store.ts";
import type { Price } from "./store.ts";
import { ModelError } from "../model/client.ts";
import type { ChatMessage, Used } from "../model/client.ts";

export const FIRST_LIMIT_PENCE = 1_000;
export const MOST_LIMIT_PENCE = 100_000;
/** A price for a million tokens, times tokens, is millionths. A penny has ten thousand of them. */
const A_PENNY = 10_000;
const PICTURE_TOKENS = 3_000;

interface Kept { version: 1; limitPence: number; month: string; spent: Record<string, number> }
const pounds = (pence: number): string => `£${(pence / 100).toFixed(2)}`;

export class OverLimit extends ModelError {
  readonly words: string;
  constructor(words: string) { super("refused", "the monthly limit"); this.words = words; }
}

export class Meter {
  private readonly file: string;
  private readonly now: () => Date;
  private readonly others: () => number;
  private kept: Kept;
  /** True when the file is there and cannot be read. Then nothing that costs money is asked. */
  readonly damaged: boolean;

  /** `others` is what this month's jobs have spent, in pence, which counts towards the same figure. */
  constructor(dataDir: string, now: () => Date, others: () => number) {
    this.file = join(dataDir, "ais", "spent.json");
    this.now = now;
    this.others = others;
    this.kept = { version: 1, limitPence: FIRST_LIMIT_PENCE, month: monthKey(now()), spent: {} };
    let damaged = false;
    try {
      const v = JSON.parse(readPrivate(this.file, 64 * 1024)) as Partial<Kept> | null;
      const whole = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
      if (v?.version !== 1 || !whole(v.limitPence) || typeof v.month !== "string" || typeof v.spent !== "object" || v.spent === null || !Object.values(v.spent).every(whole)) damaged = true;
      else this.kept = { version: 1, limitPence: v.limitPence, month: v.month, spent: { ...v.spent } };
    } catch (e) { damaged = (e as { code?: string }).code !== "ENOENT"; }
    this.damaged = damaged;
  }

  private write(next: Kept): void { writePrivate(this.file, `${JSON.stringify(next)}\n`); this.kept = next; }

  /** This month's page: an older one is turned. */
  private page(): Kept {
    const month = monthKey(this.now());
    return this.kept.month === month ? this.kept : { ...this.kept, month, spent: {} };
  }

  get limitPence(): number { return this.kept.limitPence; }
  setLimit(pence: number): void {
    if (this.damaged) throw new Error("the spending file cannot be read");
    this.write({ ...this.page(), limitPence: pence });
  }

  /** What each AI has cost this month, in pence, part pennies counted as whole ones. */
  byAi(): { id: string; pence: number }[] {
    return Object.entries(this.page().spent).filter(([, m]) => m > 0).map(([id, m]) => ({ id, pence: Math.ceil(m / A_PENNY) })).sort((a, b) => b.pence - a.pence);
  }

  private micros(): number { return Object.values(this.page().spent).reduce((a, b) => a + b, 0); }
  /** What the AIs have cost this month, in pence. */
  spentPence(): number { return Math.ceil(this.micros() / A_PENNY); }

  private add(id: string, micros: number): void {
    const page = this.page();
    this.write({ ...page, spent: { ...page.spent, [id]: Math.max(0, (page.spent[id] ?? 0) + Math.round(micros)) } });
  }

  /** Lets one question through, or refuses it before anything is sent. */
  async *through(ai: { id: string; name: string; price: Price }, messages: ChatMessage[], most: number, ask: (used: (u: Used) => void) => AsyncGenerator<string>): AsyncGenerator<string> {
    const free = ai.price.in === 0 && ai.price.out === 0;
    if (free) { yield* ask(() => {}); return; }
    if (this.damaged) throw new OverLimit(`What was spent this month cannot be read, so ${ai.name} is not asked. Look at ais/spent.json in AGNTI's data folder.`);
    const sent = messages.reduce((n, m) => n + m.content.length + 20, 0);
    const pictures = messages.reduce((n, m) => n + (m.pictures?.length ?? 0), 0) * PICTURE_TOKENS;
    // Two letters to a token is more tokens than any ordinary writing makes.
    const worst = Math.ceil(ai.price.in * (sent / 2 + pictures) + ai.price.out * most);
    const limit = this.limitPence * A_PENNY;
    const before = this.micros() + this.others() * A_PENNY;
    if (before + worst > limit) throw new OverLimit(overWords(ai.name, this.limitPence, Math.ceil(before / A_PENNY)));
    const month = monthKey(this.now());
    this.add(ai.id, worst);
    let used: Used | null = null;
    let nothing = false;
    try {
      yield* ask((u) => { used = u; });
    } catch (e) {
      // Refused or never reached: no answer was made, so none is charged for.
      nothing = e instanceof ModelError && (e.status !== null || e.message === "model is unreachable") && used === null;
      throw e;
    } finally {
      const u = used as Used | null;
      const real = nothing ? 0 : u === null ? ai.price.in * (sent / 3 + pictures) + ai.price.out * most : ai.price.in * u.in + ai.price.out * u.out;
      // What was set aside last month went with last month's page.
      this.add(ai.id, monthKey(this.now()) === month ? real - worst : real);
    }
  }
}

export function overWords(name: string, limitPence: number, spentPence: number): string {
  return limitPence === 0
    ? `${name} is paid for by use, and your monthly limit is £0. Raise it under Work, or choose a plan you pay for or the AI on your own computer.`
    : `Asking ${name} could pass your monthly limit of ${pounds(limitPence)}: ${pounds(spentPence)} is spent. Raise it under Work, or choose a plan you pay for or the AI on your own computer.`;
}
