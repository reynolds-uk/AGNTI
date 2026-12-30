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

/** A count above this is no count. The longest question an AI can read is far shorter. */
const MOST_TOKENS = 100_000_000;
const MOST_MONTHS = 24;

type Spent = Record<string, number>;
/** `earlier` holds the other months, so that a clock that was wrong for a while loses nothing. */
interface Kept { version: 1; limitPence: number; month: string; spent: Spent; earlier: Record<string, Spent> }
const whole = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
const isSpent = (v: unknown): v is Spent => typeof v === "object" && v !== null && !Array.isArray(v) && Object.values(v).every(whole);
const bytes = (text: string): number => Buffer.byteLength(text, "utf8");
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

  /**
   * `others` is what this month's jobs have taken of the figure, in pence. `priced` says whether an AI that is paid by use is
   * there already: then a file that is gone held a limit nobody knows any more, and it is £0 until the owner sets one.
   */
  constructor(dataDir: string, now: () => Date, others: () => number, priced: () => boolean = () => false) {
    this.file = join(dataDir, "ais", "spent.json");
    this.now = now;
    this.others = others;
    this.kept = { version: 1, limitPence: FIRST_LIMIT_PENCE, month: monthKey(now()), spent: {}, earlier: {} };
    let damaged = false;
    try {
      const v = JSON.parse(readPrivate(this.file, 64 * 1024)) as Partial<Kept> | null;
      const earlier = v?.earlier ?? {};
      if (v?.version !== 1 || !whole(v.limitPence) || typeof v.month !== "string" || !isSpent(v.spent) || typeof earlier !== "object" || !Object.values(earlier).every(isSpent)) damaged = true;
      else this.kept = { version: 1, limitPence: v.limitPence, month: v.month, spent: { ...v.spent }, earlier: { ...earlier } };
    } catch (e) {
      damaged = (e as { code?: string }).code !== "ENOENT";
      if (!damaged && priced()) this.kept.limitPence = 0;
    }
    this.damaged = damaged;
  }

  private write(next: Kept): void { writePrivate(this.file, `${JSON.stringify(next)}\n`); this.kept = next; }

  /** This month's page: an older one is turned. */
  private page(): Kept {
    const month = monthKey(this.now());
    if (this.kept.month === month) return this.kept;
    const { [month]: now = {}, ...rest } = this.kept.earlier;
    const earlier = Object.fromEntries(Object.entries({ ...rest, [this.kept.month]: this.kept.spent }).sort(([a], [b]) => b.localeCompare(a)).slice(0, MOST_MONTHS));
    return { ...this.kept, month, spent: now, earlier };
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

  /** Counted in the month the question was asked in, also when the answer ends in the next. */
  private add(month: string, id: string, micros: number): void {
    const page = this.page();
    const more = (s: Spent): Spent => ({ ...s, [id]: Math.min(Number.MAX_SAFE_INTEGER, Math.max(0, (s[id] ?? 0) + Math.round(micros))) });
    this.write(page.month === month ? { ...page, spent: more(page.spent) } : { ...page, earlier: { ...page.earlier, [month]: more(page.earlier[month] ?? {}) } });
  }

  /** Lets one question through, or refuses it before anything is sent. */
  async *through(ai: { id: string; name: string; price: Price }, messages: ChatMessage[], most: number, ask: (used: (u: Used) => void) => AsyncGenerator<string>): AsyncGenerator<string> {
    const free = ai.price.in === 0 && ai.price.out === 0;
    if (free) { yield* ask(() => {}); return; }
    if (this.damaged) throw new OverLimit(`What was spent this month cannot be read, so ${ai.name} is not asked. Look at ais/spent.json in AGNTI's data folder.`);
    const sent = messages.reduce((n, m) => n + bytes(m.content) + 20, 0);
    const pictures = messages.reduce((n, m) => n + (m.pictures?.length ?? 0), 0) * PICTURE_TOKENS;
    // Two bytes to a token is more tokens than ordinary writing makes, in any language.
    const worst = Math.ceil(ai.price.in * (sent / 2 + pictures) + ai.price.out * most);
    const limit = this.limitPence * A_PENNY;
    const before = this.micros() + this.others() * A_PENNY;
    if (before + worst > limit) throw new OverLimit(overWords(ai.name, this.limitPence, Math.ceil(before / A_PENNY)));
    const month = monthKey(this.now());
    this.add(month, ai.id, worst);
    let used: Used | null = null;
    let nothing = false;
    let written = 0;
    let finished = false;
    try {
      for await (const piece of ask((u) => { used = u; })) { written += bytes(piece); yield piece; }
      finished = true;
    } catch (e) {
      // Refused, or never reached: it was given nothing to answer. Whatever else goes wrong, it may have answered and may charge.
      nothing = e instanceof ModelError && ((e.status !== null && e.status >= 400 && e.status < 500) || e.notSent) && used === null && written === 0;
      // Cut off or held back by the AI itself: it did come to its end, and its count is right.
      finished = e instanceof ModelError && e.why !== null;
      throw e;
    } finally {
      const u = used as Used | null;
      // A count is believed only at the end of a whole answer, and when it can be right for the words that went and came. Without one, the dearest stays counted.
      const told = finished && u !== null && u.in > 0 && u.out > 0 && u.in <= MOST_TOKENS && u.out <= MOST_TOKENS;
      const real = nothing ? 0 : !told ? worst : ai.price.in * Math.max(u.in, sent / 8) + ai.price.out * Math.max(u.out, written / 8);
      this.add(month, ai.id, real - worst);
    }
  }
}

export function overWords(name: string, limitPence: number, spentPence: number): string {
  return limitPence === 0
    ? `${name} is paid for by use, and your monthly limit is £0. Raise it under Work, or choose a plan you pay for or the AI on your own computer.`
    : `Asking ${name} could pass your monthly limit of ${pounds(limitPence)}: ${pounds(spentPence)} is spent or set aside. Raise it under Work, or choose a plan you pay for or the AI on your own computer.`;
}
