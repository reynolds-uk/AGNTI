/** How many loading rows to draw: 3 when nothing is known yet, else the last count, kept between 1 and 8. */
export function skeletonCount(last: number | null): number {
  if (last === null) return 3;
  return Math.min(8, Math.max(1, Math.round(last)));
}
