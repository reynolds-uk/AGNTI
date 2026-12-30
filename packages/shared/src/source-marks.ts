// The marks that name a source in an answer. Asked for [2] or [1, 3], an AI may also write [1-3], [1; 3], [1 and 3] or 【2】.

/** Matched on plain text outside code. The first group is what stands between the brackets. */
export const MARK_SOURCE = String.raw`[\[【]\s*(\d+(?:\s*(?:[,;&–-]|and)\s*\d+)*)\s*[\]】]`;

const AS_ASKED = /^\[\s*\d+(?:\s*,\s*\d+)*\s*\]$/;

/**
 * The numbers of one mark that are in 1..count. Null when it is no mark at all: written another way than asked, and with a
 * number nobody gave, it is something else, such as the years [2019-2020].
 */
export function markNumbers(mark: string, count: number): number[] | null {
  const pieces = mark.match(/\d+|[–-]/g) ?? [];
  const known = (n: number): boolean => Number.isSafeInteger(n) && n >= 1 && n <= count;
  if (AS_ASKED.test(mark)) return [...new Set(pieces.map(Number).filter(known))];
  // Each number once, so that a mark is never longer than what there is to name.
  const out = new Set<number>();
  let last = 0;
  for (let i = 0; i < pieces.length; i++) {
    if (!/\d/.test(pieces[i]!)) continue;
    const n = Number(pieces[i]);
    if (!known(n)) return null;
    const from = i > 0 && !/\d/.test(pieces[i - 1]!) ? last + 1 : n;
    if (from > n) return null;
    if (out.size < count) for (let k = from; k <= n; k++) out.add(k);
    last = n;
  }
  return [...out];
}
