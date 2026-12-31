// Which side panels a desk has room for. No page and no React here, so the rules can be tested on their own.

/** From this width there is room for the page and two panels; narrower, for the page and one. */
export const TWO_PANELS_QUERY = "(min-width: 101.5rem)";

/** The open panels, oldest first: those still open keep their place and a new one joins at the end. */
export function panelOrder<T>(before: readonly T[], open: readonly T[]): T[] {
  return [
    ...before.filter((panel) => open.includes(panel)),
    ...open.filter((panel) => !before.includes(panel)),
  ];
}

/** The order after one panel is asked for again: it becomes the newest. */
export function panelInFront<T>(order: readonly T[], panel: T): T[] {
  return order.includes(panel) ? [...order.filter((other) => other !== panel), panel] : [...order];
}

/** The columns to show: the newest ones there is room for. A panel inside another shares that one's column. */
export function columnsShown<T>(order: readonly T[], columnOf: (panel: T) => T, room: number): T[] {
  const newestFirst: T[] = [];
  for (const panel of [...order].reverse()) {
    const column = columnOf(panel);
    if (!newestFirst.includes(column)) newestFirst.push(column);
  }
  return newestFirst.slice(0, Math.max(1, room));
}
