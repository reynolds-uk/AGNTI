// How much of an AI something took, in one measure that the owner can picture. A plan has no price for each question, and its
// company does not always say how much is left. What it reads and writes is told by nearly every tool, so that is counted.

/** What was read for the first time, what was read again from its own store, and what was written, in tokens. */
export interface Took { in: number; cached: number; out: number }

/** An ordinary question to AGNTI, with the notes that go with it and its answer. */
export const QUESTION = 15_000;
/** The most that one change to a project may take, in questions. */
export const CHANGE_MOST = 100;
/** The most that a change may take when it goes on by itself, in questions, and how many times it may go on. */
export const LONG_MOST = 300;
export const LONG_TURNS = 8;
/** The most that one question about a project's code may take, in questions. */
export const READ_MOST = 40;

/** Companies count what is written at about four times what is read, and what is read again at about a fifth. */
export const worth = (t: Took): number => Math.round(t.in + t.cached / 5 + t.out * 4);

const LIKELY = 100_000_000;
const count = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= LIKELY ? Math.round(v) : 0);

/** Null when it says nothing. */
export function readTook(v: unknown): Took | null {
  if (typeof v !== "object" || v === null) return null;
  const o = v as Record<string, unknown>, took = { in: count(o.in), cached: count(o.cached), out: count(o.out) };
  return took.in + took.cached + took.out > 0 ? took : null;
}
