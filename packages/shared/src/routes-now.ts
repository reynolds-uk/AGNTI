// What Routes (routes.sh) says of the AI programs on this computer: which can take work this minute, and what is left of each
// plan. Routes is a program of its own that the owner may add. Its answer has a fixed shape, version 1: fields may be added,
// and what is not known here is left alone. It is read with care all the same, and cut down to what AGNTI uses.

export interface PlanNow {
  /** Routes' own names for the program and for the plan it is signed in to. */
  program: string; plan: string | null;
  /** From 0 to 1, of the window that is nearest its end. Null when nothing recent says. */
  left: number | null; window: string | null; resets: string | null;
  /** The company's own word on ordinary use at this moment. */
  says: "yes" | "no" | null;
  /** When it opens again, where that was said. */
  until: string | null;
}
export interface RoutesNow { at: string; plans: PlanNow[]; /** The program that the owner's own rules in Routes put first, or null. */ first: string | null }

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const name = (v: unknown): string | null => (typeof v === "string" && /^[a-z0-9][a-z0-9._-]{0,59}$/.test(v) ? v : null);
const moment = (v: unknown): string | null => { const t = typeof v === "string" && v.length <= 40 ? Date.parse(v) : Number.NaN; return Number.isNaN(t) ? null : new Date(t).toISOString(); };
/** "5 hours", "week": a few plain words, or nothing. */
const words = (v: unknown): string | null => (typeof v === "string" && /^[A-Za-z0-9][A-Za-z0-9 -]{0,39}$/.test(v) ? v : null);

/** Null when this is no such answer. What is paid by use is left out: it has nothing that runs out, and the month's own limit is there for it. */
export function readRoutes(v: unknown): RoutesNow | null {
  if (!isObj(v) || v.routes_now !== 1 || !Array.isArray(v.workers)) return null;
  const at = moment(v.at);
  if (at === null) return null;
  const plans = v.workers.slice(0, 40).flatMap((w): PlanNow[] => {
    if (!isObj(w) || w.pays !== undefined) return [];
    const program = name(w.program);
    if (program === null) return [];
    const left = typeof w.left === "number" && w.left >= 0 && w.left <= 1 ? w.left : null;
    return [{
      program, plan: name(w.plan), left, window: left === null ? null : words(w.window), resets: left === null ? null : moment(w.resets),
      says: w.company_says === "yes" || w.company_says === "no" ? w.company_says : null, until: w.can === "no" ? moment(w.until) : null,
    }];
  });
  return { at, plans, first: isObj(v.pick) ? name(v.pick.program) : null };
}
