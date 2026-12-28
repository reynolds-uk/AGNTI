// A count with its noun, written one way: "0 items", "1 item", "2 items".
// A number that is not a whole number, is negative or is not finite reads as a whole count.

export type CountFormat = (value: number) => string;

export function countWords(
  n: number,
  one: string,
  many: string,
  none?: string,
  format: CountFormat = String,
): string {
  const safe = Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
  if (safe === 0 && none !== undefined) return none;
  return `${format(safe)} ${safe === 1 ? one : many}`;
}
