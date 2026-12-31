// Gives a desk's side panels room. When a new panel does not fit beside the page it takes the place of the one
// before it, which is put away as it is, never closed. Closing the new one brings the other back where it was.
import { useEffect } from "react";
import { TWO_PANELS_QUERY, columnsShown, panelInFront, panelOrder } from "./panel-room-model.ts";

/** A desk's side panel: the width token every one of them has. On a phone a sheet is a dialog instead. */
const PANEL = "aside.w-detail-pane";

interface Place {
  /** Where each scrolling part stood. */
  scrolls: [Element, number][];
  focus: HTMLElement | null;
}

let order: HTMLElement[] = [];
const places = new Map<HTMLElement, Place>();
const lastFocus = new WeakMap<HTMLElement, HTMLElement>();

/** The outermost panel around this one: a panel opened inside another shares its column. */
function columnOf(panel: HTMLElement): HTMLElement {
  let column = panel;
  for (;;) {
    const outer = column.parentElement?.closest<HTMLElement>(PANEL);
    if (!outer) return column;
    column = outer;
  }
}

function putAway(panel: HTMLElement): void {
  if (panel.hidden) return;
  const scrolls = [panel, ...panel.querySelectorAll("*")]
    .filter((part) => part.scrollTop > 0)
    .map((part): [Element, number] => [part, part.scrollTop]);
  places.set(panel, { scrolls, focus: lastFocus.get(panel) ?? null });
  panel.hidden = true;
}

function bringBack(panel: HTMLElement): void {
  if (!panel.hidden) return;
  panel.hidden = false;
  const place = places.get(panel);
  places.delete(panel);
  for (const [part, top] of place?.scrolls ?? []) part.scrollTop = top;
  // The panel that closed gives the focus back to what opened it, unless that was still put away.
  const lost = document.activeElement === null || document.activeElement === document.body;
  if (lost && place?.focus?.isConnected) place.focus.focus({ preventScroll: true });
}

function arrange(next: HTMLElement[]): void {
  order = next;
  const shown = columnsShown(order, columnOf, window.matchMedia(TWO_PANELS_QUERY).matches && (!askFirst() || window.matchMedia(BOTH_FIT).matches) ? 2 : 1);
  const columns = [...new Set(order.map(columnOf))];
  for (const column of columns) if (!shown.includes(column)) putAway(column);
  for (const column of shown) bringBack(column);
}

/** From this width a panel and the AI beside the page always both fit. The style sheet has these numbers too. */
const BOTH_FIT = "(min-width: 131.25rem)";
/** From this width both fit when the AI is asked for with a panel open: a mail, and the answer to it. */
const BOTH_WHEN_ASKED = "(min-width: 90rem)";
const askFirst = (): boolean => document.documentElement.dataset.front === "ask";
/** On a narrower window the AI beside the page and a panel take the same place. The one asked for last has it, and the other waits as it was. */
export function askInFront(front: boolean): void {
  if (front) document.documentElement.dataset.front = "ask";
  else delete document.documentElement.dataset.front;
  arrange(order);
}
/** Whether the AI stands open and a panel has its place. */
export const askIsCovered = (): boolean => order.length > 0 && !askFirst() && !window.matchMedia(BOTH_FIT).matches;

/**
 * Shows a panel that is open but put away, when it is asked for again. It is found by its title, or, where the
 * title is what it holds, by the name on its content: an item, a job or a schedule.
 */
export function frontPanel(name: string): void {
  const panel = order.find((open) => open.getAttribute("aria-label") === name
    || [...open.querySelectorAll("[data-panel]")].some((part) => part.getAttribute("data-panel") === name));
  if (panel) { askInFront(false); arrange(panelInFront(order, panel)); }
}

/** Watches the page for panels opening and closing, wherever they are drawn. */
export function usePanelRoom(): void {
  useEffect(() => {
    const look = () => {
      const open = [...document.querySelectorAll<HTMLElement>(PANEL)];
      if (open.length === 0 || open.some((panel) => !order.includes(panel))) askInFront(false);
      if (open.length !== order.length || open.some((panel) => !order.includes(panel))) arrange(panelOrder(order, open));
    };
    const watcher = new MutationObserver(look);
    watcher.observe(document.body, { childList: true, subtree: true });
    const wide = window.matchMedia(TWO_PANELS_QUERY);
    const resized = () => arrange(order);
    wide.addEventListener("change", resized);
    const focused = (event: FocusEvent) => {
      const target = event.target;
      const panel = target instanceof HTMLElement ? target.closest<HTMLElement>(PANEL) : null;
      if (panel) lastFocus.set(columnOf(panel), target as HTMLElement);
    };
    document.addEventListener("focusin", focused);
    // Every open panel hears Esc by itself, so with two open both would close. Only the newest one does.
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || order.length === 0 || document.querySelector("dialog[open]")) return;
      // The panel that waits behind the AI comes back, rather than being closed unseen.
      if (askFirst() && document.querySelector(".beside") !== null && !window.matchMedia(BOTH_WHEN_ASKED).matches) { event.preventDefault(); askInFront(false); return; }
      if (order.length < 2) return;
      const close = order[order.length - 1]!.querySelector<HTMLButtonElement>(":scope > div:first-child button");
      if (!close) return;
      event.preventDefault();
      close.click();
    };
    window.addEventListener("keydown", escape, true);
    look();
    return () => {
      watcher.disconnect();
      wide.removeEventListener("change", resized);
      document.removeEventListener("focusin", focused);
      window.removeEventListener("keydown", escape, true);
      for (const panel of order) panel.hidden = false;
      order = [];
      places.clear();
    };
  }, []);
}
